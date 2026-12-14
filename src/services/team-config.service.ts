// src/services/team-config.service.ts
import { doc, Unsubscribe } from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import type { TeamConfig } from "@/types";
import { apiSend } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";

const TEAM_CONFIG_DOC = "teamConfig";

/** 팀 목록 구독 (rules: 활성 사용자 read 허용). 문서가 없으면 null. */
export function subscribeTeamConfig(cb: (config: TeamConfig | null) => void): Unsubscribe {
  return listenMetered("teamConfig",
    doc(db, COLLECTIONS.SETTINGS, TEAM_CONFIG_DOC),
    (snap) => cb(snap.exists() ? (snap.data() as TeamConfig) : null),
    (err) => notifySubscriptionError("subscribeTeamConfig", err),
  );
}

/** 팀 목록 저장 — 서버 경계(admin 전용). */
export async function saveTeamConfig(teams: string[]): Promise<void> {
  await apiSend("/api/team-config", { method: "PUT", json: { teams }, fallback: "Failed to save team config" });
}
