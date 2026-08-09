// src/services/scenario.service.ts
// 근무표 시나리오(복사본) 읽기/쓰기. 읽기는 클라이언트 SDK onSnapshot(rules: 관리자 전체·사회복지사 본인 것),
// 쓰기는 /api/schedule-scenarios 서버 경계(감사 로그·검증). schedules와 완전히 분리된 컬렉션.
import {
  collection, onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { AppUser, ScheduleScenario, ScenarioWriteInput } from "@/types";
import { hasRole } from "@/domain/access/roles";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

/**
 * 그 달의 시나리오 구독. 사회복지사는 rules상 본인 것만 읽을 수 있으므로 `ownerId` 조건을
 * 반드시 함께 건다 — 빠지면 남의 문서가 결과에 섞여 쿼리 전체가 permission-denied가 된다.
 * (이 조건은 `ownerId+year+month+updatedAt` 복합 인덱스를 쓴다.)
 */
export function subscribeScenariosByMonth(
  year: number,
  month: number,
  user: AppUser | null,
  cb: (scenarios: ScheduleScenario[]) => void,
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  const ownerConstraint = hasRole(user, "admin") ? [] : [where("ownerId", "==", user.uid)];
  const q = query(
    collection(db, COLLECTIONS.SCHEDULE_SCENARIOS),
    ...ownerConstraint,
    where("year", "==", year),
    where("month", "==", month),
    orderBy("updatedAt", "desc"),
  );
  return onSnapshot(
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ScheduleScenario))),
    (err) => notifySubscriptionError("subscribeScenarios", err),
  );
}

/** create(id 없음) 또는 update(id 있음). 서버가 부여한 문서 id를 반환한다. */
export async function saveScenario(input: ScenarioWriteInput): Promise<string> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/schedule-scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to save scenario");
  }
  const data = await response.json();
  return data.id as string;
}

export async function deleteScenario(id: string): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/schedule-scenarios", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ id }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to delete scenario");
  }
}
