// src/services/team-config.service.ts
import { doc, onSnapshot, Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { TeamConfig } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

const TEAM_CONFIG_DOC = "teamConfig";

/** 팀 목록 구독 (rules: 활성 사용자 read 허용). 문서가 없으면 null. */
export function subscribeTeamConfig(cb: (config: TeamConfig | null) => void): Unsubscribe {
  return onSnapshot(
    doc(db, COLLECTIONS.SETTINGS, TEAM_CONFIG_DOC),
    (snap) => cb(snap.exists() ? (snap.data() as TeamConfig) : null),
    (err) => notifySubscriptionError("subscribeTeamConfig", err),
  );
}

/** 팀 목록 저장 — 서버 경계(admin 전용). */
export async function saveTeamConfig(teams: string[]): Promise<void> {
  const token = await getRequiredIdToken();
  const response = await fetch("/api/team-config", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ teams }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to save team config");
  }
}
