// src/domain/access/accountProfile.ts
// 계정 부가 프로필 필드(소속 organizations·메모 memo) 정제 — 서버/클라 공용, Firebase 의존 없음.
// 소속은 지원인력이 여러 제공기관에 소속될 수 있어 문자열 배열로 관리한다.

export const MAX_ORGANIZATIONS = 20;
export const MAX_ORGANIZATION_LENGTH = 50;
export const MAX_MEMO_LENGTH = 1000;

/** 소속 목록 정제: 문자열만, trim, 빈값 제거, 중복 제거, 개수/길이 상한 적용. */
export function sanitizeOrganizations(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of input) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim().slice(0, MAX_ORGANIZATION_LENGTH);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= MAX_ORGANIZATIONS) break;
  }
  return result;
}

/** 메모 정제: 문자열, trim, 최대 길이. 비면 빈 문자열(필드 초기화용). */
export function sanitizeMemo(input: unknown): string {
  if (typeof input !== "string") return "";
  return input.trim().slice(0, MAX_MEMO_LENGTH);
}
