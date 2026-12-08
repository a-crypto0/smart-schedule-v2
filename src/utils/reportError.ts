// src/utils/reportError.ts
// 급여/자부담 리포트 API 오류 코드를 사용자에게 보여줄 한국어 안내로 변환한다.
// 서버(`apiErrorResponse` — 상태는 `apiErrorStatus`)는 짧은 코드("admin-required" 등)만 싣고,
// 코드가 아닌 예외는 "Internal server error"로 바꾼다.

export function reportErrorMessage(raw: string | undefined | null): string {
  const msg = (raw ?? "").trim();
  if (!msg) return "알 수 없는 오류가 발생했습니다.";

  // 토큰 없음·만료·폐기. `invalid-token`은 아래 `invalid-` 묶음(조회 조건)보다 먼저 본다 — 예전에는 "연/월이 올바르지 않습니다"로 번역됐다.
  if (msg === "missing-token" || msg === "invalid-token") {
    return "로그인 정보가 만료됐습니다. 다시 로그인한 뒤 시도해주세요.";
  }
  if (msg === "admin-required" || msg === "active-user-required") {
    return "관리자 권한이 있는 활성 계정만 조회할 수 있습니다. 계정 역할·활성 상태를 확인해주세요.";
  }
  if (msg.startsWith("invalid-")) {
    return "조회 조건(연/월)이 올바르지 않습니다.";
  }
  // 서버 환경변수(Firebase Admin 시크릿) 누락 — buildCredential()이 던지는 코드.
  // 예전에는 원문 문장이 응답에 실렸다(지금은 서버 로그에만 남는다). 옛 배포의 응답도 계속 알아본다.
  if (msg === "server-credentials-missing" || /firebase admin credentials/i.test(msg)) {
    return "서버 설정이 누락됐습니다(Firebase 관리자 시크릿). 배포 환경변수 설정이 필요합니다.";
  }
  // 그 외(모르는 코드·"Internal server error")는 받은 문자열을 그대로 보여 진단을 돕는다.
  return msg;
}
