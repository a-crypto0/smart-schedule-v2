// src/server/routes/house-coach-config.test.ts
// 주거코치 근무 코드 프리셋·코치별 급여 파라미터(settings/houseCoachConfig) 저장(A3-008) — 관리자 전용(역할 행렬은
// `editRoutes.access.test.ts`). 문서를 통째로 바꾸므로 받은 것을 검증·정제해 그대로 싣는다: 코드는 앞뒤 공백 없이 겹치지 않게,
// 휴게 0분은 0 그대로(빠지면 급여가 레거시 60분을 공제한다 — A6-001), 야간 휴게는 전체 휴게 이하. 급여 파라미터에 새로 넣는 코치는
// 있고·활성·주거코치 역할이어야 하고(400 invalid-coach — 설계 D3-03), 이미 든 키는 코치가 사용 중지돼도 그대로 둔다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { PUT } from "./house-coach-config";

function put(body: unknown): Promise<Response> {
  return PUT(new NextRequest("https://example.test/api/house-coach-config", {
    method: "PUT",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

const preset = (over: Record<string, unknown> = {}) => ({
  code: "D", startTime: "09:00", endTime: "18:00", isOvernightEnd: false, breakMinutes: 60, nightBreakMinutes: 0, ...over,
});
const params = (over: Record<string, unknown> = {}) => ({ dailyContractHours: 8, weeklyRestEligible: true, ...over });

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  seedFakeUser("c1", ["coach"]);
  seedFakeUser("c2", ["coach", "worker"]);
  seedFakeUser("off", ["coach"], { isActive: false });
  seedFakeUser("w1", ["worker"]);
  // old: 이미 파라미터가 있는 코치 — 지금은 사용 중지됐다.
  seedFakeUser("old", ["coach"], { isActive: false });
  fakeFirebase.docs.set("settings/houseCoachConfig", { presets: [preset({ code: "OLD" })], coachParams: { old: params() }, updatedAt: "2026-01-01" });
});

describe("PUT /api/house-coach-config", () => {
  it("프리셋은 프리셋 문서, 급여 파라미터는 관리자 전용 문서로 통째로 바꾸고(옛 사본은 지워진다) 건수만 감사 로그에 남긴다(설계 D3-06)", async () => {
    const response = await put({
      presets: [preset({ code: "  N  ", startTime: "22:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 120, nightBreakMinutes: 60 }), preset({ breakMinutes: 0 })],
      coachParams: { c1: params({ teamId: "  1팀 " }), c2: params({ dailyContractHours: 7.5, weeklyRestEligible: false }) },
    });
    expect(response.status).toBe(200);
    const stored = fakeFirebase.docs.get("settings/houseCoachConfig");
    expect(stored).toEqual({
      presets: [
        { code: "N", startTime: "22:00", endTime: "09:00", isOvernightEnd: true, breakMinutes: 120, nightBreakMinutes: 60 },
        // 휴게 0분은 키째 0 — 빠지면 급여 계산이 레거시 기본 60분을 공제한다(A6-001).
        { code: "D", startTime: "09:00", endTime: "18:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0 },
      ],
      updatedAt: expect.any(String),
    });
    // 사회복지사·주거코치가 읽는 프리셋 문서에는 급여 파라미터가 남지 않는다.
    expect(stored).not.toHaveProperty("coachParams");
    expect(fakeFirebase.docs.get("settings/houseCoachPayroll")).toEqual({
      coachParams: { c1: { dailyContractHours: 8, weeklyRestEligible: true, teamId: "1팀" }, c2: { dailyContractHours: 7.5, weeklyRestEligible: false } },
      updatedAt: stored?.updatedAt,
    });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "settings.houseCoachConfig.update", summary: expect.objectContaining({ presetCount: 2, coachParamCount: 2 }) });
    expect(JSON.stringify(fakeWritesTo("auditLogs/")[0].data)).not.toContain("22:00");
  });

  it.each([
    ["빈 코드", { presets: [preset({ code: "  " })], coachParams: {} }],
    ["20자를 넘는 코드", { presets: [preset({ code: "가".repeat(21) })], coachParams: {} }],
    ["야간 휴게가 전체 휴게보다 길다", { presets: [preset({ breakMinutes: 30, nightBreakMinutes: 60 })], coachParams: {} }],
    ["음수 휴게", { presets: [preset({ breakMinutes: -10 })], coachParams: {} }],
    ["자정 넘김 표시 없이 끝이 이르다", { presets: [preset({ startTime: "22:00", endTime: "06:00" })], coachParams: {} }],
    ["프리셋 51개", { presets: Array.from({ length: 51 }, (_, n) => preset({ code: `C${n}` })), coachParams: {} }],
    ["1일 소정근로 0시간", { presets: [], coachParams: { c1: params({ dailyContractHours: 0 }) } }],
    ["1일 소정근로 24시간 초과", { presets: [], coachParams: { c1: params({ dailyContractHours: 25 }) } }],
    ["주휴 여부 누락", { presets: [], coachParams: { c1: { dailyContractHours: 8 } } }],
    ["빈 팀", { presets: [], coachParams: { c1: params({ teamId: " " }) } }],
    ["코치 id 형식", { presets: [], coachParams: { "a/b": params() } }],
    ["파라미터가 배열", { presets: [], coachParams: [] }],
    ["프리셋 누락", { coachParams: {} }],
  ])("%s — 400 invalid-house-coach-config, 기존 설정을 덮지 않는다", async (_label, body) => {
    const before = fakeFirebase.docs.get("settings/houseCoachConfig");
    const response = await put(body);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-house-coach-config" } });
    expect(fakeFirebase.docs.get("settings/houseCoachConfig")).toBe(before);
    expect(fakeFirebase.writes).toEqual([]);
  });

  it.each([
    ["사용 중지된 코치", "off"],
    ["주거코치 역할이 없는 계정", "w1"],
    ["없는 계정", "ghost"],
  ])("급여 파라미터에 %s를 새로 넣으면 400 invalid-coach — 기존 설정을 덮지 않는다(설계 D3-03)", async (_label, coachId) => {
    const before = fakeFirebase.docs.get("settings/houseCoachConfig");
    const response = await put({ presets: [], coachParams: { old: params(), c1: params(), [coachId]: params() } });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-coach" } });
    expect(fakeFirebase.docs.get("settings/houseCoachConfig")).toBe(before);
    expect(fakeFirebase.writes).toEqual([]);
  });

  it("이미 든 코치의 파라미터는 코치가 사용 중지돼도 고치고 남길 수 있다 — 새로 넣은 코치만 사용자 문서를 읽는다", async () => {
    fakeFirebase.log.length = 0;
    expect((await put({ presets: [], coachParams: { old: params({ dailyContractHours: 6 }), c2: params() } })).status).toBe(200);
    expect(fakeFirebase.docs.get("settings/houseCoachPayroll")?.coachParams).toEqual({
      old: { dailyContractHours: 6, weeklyRestEligible: true }, c2: { dailyContractHours: 8, weeklyRestEligible: true },
    });
    expect(fakeFirebase.log.filter((entry) => entry.startsWith("tx."))).toEqual([
      "tx.getAll settings/houseCoachConfig,settings/houseCoachPayroll",
      "tx.getAll users/c2",
    ]);
  });

  it("옮긴 뒤에는 관리자 전용 문서의 키가 '이미 든 코치'다 — 프리셋 문서에 옛 사본이 남아도 보지 않는다(설계 D3-06)", async () => {
    seedFakeUser("moved", ["coach"], { isActive: false });
    fakeFirebase.docs.set("settings/houseCoachPayroll", { coachParams: { moved: params() }, updatedAt: "2026-02-01" });
    expect((await put({ presets: [], coachParams: { moved: params({ dailyContractHours: 7 }) } })).status).toBe(200);

    fakeFirebase.docs.set("settings/houseCoachConfig", { presets: [], coachParams: { old: params() }, updatedAt: "2026-01-01" });
    const response = await put({ presets: [], coachParams: { moved: params(), old: params() } });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-coach" } });
  });

  // 근무표 가져오기는 코드를 대소문자 없이 찾고, 주휴·연차·교육·'공' 접두사를 근무 코드보다 먼저 읽는다 — 그런 코드는 칸에서 찾을 수 없다(설계 D5-04).
  it.each([
    ["앞뒤 공백을 빼면 겹치는 코드", [preset({ code: "D" }), preset({ code: " D " })]],
    ["대소문자만 다른 코드", [preset({ code: "D" }), preset({ code: "d" })]],
    ["주휴 표시 글자", [preset({ code: "주휴" })]],
    ["연차 별칭", [preset({ code: "연가" })]],
    ["교육으로 시작", [preset({ code: "교육A" })]],
    ["회의로 시작", [preset({ code: "회의" })]],
    ["공휴일 접두사로 시작", [preset({ code: "공D" })]],
  ])("%s — 400 invalid-house-coach-code, 기존 설정을 덮지 않는다", async (_label, presets) => {
    const before = fakeFirebase.docs.get("settings/houseCoachConfig");
    const response = await put({ presets, coachParams: {} });
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-house-coach-code" } });
    expect(fakeFirebase.docs.get("settings/houseCoachConfig")).toBe(before);
    expect(fakeFirebase.writes).toEqual([]);
  });
});
