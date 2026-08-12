// src/utils/operationError.ts
// 일회성 조회·저장 실패의 **원인**을 잃지 않게 한다.
//
// 기존에는 검증 조회 실패를 `catch { setErrors(...) }`처럼 에러를 바인딩조차 하지 않고
// 버렸다. 그러면 콘솔에도 아무것도 남지 않아 "권한 문제인지, 인덱스가 없는지,
// 일일 읽기 한도를 넘긴 건지" 구분할 수 없다 — 실제로 사회복지사 근무 수정 실패를
// 진단할 수 없었던 원인이다. (구독 실패는 `subscriptionError.ts`가 같은 역할을 한다.)

/** Firebase 오류의 `code`(예: "permission-denied")를 안전하게 뽑는다. */
export function firestoreErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && code.length > 0 ? code : undefined;
}

// 운영에서 실제로 마주치는 코드만 사람 말로 옮긴다. 나머지는 코드를 그대로 보여준다.
const CODE_HINTS: Record<string, string> = {
  "permission-denied": "접근 권한이 없습니다(담당 대상자 범위를 확인해주세요).",
  "failed-precondition": "데이터베이스 색인이 아직 준비되지 않았습니다(관리자 문의).",
  "resource-exhausted": "오늘 사용량 한도를 초과했습니다(관리자 문의).",
  unavailable: "네트워크가 불안정합니다.",
  unauthenticated: "로그인이 만료됐습니다. 다시 로그인해주세요.",
};

/**
 * 원인을 콘솔에 남기고, 사용자 메시지 뒤에 붙일 한 조각을 돌려준다.
 *
 * 코드를 화면에 노출하는 이유: 사용자가 DevTools를 열지 않고도 무엇이 문제인지
 * 그대로 전달할 수 있어야 원격 지원이 가능하다.
 */
export function describeOperationError(context: string, error: unknown): string {
  console.error(`작업 오류(${context}):`, error);
  const code = firestoreErrorCode(error);
  if (!code) return "";
  const hint = CODE_HINTS[code];
  return hint ? ` — ${hint} (${code})` : ` — 오류 코드: ${code}`;
}
