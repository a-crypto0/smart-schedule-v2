// src/features/settings/hooks/useTeamConfig.ts
"use client";
import { useEffect, useState } from "react";
import { subscribeTeamConfig } from "@/services/team-config.service";

/** 관리자가 설정한 팀 목록을 구독. 설정 문서가 없으면 빈 배열(소비자가 DEFAULT_TEAMS로 폴백). */
export function useTeamConfig(): string[] {
  const [teams, setTeams] = useState<string[]>([]);
  useEffect(() => subscribeTeamConfig((cfg) => setTeams(cfg?.teams ?? [])), []);
  return teams;
}
