// src/services/scenario.service.ts
// 근무표 시나리오(복사본) 읽기/쓰기. 읽기는 클라이언트 SDK onSnapshot(rules: admin/staff),
// 쓰기는 /api/schedule-scenarios 서버 경계(감사 로그·검증). schedules와 완전히 분리된 컬렉션.
import {
  collection, onSnapshot, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { ScheduleScenario, ScenarioWriteInput } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

export function subscribeScenariosByMonth(
  year: number,
  month: number,
  cb: (scenarios: ScheduleScenario[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULE_SCENARIOS),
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
