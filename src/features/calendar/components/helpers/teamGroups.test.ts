import { describe, expect, it } from "vitest";
import { buildTeamGroups } from "@/features/calendar/components/helpers/teamGroups";
import type { Client } from "@/types";

const client = (id: string, name: string, team?: string): Client => ({
  id, name, team, assignedStaffIds: [], isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
});

describe("buildTeamGroups", () => {
  it("groups the loaded clients by team", () => {
    const groups = buildTeamGroups([
      client("c1", "이영호", "1팀"),
      client("c2", "김덕연", "2팀"),
      client("c3", "박서준", "1팀"),
    ]);

    expect(groups).toEqual([
      { name: "1팀", clientIds: ["c1", "c3"] },
      { name: "2팀", clientIds: ["c2"] },
    ]);
  });

  it("drops clients that have no team", () => {
    // 묶을 축이 없다 — 팀 버튼으로는 고를 수 없고 대상자 필터로 고른다.
    expect(buildTeamGroups([client("c1", "이영호")])).toEqual([]);
  });

  it("sorts team names in Korean collation", () => {
    const groups = buildTeamGroups([
      client("c1", "이영호", "하늘팀"),
      client("c2", "김덕연", "가온팀"),
      client("c3", "박서준", "나래팀"),
    ]);

    expect(groups.map((g) => g.name)).toEqual(["가온팀", "나래팀", "하늘팀"]);
  });

  it("returns nothing for an empty client list", () => {
    expect(buildTeamGroups([])).toEqual([]);
  });
});
