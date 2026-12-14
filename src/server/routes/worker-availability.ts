// src/server/routes/worker-availability.ts
// 지원인력 가용성 — 월별 근무 불가 일정과 상시 요일 가용 시간대.
//
// 문서 구조가 특이하다: 컬렉션 전체가 **두 종류의 문서**뿐이다.
//   workerAvailability/{YYYY-MM} → { byWorker: { [uid]: UnavailableBlock[] } }
//   workerAvailability/weekly     → { byWorker: { [uid]: WeeklyWindows } }
// 인력마다 문서를 나누지 않는 이유는 읽기 예산이다(CLAUDE.md §읽기 예산 규칙 3) —
// 근무표를 짜려면 어차피 전원의 가용성이 필요한데, 낱개면 인력 수만큼 읽기가 든다.
//
// ⚠️ 그 대신 한 문서에 여러 사람이 동시에 쓴다. 그래서 문서를 통째로 덮지 않고
// **`byWorker.{uid}` 필드 경로만** merge 갱신한다. 통째로 쓰면 두 사회복지사가 각자
// 다른 인력을 편집했을 때 나중 저장이 앞의 것을 지운다.

import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { knownWorkerIds } from "@/server/directory/knownWorkerIds";
import { FieldPath, FieldValue } from "@/server/firebase/firestore";
import { consumeMutationRateLimit } from "@/server/security/rateLimit";
import { buildWorkerAvailabilityAuditLog } from "@/domain/audit/auditLog";
import { hasAnyRole } from "@/domain/access/roles";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import {
  AVAILABILITY_MONTH_KEY_PATTERN as MONTH_KEY_PATTERN,
  normalizeUnavailableBlocks,
  normalizeWeeklyWindows,
} from "@/domain/availability/availability";
import { availabilityMonthExpireAt, isAvailabilityMonthExpired } from "@/domain/availability/availabilityRetention";
import { COLLECTIONS, WEEKLY_AVAILABILITY_DOC_ID } from "@/constants/collections";
import type { MonthAvailability, UnavailableBlock, WeeklyAvailabilityDoc, WeeklyWindows } from "@/types";
import { meterRoute } from "@/server/firebase/readMeter";

const INVALID = "invalid-worker-availability-input";

interface MonthWrite {
  kind: "month";
  workerId: string;
  monthKey: string;
  blocks: UnavailableBlock[];
}
interface WeeklyWrite {
  kind: "weekly";
  workerId: string;
  /**
   * `null` = 미설정(제약 없음)으로 되돌린다 — 그 인력의 키를 지운다.
   * ⚠️ `{}`는 정반대인 '모든 요일 불가'다. 화면이 미설정을 `{}`로 보내 의미가 뒤집혔다(A6-003).
   */
  weekly: WeeklyWindows | null;
}
type AvailabilityWrite = MonthWrite | WeeklyWrite;

/**
 * 인력 id — 문서 id 규칙에 더해 `.`을 거부한다. 값은 `byWorker.{uid}` 경로에 들어가는데, `FieldPath`로 써도 `.`이 든 id는
 * SDK가 거부해 500(SDK 원문)이 됐다(A3-027). 실제 uid(Auth 자동 28자)에는 `.`이 없어 화면이 보내는 값은 막히지 않는다.
 */
function isAvailabilityWorkerId(value: unknown): value is string {
  return typeof value === "string" && isValidFirestoreDocumentId(value) && !value.includes(".");
}

/**
 * 한 번에 한 인력의 한 축만 바꾼다. 두 축을 한 요청에 섞으면 감사 로그가 무엇을 바꿨는지
 * 모호해지고, 실패 시 어느 쪽이 반영됐는지 알 수 없다.
 */
function validateWriteInput(body: Record<string, unknown>): AvailabilityWrite {
  const { workerId, monthKey, blocks, weekly } = body;
  if (!isAvailabilityWorkerId(workerId)) throw new Error(INVALID);

  const isMonth = monthKey !== undefined || blocks !== undefined;
  const isWeekly = weekly !== undefined;
  if (isMonth === isWeekly) throw new Error(INVALID); // 정확히 한 축만

  if (isMonth) {
    if (typeof monthKey !== "string" || !MONTH_KEY_PATTERN.test(monthKey)) throw new Error(INVALID);
    return {
      kind: "month",
      workerId,
      monthKey,
      // null은 상시 축의 '미설정'에만 쓴다 — 월별 불가에서 받아 주면 뜻이 모호해진다.
      // 사유는 20자까지(`MAX_UNAVAILABLE_REASON_LENGTH`) — 그보다 긴 옛 값이 든 달은 화면이 줄인 뒤에 다시 저장한다.
      blocks: normalizeUnavailableBlocks(blocks === undefined ? [] : blocks, monthKey, INVALID),
    };
  }
  return {
    kind: "weekly",
    workerId,
    weekly: weekly === null ? null : normalizeWeeklyWindows(weekly, INVALID),
  };
}

/**
 * 쓸 필드 경로 목록.
 *
 * ⚠️ `merge: true`가 아니라 `mergeFields`를 쓰는 이유가 이 기능의 미묘한 지점이다.
 * `merge: true`는 맵을 **깊게 병합**한다. 상시 가용성의 `byWorker[uid]`는 요일 맵이라,
 * 사용자가 화요일을 지우고 저장해도 예전 화요일이 그대로 살아남는다(같은 함정 — docs/errors.md 2026-09-02).
 * `mergeFields`로 경로를 지정하면 그 경로의 값이 **통째로 교체**된다.
 * (월별 불가는 값이 배열이라 깊은 병합에서도 교체되지만, 두 축을 같은 규칙으로 둔다.)
 *
 * uid를 문자열 경로로 이어붙이지 않고 `FieldPath`를 쓴다 — id를 경로 문법으로 읽지 않고 한 키로 넘긴다(백틱·공백이 든 id가
 * 그 키 그대로 남고 다른 인력이 남는 것은 통합 테스트가 실제 Firestore로 본다).
 * ⚠️ 다만 `.`이 든 id는 `FieldPath`로도 SDK가 거부한다("Input data is missing for field", A3-027) — 그래서 PUT·DELETE 모두
 * 입구(`isAvailabilityWorkerId`)에서 400으로 끊는다.
 */
function mergeFieldsFor(workerId: string, payload: Record<string, unknown>): Array<string | FieldPath> {
  const scalarKeys = Object.keys(payload).filter((key) => key !== "byWorker");
  return [new FieldPath("byWorker", workerId), ...scalarKeys];
}

/**
 * 가용성을 기록할 대상은 활성 지원인력·주거코치뿐이다(사회복지사·관리자는 근무 배정 대상이 아니다) — 확인하지 않으면 아무 id나
 * 전 인력 공유 문서에 `byWorker.{id}` 키로 쌓인다(A3-027). **비우기**(키 삭제 — DELETE, 빈 목록, `weekly: null`)는 키를 만들지 않으므로
 * 계정 문서만 있으면 된다 — 사용 중지·역할을 잃은 인력의 남은 키를 지울 길이 이것뿐이다(설계 D4-02 ③).
 */
function assertAvailabilityTarget(data: Record<string, unknown> | undefined, clearing: boolean) {
  if (!data) throw new Error("invalid-worker");
  if (clearing) return;
  if (data.isActive !== true || !hasAnyRole(data, ["worker", "coach"])) throw new Error("invalid-worker");
}

/** `byWorker`에서 `keep`에 있는 인력의 키만 남긴다. */
function pickWorkers<T>(byWorker: Record<string, T>, keep: ReadonlySet<string>): Record<string, T> {
  return Object.fromEntries(Object.entries(byWorker).filter(([workerId]) => keep.has(workerId)));
}

/**
 * GET — ?month=YYYY-MM이면 그 달 + 상시, 없으면 상시만.
 * 사용 중지·역할을 잃은 인력의 키는 문서에 남아도(계정을 끌 때 지우지 않는다) 응답에서 뺀다 — 화면에서만 가리면 사유를 API로 계속
 * 읽을 수 있다(설계 D4-07). 판정은 인력 디렉터리(활성 지원인력·주거코치)라 키가 있으면 읽기 1건이 더 든다(`knownWorkerIds`).
 */
export async function GET(request: NextRequest) {
  meterRoute("GET /api/worker-availability");
  try {
    await requireScheduleEditor(request.headers.get("authorization"));
    const monthKey = request.nextUrl.searchParams.get("month");
    if (monthKey !== null && !MONTH_KEY_PATTERN.test(monthKey)) throw new Error(INVALID);

    const db = getAdminDb();
    const collection = db.collection(COLLECTIONS.WORKER_AVAILABILITY);
    const refs = [collection.doc(WEEKLY_AVAILABILITY_DOC_ID)];
    if (monthKey !== null) refs.push(collection.doc(monthKey));
    const snaps = await db.getAll(...refs);

    const weeklyByWorker = (snaps[0].data() as WeeklyAvailabilityDoc | undefined)?.byWorker ?? {};
    const monthByWorker = monthKey !== null
      ? (snaps[1].data() as { byWorker?: MonthAvailability["byWorker"] } | undefined)?.byWorker ?? {}
      : {};
    const active = new Set(await knownWorkerIds(db, [
      ...new Set([...Object.keys(weeklyByWorker), ...Object.keys(monthByWorker)]),
    ]));

    return NextResponse.json({
      weekly: { byWorker: pickWorkers(weeklyByWorker, active) },
      ...(monthKey !== null && {
        month: {
          id: monthKey,
          year: Number(monthKey.slice(0, 4)),
          month: Number(monthKey.slice(5, 7)),
          byWorker: pickWorkers(monthByWorker, active),
        },
      }),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/**
 * PUT — 한 인력의 한 축을 통째로 교체한다(부분 병합이 아니라 그 인력의 목록 전체).
 * 상시 축의 `weekly: null`은 미설정(제약 없음)으로 되돌린다 — `{}`(모든 요일 불가)와 다르다.
 */
export async function PUT(request: NextRequest) {
  meterRoute("PUT /api/worker-availability");
  try {
    const actor = await requireScheduleEditor(request.headers.get("authorization"));
    const input = validateWriteInput(await readJsonBody(request));
    const db = getAdminDb();
    const now = new Date().toISOString();
    // 보존 기간이 지난 달에 적으면 곧 TTL이 문서째 지운다 — 적은 것이 말없이 사라지지 않게 막는다(비우기는 받는다, 설계 D8-06).
    if (input.kind === "month" && input.blocks.length > 0 && isAvailabilityMonthExpired(input.monthKey, new Date(now))) {
      throw new Error("availability-month-expired");
    }
    await consumeMutationRateLimit(db, actor.uid, now);

    const docId = input.kind === "month" ? input.monthKey : WEEKLY_AVAILABILITY_DOC_ID;
    const ref = db.collection(COLLECTIONS.WORKER_AVAILABILITY).doc(docId);

    await db.runTransaction(async (transaction) => {
      const workerSnap = await transaction.get(db.collection(COLLECTIONS.USERS).doc(input.workerId));
      const clearing = input.kind === "month" ? input.blocks.length === 0 : input.weekly === null;
      assertAvailabilityTarget(workerSnap.data(), clearing);

      const payload = input.kind === "month"
        ? {
            id: input.monthKey,
            year: Number(input.monthKey.slice(0, 4)),
            month: Number(input.monthKey.slice(5, 7)),
            // 불가 없음(`[]`)은 키 삭제다 — '없음'은 키 삭제 하나로 저장한다(설계 D1-01). 읽는 쪽은 키 없음 = 불가 없음.
            byWorker: { [input.workerId]: input.blocks.length > 0 ? input.blocks : FieldValue.delete() },
            // TTL 정책 필드 — 달 문서는 그 달 끝 + 1년 뒤 통째로 지워진다(설계 D8-06, 운영자가 정책을 켠다)
            expireAt: availabilityMonthExpireAt(input.monthKey),
            updatedBy: actor.uid,
            updatedAt: now,
          }
        : {
            // 미설정은 키 삭제다. mergeFields 경로에 delete를 두면 그 인력 키만 지워지고
            // 같은 문서의 다른 인력은 그대로 남는다.
            byWorker: { [input.workerId]: input.weekly ?? FieldValue.delete() },
            updatedBy: actor.uid,
            updatedAt: now,
          };
      transaction.set(ref, payload, { mergeFields: mergeFieldsFor(input.workerId, payload) });

      transaction.set(db.collection("auditLogs").doc(), buildWorkerAvailabilityAuditLog({
        action: input.kind === "month"
          ? "workerAvailability.month.update"
          : "workerAvailability.weekly.update",
        actor,
        workerId: input.workerId,
        ...(input.kind === "month"
          ? { monthKey: input.monthKey, blockCount: input.blocks.length }
          : input.weekly === null
            ? { weeklyUnset: true as const }
            : { weekdayCount: Object.keys(input.weekly).length }),
        timestamp: now,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/**
 * DELETE — 한 인력의 한 축을 지운다 — 그 인력의 키를 삭제한다(설계 D1-01 '없음'은 키 삭제 하나).
 * 상시는 미설정(제약 없음 — PUT `{ weekly: null }`과 같다)이고 월별은 불가 없음이다. "모든 요일 불가"는 PUT `{ weekly: {} }`이다.
 * 화면은 상시 DELETE를 부르지 않는다(미설정은 `unsetWeeklyAvailability`, 월별 지우기만 `clearMonthUnavailability`).
 * 비우기라 계정 문서만 있으면 된다(사용 중지·역할을 잃은 인력도 — 설계 D4-02 ③). 없는 id는 400 `invalid-worker`이고 아무것도 쓰지 않는다.
 */
export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/worker-availability");
  try {
    const actor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const { workerId, monthKey } = body;
    if (!isAvailabilityWorkerId(workerId)) throw new Error(INVALID);
    const isMonth = monthKey !== undefined;
    if (isMonth && (typeof monthKey !== "string" || !MONTH_KEY_PATTERN.test(monthKey))) {
      throw new Error(INVALID);
    }

    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, actor.uid, now);

    const docId = isMonth ? (monthKey as string) : WEEKLY_AVAILABILITY_DOC_ID;
    const ref = db.collection(COLLECTIONS.WORKER_AVAILABILITY).doc(docId);

    await db.runTransaction(async (transaction) => {
      const workerSnap = await transaction.get(db.collection(COLLECTIONS.USERS).doc(workerId));
      assertAvailabilityTarget(workerSnap.data(), true);

      // 달 문서는 DELETE로 처음 생길 수도 있어 여기서도 만료 시각을 싣는다(상시 문서는 만료가 없다).
      const payload = {
        byWorker: { [workerId]: FieldValue.delete() },
        ...(isMonth && { expireAt: availabilityMonthExpireAt(monthKey as string) }),
        updatedBy: actor.uid,
        updatedAt: now,
      };
      transaction.set(ref, payload, { mergeFields: mergeFieldsFor(workerId, payload) });
      transaction.set(db.collection("auditLogs").doc(), buildWorkerAvailabilityAuditLog({
        action: isMonth ? "workerAvailability.month.update" : "workerAvailability.weekly.update",
        actor,
        workerId,
        ...(isMonth ? { monthKey: monthKey as string, blockCount: 0 } : { weeklyUnset: true as const }),
        timestamp: now,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
