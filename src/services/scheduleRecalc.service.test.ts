// src/services/scheduleRecalc.service.test.ts
// '근무 다시 계산' 서비스의 요청 모양과 부수 효과 — 미리 보기는 `apply: false`, 실행은 `apply: true`, 오류는 서버 코드(없으면
// `schedule-recalc-failed`), 실행으로 고친 근무가 있으면 그 달의 이월 이력 캐시를 지운다. 다른 서비스의 같은 표는 `api-contract.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getIdToken: vi.fn(async () => "tok") }));
const history = vi.hoisted(() => ({ invalidated: [] as Array<string[] | undefined> }));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: auth.getIdToken } } }));
vi.mock("@/utils/scheduleHistoryCache", () => ({
  invalidateHistoricalScheduleCache: (months?: string[]) => { history.invalidated.push(months); },
}));

import { applyScheduleRecalc, previewScheduleRecalc } from "./scheduleRecalc.service";

const INPUT = { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"] };
const net = { calls: [] as Array<{ url: string; init?: RequestInit }>, reply: { status: 200, json: {} as unknown } };

beforeEach(() => {
  net.calls = [];
  history.invalidated = [];
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    net.calls.push({ url: String(url), init });
    return new Response(JSON.stringify(net.reply.json), { status: net.reply.status });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const sent = () => net.calls.map(({ url, init }) => ({
  url,
  method: init?.method,
  headers: init?.headers,
  json: JSON.parse(String(init?.body)),
}));
const JSON_AUTH = { "Content-Type": "application/json", Authorization: "Bearer tok" };

describe("scheduleRecalc.service", () => {
  it("미리 보기는 apply: false로 보내고 응답을 그대로 돌려준다 — 캐시를 건드리지 않는다", async () => {
    net.reply = { status: 200, json: { applied: false, changeCount: 3 } };
    expect(await previewScheduleRecalc(INPUT)).toEqual({ applied: false, changeCount: 3 });
    expect(sent()).toEqual([{ url: "/api/admin/schedule-recalc", method: "POST", headers: JSON_AUTH, json: { ...INPUT, apply: false } }]);
    expect(history.invalidated).toEqual([]);
  });

  it("실행은 apply: true로 보내고, 고친 근무가 있을 때만 그 달의 이력 캐시를 지운다", async () => {
    net.reply = { status: 200, json: { applied: true, updatedCount: 0, skippedCount: 0, months: ["2026-12"] } };
    await applyScheduleRecalc(INPUT);
    expect(history.invalidated).toEqual([]);
    net.reply = { status: 200, json: { applied: true, updatedCount: 2, skippedCount: 0, months: ["2026-12"] } };
    await applyScheduleRecalc(INPUT);
    expect(sent()[1]).toEqual({ url: "/api/admin/schedule-recalc", method: "POST", headers: JSON_AUTH, json: { ...INPUT, apply: true } });
    expect(history.invalidated).toEqual([["2026-12"]]);
  });

  it("오류는 서버 코드, 코드가 없으면 schedule-recalc-failed", async () => {
    net.reply = { status: 400, json: { error: "invalid-recalc-too-many" } };
    await expect(previewScheduleRecalc(INPUT)).rejects.toThrow(/^invalid-recalc-too-many$/);
    net.reply = { status: 500, json: {} };
    await expect(applyScheduleRecalc(INPUT)).rejects.toThrow(/^schedule-recalc-failed$/);
    expect(history.invalidated).toEqual([]);
  });
});
