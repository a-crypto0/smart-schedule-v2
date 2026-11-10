// src/server/firebase/authErrors.ts
// Firebase Auth Admin 예외를 화면이 아는 오류 코드로 옮길 때 쓰는 판정.
//
// 왜 필요한가: `apiErrorResponse`는 kebab-case 코드가 아닌 메시지를 일반 문구(500)로 바꾼다(B5-017).
// 그래서 SDK 원문("The email address is already in use…")에 기대던 경로는 원문 대신 코드로 바꿔
// 던져야 한다. 가입(`/api/signup`)과 관리자 계정 추가(`/api/admin/accounts`)가 같은 판정을 쓴다.

/** `createUser`가 같은 이메일(=같은 아이디) 때문에 거부했는가. */
export function isEmailAlreadyExists(error: unknown): boolean {
  return typeof error === "object" && error !== null
    && (error as { code?: unknown }).code === "auth/email-already-exists";
}
