// src/server/http/requestParams.ts
// 조회 쿼리·일괄 삭제 본문의 공통 파서. 같은 검사가 라우트마다 복사돼 있어 한쪽만 고쳐질 위험이 있었다(A3-042·A3-043).
// 오류 코드는 라우트가 정한다 — 이 파일은 검사를 옮겼을 뿐 응답(코드·상태)을 바꾸지 않는다. 응답이 바뀐 곳은
// 대장이 짚은 `/api/schedules`뿐이다(잘못된 id → `invalid-schedule-ids`, 같은 id 두 번 → 같은 코드 — A3-042).
// 조회 쿼리(`year`·`month`·id 목록)가 틀리면 모두 `invalid-report-params`(400)다.
import type { ApiErrorCode } from "@/domain/shared/apiErrorCodes";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { isValidEntityId } from "@/domain/shared/documentId";
import { isValidPeriodYear } from "@/domain/shared/inputLimits";

const INVALID_REPORT_PARAMS: ApiErrorCode = "invalid-report-params";

function isValidMonthNumber(month: number): boolean {
  return Number.isInteger(month) && month >= 1 && month <= 12;
}

/** 연 단위 조회의 `year` 쿼리. 기간 연도(`isValidPeriodYear` — 2020~2100)가 아니면 `invalid-report-params`. */
export function parsePeriodYear(searchParams: URLSearchParams): number {
  const year = Number(searchParams.get("year"));
  if (!isValidPeriodYear(year)) throw new Error(INVALID_REPORT_PARAMS);
  return year;
}

/** 월 단위 조회의 `year`·`month` 쿼리. 기간 연도·1~12월이 아니면 `invalid-report-params`. */
export function parsePeriod(searchParams: URLSearchParams): { year: number; month: number } {
  const year = parsePeriodYear(searchParams);
  const month = Number(searchParams.get("month"));
  if (!isValidMonthNumber(month)) throw new Error(INVALID_REPORT_PARAMS);
  return { year, month };
}

/** 선택 월 쿼리(예: 현황 이월의 `through`). 없으면 `undefined`, 있는데 1~12 정수가 아니면(빈 값 포함) `invalid-report-params`. */
export function parseOptionalMonth(searchParams: URLSearchParams, name: string): number | undefined {
  const raw = searchParams.get(name);
  if (raw === null) return undefined;
  const month = Number(raw);
  if (!isValidMonthNumber(month)) throw new Error(INVALID_REPORT_PARAMS);
  return month;
}

/**
 * 쉼표로 이은 id 목록 쿼리(`clientIds`·`workerIds`) — 공백을 다듬고 빈 칸·중복을 버린다.
 * `max`명을 넘거나 문서 id 규칙(`isValidEntityId`)을 어기면 `invalid-report-params` — 형식이 이상한 id가
 * 캐시·버전 문서 경로로 들어가기 전에 끊는다(B5-006).
 */
export function parseIdList(searchParams: URLSearchParams, name: string, max: number): string[] {
  const ids = [...new Set((searchParams.get(name) ?? "").split(",").map((id) => id.trim()).filter(Boolean))];
  if (ids.length > max || !ids.every(isValidEntityId)) throw new Error(INVALID_REPORT_PARAMS);
  return ids;
}

/**
 * id 배열의 **모양**만 — 전부 문자열이고 `isValidId`를 통과해야 한다(배열이 아니면 빈 목록). 크기는 보지 않는다:
 * 상한과 그 오류 코드가 경로마다 달라서다(`/api/schedules`는 150건·`invalid-schedule-batch-size`).
 */
export function parseIdArray(
  value: unknown,
  errorCode: ApiErrorCode,
  isValidId: (id: string) => boolean,
): string[] {
  const rawIds: unknown[] = Array.isArray(value) ? value : [];
  const ids = rawIds.filter((id): id is string => typeof id === "string");
  if (ids.length !== rawIds.length || ids.some((id) => !isValidId(id))) throw new Error(errorCode);
  return ids;
}

/**
 * 같은 id가 두 번 나오면 `errorCode` — 한 요청이 한 문서를 두 번 지우거나 고치면 감사 로그가 겹치고 커밋 전
 * 쓰기 수를 두 번 센다(A3-042). 크기 검사처럼 경로가 골라 부른다(`parseIdBatch`를 쓰는 경로는 아직 중복을 받는다).
 */
export function assertUniqueIds(ids: readonly string[], errorCode: ApiErrorCode): void {
  if (new Set(ids).size !== ids.length) throw new Error(errorCode);
}

/**
 * 일괄 삭제 본문의 `ids` — 전부 문자열이고 1~`MAX_WRITE_BATCH_ITEMS`건이며 `isValidId`를 통과해야 한다.
 * 하나라도 어긋나면 `errorCode`를 던진다(배열이 아니면 빈 목록으로 보고 같은 오류).
 */
export function parseIdBatch(
  body: { ids?: unknown },
  errorCode: ApiErrorCode,
  isValidId: (id: string) => boolean,
): string[] {
  const ids = parseIdArray(body.ids, errorCode, isValidId);
  if (ids.length === 0 || ids.length > MAX_WRITE_BATCH_ITEMS) throw new Error(errorCode);
  return ids;
}
