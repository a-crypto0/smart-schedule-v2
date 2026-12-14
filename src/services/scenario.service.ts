// src/services/scenario.service.ts
// 근무표 시나리오(복사본) 읽기/쓰기. 읽기는 클라이언트 SDK onSnapshot(rules: 관리자 전체·사회복지사 본인 것),
// 쓰기는 /api/schedule-scenarios 서버 경계(감사 로그·검증). schedules와 완전히 분리된 컬렉션.
import {
  collection, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { AppUser, ScheduleScenario, ScenarioWriteInput } from "@/types";
import { hasRole } from "@/domain/access/roles";
import { apiJson, apiSend } from "./api-client";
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
  return listenMetered("scenarios.month",
    q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as ScheduleScenario))),
    (err) => notifySubscriptionError("subscribeScenarios", err),
  );
}

/** create(id 없음) 또는 update(id 있음). 서버가 부여한 문서 id를 반환한다. */
export async function saveScenario(input: ScenarioWriteInput): Promise<string> {
  const data = await apiJson<{ id: string }>("/api/schedule-scenarios", {
    method: "POST",
    json: input,
    fallback: "Failed to save scenario",
  });
  return data.id;
}

export async function deleteScenario(id: string): Promise<void> {
  await apiSend("/api/schedule-scenarios", { method: "DELETE", json: { id }, fallback: "Failed to delete scenario" });
}

/**
 * 실제 반영의 결과를 시나리오 문서에 남긴다(설계 D4-05) — 목록이 '반영됨'·'반영 중단'을 보이고 화면이 다시 반영을 확인·막는다.
 * 건수는 반영이 보낸(중단이면 보내려던) 새 근무·삭제 수다.
 */
export async function markScenarioPromotion(
  id: string,
  outcome: "promoted" | "interrupted",
  counts: { added: number; deleted: number },
): Promise<void> {
  await apiSend("/api/schedule-scenarios", {
    method: "PATCH",
    json: { id, outcome, ...counts },
    fallback: "Failed to mark scenario promotion",
  });
}
