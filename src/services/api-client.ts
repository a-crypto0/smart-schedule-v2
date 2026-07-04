// src/services/api-client.ts
// 서비스 레이어 공용 인증 fetch 헬퍼. 각 서비스에 복제돼 있던
// getRequiredIdToken(9개 파일 동일 구현)을 단일화한다.
import { auth } from "@/lib/firebase";

export async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}
