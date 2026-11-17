// src/server/routes/schedule-scenarios.test.ts
// 시나리오 저장 경계 — 갱신은 시나리오의 달을 바꿀 수 없다. 다른 달로 옮겨진 스냅샷은 그 달에서
// 반영할 때 실제 근무 전부를 삭제 후보로 만든다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  editor: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  commit: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.editor,
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => ({ id: id ?? `${name}-new`, path: `${name}/${id ?? "new"}`, get: mocks.get }),
    }),
    batch: () => ({ set: mocks.set, delete: vi.fn(), commit: mocks.commit }),
  }),
}));

import { POST } from "./schedule-scenarios";

const SNAPSHOT_ROW = {
  id: "row-1", date: "2026-08-03", clientId: "c1", clientName: "대상자", service: "활동지원",
  workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3,
};

function request(body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/schedule-scenarios", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function stored(over: Record<string, unknown> = {}) {
  return {
    exists: true,
    data: () => ({
      name: "8월안", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW], ownerId: "staff1",
      createdBy: "staff1", createdAt: "2026-08-01T00:00:00.000Z",
      baseline: [{ id: "live-1", clientId: "c1", updatedAt: "2026-08-01T00:00:00.000Z" }], scopeClientIds: ["c1"],
      ...over,
    }),
  };
}

/** batch.set 호출 중 시나리오 문서(감사 로그 아님)에 쓴 값. */
function scenarioWrites() {
  return mocks.set.mock.calls.filter(([ref]) => String(ref.path).startsWith("scheduleScenarios/"));
}

describe("schedule-scenarios route — 갱신의 달 고정", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.get.mockResolvedValue(stored());
    mocks.commit.mockResolvedValue(undefined);
  });

  it.each([
    ["다음 달", { year: 2026, month: 9 }],
    ["다른 해의 같은 달", { year: 2027, month: 8 }],
  ])("저장된 달과 다른 달(%s)로 갱신하면 409로 거부하고 아무것도 쓰지 않는다", async (_label, ym) => {
    const response = await POST(request({ id: "scenario-1", name: "8월안", ...ym, snapshot: [SNAPSHOT_ROW] }));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "scenario-month-mismatch" });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("같은 달 갱신은 저장하고 원본 범위(baseline·scopeClientIds)를 유지한다", async () => {
    const response = await POST(request({ id: "scenario-1", name: "8월안 수정", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW] }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "scenario-1" });
    expect(mocks.commit).toHaveBeenCalledTimes(1);
    const writes = scenarioWrites();
    expect(writes).toHaveLength(1);
    expect(writes[0][1]).toMatchObject({
      name: "8월안 수정", year: 2026, month: 8, ownerId: "staff1",
      baseline: [{ id: "live-1", clientId: "c1", updatedAt: "2026-08-01T00:00:00.000Z" }], scopeClientIds: ["c1"],
    });
  });

  it("저장된 원본 범위까지 합쳐 문서 상한(800KB)을 넘으면 413으로 거부하고 쓰지 않는다", async () => {
    // 요청 본문(512KB 상한)만으로는 닿지 않는 검사다 — 갱신이 저장된 baseline을 이어받을 때만 넘는다.
    mocks.get.mockResolvedValue(stored({
      baseline: [{ id: "live-1", clientId: "c1", updatedAt: "x".repeat(800_000) }],
    }));
    const response = await POST(request({ id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW] }));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "request-too-large" });
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("만들기는 기존 문서를 읽지 않고 요청한 달로 저장한다", async () => {
    const response = await POST(request({ name: "9월안", year: 2026, month: 9, snapshot: [], scopeClientIds: ["c1"] }));

    expect(response.status).toBe(200);
    expect(mocks.get).not.toHaveBeenCalled();
    expect(scenarioWrites()[0][1]).toMatchObject({ name: "9월안", year: 2026, month: 9 });
  });

  it("남의 시나리오는 달 비교 전에 권한으로 거부한다", async () => {
    mocks.get.mockResolvedValue(stored({ ownerId: "staff2" }));
    const response = await POST(request({ id: "scenario-1", name: "8월안", year: 2026, month: 9, snapshot: [] }));

    expect(response.status).toBe(403);
    expect(mocks.commit).not.toHaveBeenCalled();
  });
});

describe("schedule-scenarios route — 연도 범위 (B2-005)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.commit.mockResolvedValue(undefined);
  });

  it("다른 라우트와 같은 2020~2100년만 받는다 — 예전에는 시나리오만 2000년부터 받았다", async () => {
    const before = await POST(request({ name: "옛 달", year: 2019, month: 8, snapshot: [] }));
    expect(before.status).toBe(400);
    expect(await before.json()).toEqual({ error: "invalid-scenario" });

    const first = await POST(request({ name: "첫 해", year: 2020, month: 1, snapshot: [] }));
    expect(first.status).toBe(200);
  });
});
