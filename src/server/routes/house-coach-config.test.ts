// src/server/routes/house-coach-config.test.ts
// 주거코치 근무 코드 프리셋·코치별 급여 파라미터(settings/houseCoachConfig) 저장(A3-008) — 관리자 전용(역할 행렬은
// `editRoutes.access.test.ts`). 문서를 통째로 바꾸므로 받은 것을 검증·정제해 그대로 싣는다: 코드는 앞뒤 공백 없이 겹치지 않게,
// 휴게 0분은 0 그대로(빠지면 급여가 레거시 60분을 공제한다 — A6-001), 야간 휴게는 전체 휴게 이하.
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
  fakeFirebase.docs.set("settings/houseCoachConfig", { presets: [preset({ code: "OLD" })], coachParams: { old: params() }, updatedAt: "2026-01-01" });
});

describe("PUT /api/house-coach-config", () => {
  it("받은 프리셋·파라미터로 문서를 통째로 바꾸고 건수만 감사 로그에 남긴다", async () => {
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
      coachParams: { c1: { dailyContractHours: 8, weeklyRestEligible: true, teamId: "1팀" }, c2: { dailyContractHours: 7.5, weeklyRestEligible: false } },
      updatedAt: expect.any(String),
    });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "settings.houseCoachConfig.update", summary: expect.objectContaining({ presetCount: 2, coachParamCount: 2 }) });
    expect(JSON.stringify(fakeWritesTo("auditLogs/")[0].data)).not.toContain("22:00");
  });

  it.each([
    ["앞뒤 공백을 빼면 겹치는 코드", { presets: [preset({ code: "D" }), preset({ code: " D " })], coachParams: {} }],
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
});
