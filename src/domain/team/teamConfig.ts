// src/domain/team/teamConfig.ts
// 대상자 팀(1팀/2팀/3팀 … 확장 가능) 관련 순수 헬퍼 — 서버/클라 공용, Firebase 의존 없음.

export const DEFAULT_TEAMS = ["1팀", "2팀", "3팀"] as const;
export const MAX_TEAMS = 30;
export const MAX_TEAM_NAME_LENGTH = 20;

/** 팀 목록/사용자 팀 배열 정제: 문자열만, trim, 빈값·중복 제거, 개수/길이 상한. */
export function sanitizeTeamList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of input) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim().slice(0, MAX_TEAM_NAME_LENGTH);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_TEAMS) break;
  }
  return out;
}

/** 대상자 단일 팀 값 정제: 문자열·trim·길이 상한. 비면 undefined(=팀 없음). */
export function sanitizeTeamName(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const trimmed = input.trim().slice(0, MAX_TEAM_NAME_LENGTH);
  return trimmed.length > 0 ? trimmed : undefined;
}
