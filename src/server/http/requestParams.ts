// src/server/http/requestParams.ts
// 조회 쿼리·일괄 삭제 본문의 공통 파서. 같은 검사가 라우트마다 복사돼 있어 한쪽만 고쳐질 위험이 있었다(A3-042·A3-043).
// 오류 코드는 라우트가 정한다 — 이 파일은 검사를 옮겼을 뿐 응답(코드·상태)을 바꾸지 않는다.
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { isValidPeriodYear } from "@/domain/shared/inputLimits";

/** 월 단위 조회의 `year`·`month` 쿼리. 기간 연도(`isValidPeriodYear` — 2020~2100)·1~12월이 아니면 `invalid-report-params`. */
export function parsePeriod(searchParams: URLSearchParams): { year: number; month: number } {
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  if (
    !isValidPeriodYear(year) ||
    !Number.isInteger(month) || month < 1 || month > 12
  ) {
    throw new Error("invalid-report-params");
  }
  return { year, month };
}

/**
 * 일괄 삭제 본문의 `ids` — 전부 문자열이고 1~`MAX_WRITE_BATCH_ITEMS`건이며 `isValidId`를 통과해야 한다.
 * 하나라도 어긋나면 `errorCode`를 던진다(배열이 아니면 빈 목록으로 보고 같은 오류).
 */
export function parseIdBatch(
  body: { ids?: unknown },
  errorCode: string,
  isValidId: (id: string) => boolean,
): string[] {
  const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
  const ids = rawIds.filter((id): id is string => typeof id === "string");
  if (ids.length !== rawIds.length || ids.length === 0 || ids.length > MAX_WRITE_BATCH_ITEMS || ids.some((id) => !isValidId(id))) {
    throw new Error(errorCode);
  }
  return ids;
}
