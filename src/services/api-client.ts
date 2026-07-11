// src/services/api-client.ts
// 서비스 레이어 공용 인증 fetch 헬퍼. 각 서비스에 복제돼 있던
// getRequiredIdToken(9개 파일 동일 구현)을 단일화한다.
import { auth } from "@/lib/firebase";

export async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}

/**
 * 인증 토큰 + JSON 헤더를 붙여 /api/* 로 요청한다.
 * settings.service에 있던 동일 구현을 공용화 — 다른 서비스의 손수 짠
 * fetch 블록도 이 헬퍼로 통일할 수 있다(P1.5).
 */
export async function requestJson(path: string, init: RequestInit): Promise<Response> {
  const idToken = await getRequiredIdToken();
  return fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
      ...init.headers,
    },
  });
}

/** 응답이 실패면 서버가 준 error 메시지(없으면 fallback)로 throw. */
export async function assertOk(response: Response, fallback: string): Promise<void> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || fallback);
  }
}
