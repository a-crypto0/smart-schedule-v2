// src/server/routes/schedules/check.ts
// POST /api/schedules/check — 근무 저장의 **사전 판정(dry-run)**(3-4 3-b · 계획 5.3 · B4 P03).
//
// 사회복지사의 근무 창·끌기는 rules가 근무자 축 조회를 거부해서(거부기라 담당 밖 문서가 섞이면 쿼리 전체가 막힌다) 볼 수 있는 대상자
// **전원**의 앞뒤 하루를 읽어 미리 판정했다(담당 15~40명이면 저장 1건에 ≈40~240읽기). 이 경로는 저장(POST /api/schedules)과
// **같은 입구·같은 읽기·같은 판정**을 Admin SDK로 돌리고 결과만 돌려준다 — 관여하는 근무자·대상자 축만 읽어 ≈20읽기다.
//  - 입구: 저장과 같은 인증(`requireScheduleEditor` — 임시 비밀번호·사용 중지·점검 중 포함)과 같은 본문 검사(`parseScheduleSaveItems`).
//    항목은 근무 창이 보내는 만큼만(본 근무 + 2인 짝) — `MAX_SCHEDULE_CHECK_ITEMS`.
//  - 읽기: `readScheduleSaveContext`(저장과 같은 함수·같은 단계)에서 락만 뺀다. **읽기 전용 트랜잭션**이라 문서를 잠그지 않고 쓸 수도 없다.
//  - 판정: `checkScheduleWriteBatch`(저장과 같은 함수) — 통과한 항목은 저장과 같은 모양(`buildPendingScheduleWrite`)으로 다음 항목의 풀에 든다.
//  - 쓰지 않는다: 근무·감사 로그·락·캐시 게이트·달력 신호 0건. 쓰는 것은 이 경로의 레이트리밋 버킷(`schedule-check-{uid}`) 1건뿐 —
//    저장 버킷(60초 30회)을 쓰지 않는다.
//  - 응답: 화면 문구에 쓰는 값만(`scheduleCheckOutcome` — 코드·겹친 시각·한도 시간·배정 불가 이유). 담당 밖 근무와 겹쳐도 시각만 나간다.
// ⚠️ **최종 판정은 지금처럼 저장 트랜잭션이 한다.** 여기는 미리보기의 출처일 뿐이다 — 화면은 이 요청이 실패하면 판정 없이 저장으로 넘어간다.
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { consumeScopedRateLimit } from "@/server/security/rateLimit";
import { readScheduleSaveContext } from "@/server/schedules/scheduleSaveReads";
import { retryClosedTransaction } from "@/server/schedules/scheduleTransaction";
import { buildPendingScheduleWrite } from "@/server/schedules/scheduleWriteAssembly";
import { parseScheduleSaveItems } from "@/server/schedules/scheduleRequestGuards";
import { checkScheduleWriteBatch, type ScheduleWritePass } from "@/domain/schedule/scheduleWriteCheck";
import { scheduleCheckOutcome } from "@/domain/schedule/scheduleCheckOutcome";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getScheduleMutationErrorStatus, normalizeScheduleMutationError } from "@/server/http/scheduleMutationErrorStatus";
import { meterRoute } from "@/server/firebase/readMeter";

/** 한 번에 판정하는 항목 — 근무 창의 본 근무 + 2인 동시 지원 짝. 넘으면 `invalid-schedule-batch-size`(화면은 판정 없이 저장으로 넘어간다). */
export const MAX_SCHEDULE_CHECK_ITEMS = 10;
/** 사용자별 사전 판정 한도 — 저장 버킷과 같은 크기(60초 30회)지만 따로 센다. 저장 1건에 판정 1회다. */
export const SCHEDULE_CHECK_RATE_LIMIT = { maxAttempts: 30, windowMs: 60_000 } as const;

export async function POST(request: NextRequest) {
  meterRoute("POST /api/schedules/check");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const { items, mutatingIds } = parseScheduleSaveItems(await readJsonBody(request), MAX_SCHEDULE_CHECK_ITEMS);
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeScopedRateLimit(db, "schedule-check", editor.uid, now, SCHEDULE_CHECK_RATE_LIMIT);

    const outcome = await db.runTransaction(retryClosedTransaction(async (transaction) => {
      const reads = await readScheduleSaveContext(transaction, db, items, mutatingIds, "check");
      const { existingById, workers } = reads;
      const passes: ScheduleWritePass[] = [];
      // 저장 라우트와 같은 판정·같은 문맥 — 통과한 항목은 저장할 모양 그대로 다음 항목의 풀에 든다.
      const checked = checkScheduleWriteBatch(items, {
        editor,
        clients: reads.clients,
        workers,
        existingById,
        schedules: reads.scopedSchedules,
        coachShiftSlots: reads.coachShiftSlots,
        holidaySet: reads.holidaySet,
        careCoachAnnualPool: reads.careCoachAnnualPool,
      }, (item, pass, index) => {
        passes[index] = pass;
        const existing = item.id ? existingById.get(item.id) : undefined;
        const pending = buildPendingScheduleWrite(db, item, pass, { existing, workers, editorUid: editor.uid, now });
        return { id: pending.ref.id, ...pending.data };
      });
      return scheduleCheckOutcome(checked, passes);
    }), { readOnly: true });

    return NextResponse.json(outcome);
  } catch (error) {
    return apiErrorResponse(normalizeScheduleMutationError(error), getScheduleMutationErrorStatus);
  }
}
