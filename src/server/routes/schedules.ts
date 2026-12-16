// src/server/routes/schedules.ts
// /api/schedules — 근무 저장(POST)·삭제(DELETE). 한 요청 = 한 트랜잭션이고, 라우트는 단계를 **조립만** 한다(3-3 / B1 3-B, A3-040):
//   입구(인증·본문·배치 검사·레이트리밋) → 읽기(`scheduleSaveReads`·`scheduleDeleteReads`) → 항목 판정(`checkScheduleWriteBatch`,
//   저장만) → 가산 재배분(`reallocateTypeASiblings`) → 캐시 무효화 계획(`planScheduleCacheBumps`) → 대상자-월 캐시 write-through
//   (`clientMonthWriteThrough` — 관여한 캐시·게이트를 읽는 마지막 읽기, 3-4 3-b ②) → 커밋 전 쓰기 수 검사 → 쓰기.
// ⚠️ 이 저장소에서 가장 복잡한 경로다 — 손대기 전에 `docs/구동흐름도.md` §1. 모든 읽기는 쓰기보다 앞선다. 캐시 무효화·달력 신호는
// 원본 쓰기와 같은 트랜잭션에서 올리고, 수정 전 문서와 가산이 바뀐 형제의 대상자·근무자·달까지 넣는다.
// 커밋 전 쓰기 수 식은 POST·DELETE가 달라 각 핸들러에 따로 둔다(A3-022) — 합치지 않는다.
// 지문: `schedules.saveRules.test.ts`(저장 판정·결과) · `schedules.mutationTrace.test.ts`(읽기 집합·단계·쓰기 수·삭제 결과).
// 읽기 단계 안의 서로 기대지 않는 읽기는 함께 보낸다 — 락은 검증 조회보다 앞 단계다(3-4 3-c, `scheduleSaveReads.ts` 머리).
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import {
  bumpedClientMonthKeys,
  planScheduleCacheBumps,
  queueScheduleCacheBumps,
  scheduleCacheBumpWrites,
} from "@/server/schedules/scheduleCacheBumps";
import { prepareClientMonthWriteThrough, queueClientMonthCachePatches } from "@/server/schedules/clientMonthWriteThrough";
import { MAX_SCHEDULE_TRANSACTION_WRITES } from "@/domain/schedule/scheduleMutation";
import { consumeMutationRateLimit } from "@/server/security/rateLimit";
import { reallocateTypeASiblings } from "@/domain/schedule/typeABonusAllocation";
import { applySiblingBonusUpdates, releaseMutationLocks, retryClosedTransaction } from "@/server/schedules/scheduleTransaction";
import { readScheduleSaveContext } from "@/server/schedules/scheduleSaveReads";
import { readScheduleDeleteContext } from "@/server/schedules/scheduleDeleteReads";
import {
  allocateSavedTypeABonus,
  buildPendingScheduleWrite,
  committedScheduleStates,
  stageScheduleDeletes,
  stageScheduleSaves,
  type PendingScheduleWrite,
} from "@/server/schedules/scheduleWriteAssembly";
import {
  assertScheduleBatchSize,
  assertScheduleTransactionWrites,
  parseScheduleSaveItems,
} from "@/server/schedules/scheduleRequestGuards";
import { checkScheduleWriteBatch } from "@/domain/schedule/scheduleWriteCheck";
import {
  firstChangedSinceEdit,
  parseDeleteContentKeys,
  scheduleDeleteExpectations,
  scheduleSaveExpectations,
} from "@/domain/schedule/undoPrecondition";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getScheduleMutationErrorStatus, normalizeScheduleMutationError } from "@/server/http/scheduleMutationErrorStatus";
import { assertUniqueIds, parseIdArray } from "@/server/http/requestParams";
import { meterRoute } from "@/server/firebase/readMeter";

export async function POST(request: NextRequest) {
  meterRoute("POST /api/schedules");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    // 본문 검사(항목 수·쓰기 계약·기간·같은 근무 두 번)는 사전 판정(`schedules/check`)과 같은 함수다.
    const { items, mutatingIds } = parseScheduleSaveItems(await readJsonBody(request));
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    // 응답의 `affectedMonths` — 커밋된 시도가 올린 조직 월 게이트의 달. `ids` — 저장한 근무의 문서 id(받은 항목 순서, 새 근무는 이 시도가
    // 만든 id — 화면의 '방금 만든 근무 지우기'·끌기 복사 되돌리기가 쓴다, 설계 D9-02). 콜백 밖 변수를 고치면 재시도한 앞선 시도의 값이
    // 남으므로 둘 다 트랜잭션의 반환값으로 받는다(A3-022).
    const { affectedMonths, ids } = await db.runTransaction(retryClosedTransaction(async (transaction) => {
      const reads = await readScheduleSaveContext(transaction, db, items, mutatingIds);
      const { existingById, workers } = reads;
      // 실행 취소의 전제(`ifCurrent`) — 되돌릴 근무를 그 사이 누가 고쳤으면 판정보다 먼저 거부한다(화면이 그래도 되돌릴지 묻는다).
      if (firstChangedSinceEdit(scheduleSaveExpectations(items, existingById), editor, reads.clients)) {
        throw new Error("schedule-changed-since-edit");
      }

      // 항목 판정(대상자·인력·담당·겹침·2인 지원·일일 한도·돌봄코치 연간 한도)은 domain 정본 하나 — 항목을 **순서대로**
      // 판정하고 통과한 항목을 다음 항목의 풀에 넣는다. 첫 실패의 오류 코드를 그대로 던진다(scheduleWriteCheck).
      // 문서 쓰기는 가산 재배분 이후로 미룬다(트랜잭션 읽기 → 쓰기 순서 유지 겸 같은 문서를 두 번 쓰지 않기 위함).
      const pendingWrites: PendingScheduleWrite[] = [];
      const checked = checkScheduleWriteBatch(items, {
        editor,
        clients: reads.clients,
        workers,
        existingById,
        schedules: reads.scopedSchedules,
        coachShiftSlots: reads.coachShiftSlots,
        holidaySet: reads.holidaySet,
        careCoachAnnualPool: reads.careCoachAnnualPool,
      }, (item, pass) => {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const pending = buildPendingScheduleWrite(db, item, pass, { existing, workers, editorUid: editor.uid, now });
        pendingWrites.push(pending);
        return { id: pending.ref.id, ...pending.data };
      });
      if (!checked.ok) throw new Error(checked.code);

      // 활동지원·자부담 가산 일 4h 캡 — 저장 항목은 배분값으로 바꾸고, 값이 바뀌는 저장된 형제를 받는다.
      const siblingBonusUpdates = allocateSavedTypeABonus(
        pendingWrites, checked.planned, reads.typeAGroupKeys, reads.holidaySet,
      );

      // 캐시 무효화 축 — 저장할 근무, 수정 전 문서(근무자·대상자·날짜가 바뀌었을 수 있다),
      // 가산 재배분으로 bonusHours가 바뀐 형제까지 전부 포함해야 그 사람 달력이 낡지 않는다.
      // 형제 문서의 달도 들어간다(12/31 형제가 1/1 저장으로 재배분되면 전년도 이월·바우처 잔여가 그대로 캐시된다).
      const cacheBumps = planScheduleCacheBumps([
        ...items,
        ...existingById.values(),
        ...siblingBonusUpdates.map(({ schedule }) => schedule),
      ]);

      // 쓰기 수 = 문서 쓰기·감사로그(건당 2) + 형제 갱신·감사로그(건당 2) + 락 삭제
      // + 캐시 무효화(조직 월 게이트 — 저장·수정 전·형제의 **달** 수, 근무자·대상자 월 게이트, 달력 신호 — 계획의 항목 수)
      // + 고쳐 쓴 대상자-월 캐시(건당 1 — 아래 write-through, 남은 몫만큼만 고치므로 이 항 때문에 상한을 넘지는 않는다).
      // 상한을 넘으면 Firestore가 커밋 자체를 거부하므로 그 전에 사용자 오류로 돌려준다.
      // ⚠️ DELETE의 식과 합치지 않는다(A3-022) — 앞의 항(저장·형제·락)이 경로마다 다르다.
      const baseWrites = pendingWrites.length * 2 + siblingBonusUpdates.length * 2 + reads.lockRefs.length
        + scheduleCacheBumpWrites(cacheBumps.bumps);
      // 대상자-월 캐시 write-through — 게이트가 올라갈 대상자-월의 캐시가 맞으면 무효화 대신 이 커밋의 최종 근무로 고쳐 쓴다.
      // 캐시·게이트를 읽으므로 모든 쓰기보다 앞선다(마지막 읽기). 저장자 달력의 재요청이 원본 재계산 대신 캐시 히트가 된다.
      const cachePatches = await prepareClientMonthWriteThrough(transaction, db, {
        sources: [...items, ...existingById.values()],
        bumpedClientMonthKeys: bumpedClientMonthKeys(cacheBumps.bumps),
        finals: committedScheduleStates({ saved: pendingWrites, siblings: siblingBonusUpdates }, editor.uid, now),
        writeBudget: MAX_SCHEDULE_TRANSACTION_WRITES - baseWrites,
        now,
      });
      assertScheduleTransactionWrites(baseWrites + cachePatches.length);

      stageScheduleSaves(transaction, db, pendingWrites, editor, now);
      applySiblingBonusUpdates(transaction, db, siblingBonusUpdates, editor, now);
      releaseMutationLocks(transaction, reads.lockRefs);
      // 조직 월 게이트는 대상자 맵과 함께 올린다 — 현황 이월 캐시가 바뀐 대상자만 다시 계산한다.
      queueScheduleCacheBumps(transaction, db, cacheBumps.bumps, now);
      queueClientMonthCachePatches(transaction, db, cachePatches);
      // 항목은 모두 통과해야 여기에 온다 — `pendingWrites`는 받은 항목과 같은 순서다.
      return { affectedMonths: cacheBumps.months, ids: pendingWrites.map((pending) => pending.ref.id) };
    }));

    // 클라이언트의 이월 세션 캐시를 **걸리는 달만** 지우게 한다. 이월은 전월까지만 쓰므로
    // 당월 저장은 응답을 바꾸지 않는데도 예전에는 매번 재요청이 나갔다.
    return NextResponse.json({ success: true, affectedMonths, ids });
  } catch (error) {
    return apiErrorResponse(normalizeScheduleMutationError(error), getScheduleMutationErrorStatus);
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/schedules");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    // id 모양·중복은 공용 파서, 크기(1~150건)는 근무 배치 상한 — 잘못된 id를 배치 크기 오류로 알리던 것을 나눴다(A3-042).
    // 같은 id가 두 번이면 한 문서에 삭제 감사가 2건 남고 쓰기 수를 두 번 센다 — 거부한다.
    const ids = parseIdArray(body.ids, "invalid-schedule-ids", isValidFirestoreDocumentId);
    assertUniqueIds(ids, "invalid-schedule-ids");
    assertScheduleBatchSize(ids.length);
    // 실행 취소의 전제 — 끌기 복사로 만든 근무를 되돌려 지울 때, 그 사이 누가 고쳤으면 지우지 않는다(근무 id → `scheduleContentKey`).
    const ifCurrent = parseDeleteContentKeys(body.ifCurrent, ids);
    if (!ifCurrent) throw new Error("invalid-schedule-ids");

    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    const affectedMonths = await db.runTransaction(retryClosedTransaction(async (transaction) => {
      const reads = await readScheduleDeleteContext(transaction, db, ids);
      if (firstChangedSinceEdit(scheduleDeleteExpectations(reads.schedules, ifCurrent), editor, reads.clients)) {
        throw new Error("schedule-changed-since-edit");
      }

      // 활동지원·자부담 삭제로 풀린 가산 일 4h 한도를 같은 근무자·같은 날짜의 남은 근무에 재배분한다
      // (예: 활동지원 삭제로 자부담 가산이 잔여 한도만큼 되살아남). 저장 경로와 같은 함수 — 계산에는 읽어온 풀 전체를,
      // 기록은 관여 그룹의 구성원만. 둘을 같은 집합으로 두면 형제의 익일 그룹에서 다른 구성원이 빠져 캡을 독차지한 값이 저장된다.
      const siblingBonusUpdates = reads.typeA
        ? reallocateTypeASiblings(reads.typeA.pool, reads.typeA.groupKeys, reads.typeA.holidaySet).siblingUpdates
        : [];

      // 삭제로 한도가 풀려 형제의 bonusHours가 복원되면 그 형제의 달·대상자도 무효화해야 한다.
      const cacheBumps = planScheduleCacheBumps([
        ...reads.schedules,
        ...siblingBonusUpdates.map(({ schedule }) => schedule),
      ]);
      // 쓰기 수 = 삭제·감사로그(건당 2) + 형제 갱신·감사로그(건당 2) + 락 삭제
      // + 캐시 무효화(조직 월 게이트 — 삭제·형제의 달 수, 근무자·대상자 월 게이트, 달력 신호 — 계획의 항목 수)
      // + 고쳐 쓴 대상자-월 캐시(건당 1 — 남은 몫만큼만).
      // POST에만 있던 상한 검사를 DELETE에도 맞춘다 — 게이트·신호가 관여한 근무자·대상자 수만큼
      // 늘어 150건 배치가 상한(MAX_SCHEDULE_TRANSACTION_WRITES)에 닿을 수 있다. POST의 식과 합치지 않는다(A3-022).
      const baseWrites = reads.schedules.length * 2 + siblingBonusUpdates.length * 2 + reads.lockRefs.length
        + scheduleCacheBumpWrites(cacheBumps.bumps);
      // 대상자-월 캐시 write-through — 저장과 같다(지운 근무는 캐시에서 빠지고, 가산이 바뀐 형제는 새 값으로). 마지막 읽기.
      const cachePatches = await prepareClientMonthWriteThrough(transaction, db, {
        sources: reads.schedules,
        bumpedClientMonthKeys: bumpedClientMonthKeys(cacheBumps.bumps),
        finals: committedScheduleStates({ deleted: reads.schedules, siblings: siblingBonusUpdates }, editor.uid, now),
        writeBudget: MAX_SCHEDULE_TRANSACTION_WRITES - baseWrites,
        now,
      });
      assertScheduleTransactionWrites(baseWrites + cachePatches.length);

      // staff 판정은 지우면서 한다 — 하나라도 담당 밖(403)이거나 지운 담당 대상자의 근무(400 client-not-found)면 트랜잭션 전체가 거부된다.
      stageScheduleDeletes(transaction, db, reads, editor, now);
      // 삭제로 풀린 한도가 남은 형제에 복원되며 bonusHours가 바뀌면 감사 로그로 남긴다.
      applySiblingBonusUpdates(transaction, db, siblingBonusUpdates, editor, now);
      releaseMutationLocks(transaction, reads.lockRefs);
      queueScheduleCacheBumps(transaction, db, cacheBumps.bumps, now);
      queueClientMonthCachePatches(transaction, db, cachePatches);
      return cacheBumps.months;
    }));

    return NextResponse.json({ success: true, affectedMonths });
  } catch (error) {
    return apiErrorResponse(normalizeScheduleMutationError(error), getScheduleMutationErrorStatus);
  }
}
