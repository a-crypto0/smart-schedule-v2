// src/features/calendar/components/helpers/teamGroups.test.ts
import { describe, expect, it } from "vitest";
import { buildTeamGroups, clientIdsForTeams, fullySelectedTeamNames } from "@/features/calendar/components/helpers/teamGroups";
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

describe("clientIdsForTeams", () => {
  const teams = [
    { name: "1팀", clientIds: ["c1", "c3"] },
    { name: "2팀", clientIds: ["c2"] },
    { name: "3팀", clientIds: ["c4"] },
  ];

  it("고른 팀들의 대상자를 팀 순서대로 합친다", () => {
    expect(clientIdsForTeams(teams, ["3팀", "1팀"])).toEqual(["c1", "c3", "c4"]);
  });

  it("아무 팀도 안 고르면 빈 목록 — 대상자 필터가 통째로 풀린다", () => {
    expect(clientIdsForTeams(teams, [])).toEqual([]);
  });

  it("모르는 팀 이름은 무시한다", () => {
    expect(clientIdsForTeams(teams, ["없는팀", "2팀"])).toEqual(["c2"]);
  });

  it("한 대상자가 두 팀에 걸려도 한 번만 담는다", () => {
    const overlapping = [
      { name: "1팀", clientIds: ["c1", "c2"] },
      { name: "2팀", clientIds: ["c2", "c3"] },
    ];
    expect(clientIdsForTeams(overlapping, ["1팀", "2팀"])).toEqual(["c1", "c2", "c3"]);
  });
});

describe("fullySelectedTeamNames", () => {
  const teams = [
    { name: "1팀", clientIds: ["c1", "c3"] },
    { name: "2팀", clientIds: ["c2"] },
  ];

  it("팀 대상자가 전부 선택됐을 때만 그 팀이 체크된다", () => {
    expect(fullySelectedTeamNames(teams, ["c1", "c3"])).toEqual(["1팀"]);
    expect(fullySelectedTeamNames(teams, ["c1", "c2", "c3"])).toEqual(["1팀", "2팀"]);
  });

  it("팀의 일부만 고르면 체크가 풀린다 — 대상자를 개별로 고른 상태", () => {
    // 체크 상태를 따로 저장하지 않고 대상자 선택에서 파생하기 때문에 생기는 동작이고,
    // 이게 팀이 4번째 필터 축이 되지 않게 막아 준다.
    expect(fullySelectedTeamNames(teams, ["c1"])).toEqual([]);
  });

  it("선택이 비면 어떤 팀도 체크되지 않는다", () => {
    expect(fullySelectedTeamNames(teams, [])).toEqual([]);
  });

  it("대상자가 없는 팀은 '전부 선택됨'으로 치지 않는다", () => {
    expect(fullySelectedTeamNames([{ name: "빈팀", clientIds: [] }], [])).toEqual([]);
  });
});
