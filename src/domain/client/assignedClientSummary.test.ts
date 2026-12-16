// src/domain/client/assignedClientSummary.test.ts
// 지원인력 담당 대상자 요약(B5-011) — 문서에서 고른 필드만 남는지, 화면 모양으로 바꿨을 때 담당 판정이 그대로인지.
import { describe, expect, it } from "vitest";
import { getAssignedClients, getCalendarClientScope, getDefaultClientScope } from "@/domain/access/permissions";
import type { AppUser } from "@/types";
import {
  assignedClientSummaryToClient,
  clientServiceNames,
  toAssignedClientSummary,
} from "./assignedClientSummary";

const WORKER = { uid: "w1", role: "worker", roles: ["worker"], isActive: true } as AppUser;

describe("toAssignedClientSummary", () => {
  it("이름과 서비스 이름(한도의 키)만 남긴다", () => {
    expect(toAssignedClientSummary("c1", {
      name: "김대상",
      serviceLimits: { 활동지원: 140, 방문요양: 1_500_000 },
      // 아래는 응답에 나가면 안 되는 값들 — 함수 입력 타입 밖이라 그대로 넘긴다.
      ...({ longTermCareGrade: "3등급", longTermCareMonthlyAmount: 1_500_000, team: "1팀" } as object),
    })).toEqual({ id: "c1", name: "김대상", services: ["활동지원", "방문요양"] });
  });

  it("한도가 없거나 모양이 이상하면 서비스 없음, 이름이 없으면 빈 문자열", () => {
    expect(toAssignedClientSummary("c1", undefined)).toEqual({ id: "c1", name: "", services: [] });
    expect(toAssignedClientSummary("c1", { name: 3, serviceLimits: ["활동지원"] })).toEqual({ id: "c1", name: "", services: [] });
  });
});

describe("assignedClientSummaryToClient", () => {
  const client = assignedClientSummaryToClient({ id: "c1", name: "김대상", services: ["활동지원"] }, "w1");

  it("한도·바우처·장기요양 필드가 없다 — 배정 계산은 '배정 모름'으로 본다", () => {
    expect(client.serviceLimits).toBeUndefined();
    expect(client.activitySupportVoucher).toBeUndefined();
    expect(client.longTermCareGrade).toBeUndefined();
    expect(client.longTermCareMonthlyAmount).toBeUndefined();
  });

  it("본인 담당으로 판정된다 — 홈·달력의 조회 범위가 예전 구독과 같다", () => {
    expect(getAssignedClients(WORKER, [client]).map((c) => c.id)).toEqual(["c1"]);
    expect(getDefaultClientScope(WORKER, [client])).toEqual(["c1"]);
    expect(getCalendarClientScope(WORKER, [client], [])).toEqual(["c1"]);
  });

  it("홈 카드 서비스 배지는 받은 서비스 이름을 쓴다", () => {
    expect(clientServiceNames(client)).toEqual(["활동지원"]);
  });
});

describe("clientServiceNames", () => {
  it("대상자 문서면 한도의 키를 쓴다(사회복지사·관리자 홈 — 동작 불변)", () => {
    expect(clientServiceNames({ serviceLimits: { 활동지원: 100, 자부담: 5 } })).toEqual(["활동지원", "자부담"]);
    expect(clientServiceNames({})).toEqual([]);
  });
});
