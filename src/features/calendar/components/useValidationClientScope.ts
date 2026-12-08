// src/features/calendar/components/useValidationClientScope.ts
// 저장 전 검증 조회에 쓰는 대상자 스코프의 identity를 내용 기반으로 고정하는 훅.
"use client";
import { useMemo } from "react";
import { clientScopeKey, getValidationClientScope } from "@/domain/access/permissions";
import type { AppUser, Client } from "@/types";

/**
 * `getValidationClientScope`는 매번 새 배열을 반환한다. 그대로 deps에 넣으면 무관한 `clients`
 * 스냅샷 하나에도 검증 조회 effect가 다시 돌아 결과 전량이 재과금된다
 * (패턴 적용·이달 복사 패널이 그 경로였다). 내용 기반 키로 identity를 고정해
 * **실제 스코프가 바뀔 때만** 새 배열을 내보낸다 — `useCalendarData`의 가시 스코프와 같은 방식이다.
 *
 * 반환 `null`은 "스코프 없이 조회해도 되는 사용자"(admin)를 뜻한다. coach는 빈 배열이다.
 */
export function useValidationClientScope(
  user: AppUser | null,
  clients: Client[],
): string[] | null {
  const raw = getValidationClientScope(user, clients);
  const key = clientScopeKey(raw);
  return useMemo(
    () => raw,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 내용 기반 키로 배열 identity를 고정한다.
    [key],
  );
}
