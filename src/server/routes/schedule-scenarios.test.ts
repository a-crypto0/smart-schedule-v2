// src/server/routes/schedule-scenarios.test.ts
// 시나리오 저장 경계 — 갱신은 시나리오의 달을 바꿀 수 없다. 다른 달로 옮겨진 스냅샷은 그 달에서
// 반영할 때 실제 근무 전부를 삭제 후보로 만든다.
// 소유자(만든 사람 + 관리자만 고치고 지운다, 소유자 표시가 없는 옛 문서는 관리자만 — B5-026)·원본 범위 고정·스냅샷 정규화·삭제도 여기서 본다(A3-008).
// 반영 결과 표시(PATCH)와 편집 저장이 그 표시를 지우지 않는 것도 본다(설계 D4-05).
// 어느 역할이 편집자인지는 실제 인증 경계로 `mutationRoutes.access.test.ts`가 본다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  editor: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  commit: vi.fn(),
  remove: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@/server/firebase/admin", () => ({
  requireScheduleEditor: mocks.editor,
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => ({ id: id ?? `${name}-new`, path: `${name}/${id ?? "new"}`, get: mocks.get }),
    }),
    batch: () => ({ set: mocks.set, delete: mocks.remove, update: mocks.update, commit: mocks.commit }),
    // 트랜잭션은 같은 get·set을 쓰고, 콜백이 던지지 않을 때만 커밋한다.
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const result = await fn({ get: (ref: { get: () => unknown }) => ref.get(), set: mocks.set });
      await mocks.commit();
      return result;
    },
  }),
}));

import { DELETE, PATCH, POST } from "./schedule-scenarios";

const SNAPSHOT_ROW = {
  id: "row-1", date: "2026-08-03", clientId: "c1", clientName: "대상자", service: "활동지원",
  workerId: "w1", workerName: "인력", startTime: "09:00", endTime: "12:00", hours: 3,
};

function request(body: unknown, method = "POST"): NextRequest {
  return new NextRequest("https://example.test/api/schedule-scenarios", {
    method,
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

/** set 호출 중 시나리오 문서(감사 로그 아님)에 쓴 값. */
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

const ADMIN = { uid: "admin1", name: "관리자", role: "admin" };
const STAFF = { uid: "staff1", name: "직원", role: "staff" };

function deleteRequest(body: unknown): NextRequest {
  return new NextRequest("https://example.test/api/schedule-scenarios", {
    method: "DELETE",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function json(response: Response) {
  return { status: response.status, body: await response.json() };
}

/** batch.set 호출 중 감사 로그에 쓴 값. */
function auditWrites() {
  return mocks.set.mock.calls.filter(([ref]) => String(ref.path).startsWith("auditLogs/")).map(([, data]) => data);
}

describe("schedule-scenarios route — 소유자: 만든 사람과 관리자만", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue(STAFF);
    mocks.get.mockResolvedValue(stored());
    mocks.commit.mockResolvedValue(undefined);
  });

  it("관리자는 남의 시나리오를 고친다 — 소유자·작성 기록은 원래 사람 것으로 남고 수정자만 관리자", async () => {
    mocks.editor.mockResolvedValue(ADMIN);
    const response = await POST(request({ id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW] }));

    expect(await json(response)).toEqual({ status: 200, body: { id: "scenario-1" } });
    expect(scenarioWrites()[0][1]).toMatchObject({
      ownerId: "staff1", createdBy: "staff1", createdAt: "2026-08-01T00:00:00.000Z", updatedBy: "admin1",
    });
  });

  // B5-026: 예전에는 편집자를 소유자로 봐서 아무 사회복지사나 옛 문서를 덮어쓰고 소유권까지 가져갔다.
  it("소유자 표시가 없는 옛 문서는 사회복지사가 고칠 수 없다 — 403 scenario-forbidden, 아무것도 쓰지 않는다", async () => {
    mocks.get.mockResolvedValue(stored({ ownerId: undefined, createdBy: undefined }));
    mocks.editor.mockResolvedValue({ uid: "staff2", name: "다른 직원", role: "staff" });
    const response = await POST(request({ id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: [] }));

    expect(await json(response)).toEqual({ status: 403, body: { error: "scenario-forbidden" } });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("소유자 표시가 없는 옛 문서는 관리자가 고친다 — 소유자 표시를 새로 붙이지 않는다(백필 없음)", async () => {
    mocks.get.mockResolvedValue(stored({ ownerId: undefined, createdBy: undefined }));
    mocks.editor.mockResolvedValue(ADMIN);
    const response = await POST(request({ id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: [] }));

    expect(response.status).toBe(200);
    const written = scenarioWrites()[0][1];
    expect(written).not.toHaveProperty("ownerId");
    expect(written).toMatchObject({ updatedBy: "admin1" });
  });

  it("갱신 요청이 실은 원본 범위(baseline·scopeClientIds)는 버리고 저장된 것을 쓴다 — 편집으로 반영 범위를 넓힐 수 없다", async () => {
    const response = await POST(request({
      id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW],
      baseline: [{ id: "live-9", clientId: "c9", updatedAt: "2026-08-02T00:00:00.000Z" }], scopeClientIds: ["c1", "c9"],
    }));

    expect(response.status).toBe(200);
    expect(scenarioWrites()[0][1]).toMatchObject({
      baseline: [{ id: "live-1", clientId: "c1", updatedAt: "2026-08-01T00:00:00.000Z" }], scopeClientIds: ["c1"],
    });
  });

  it("만들기는 본문의 소유자·작성자를 무시하고 편집자를 소유자로 저장한다", async () => {
    const response = await POST(request({
      name: "9월안", year: 2026, month: 9, snapshot: [], ownerId: "staff2", createdBy: "staff2", createdAt: "2020-01-01T00:00:00.000Z",
    }));

    expect(await json(response)).toEqual({ status: 200, body: { id: "scheduleScenarios-new" } });
    const written = scenarioWrites()[0][1];
    expect(written).toMatchObject({ ownerId: "staff1", createdBy: "staff1", updatedBy: "staff1" });
    expect(written.createdAt).not.toBe("2020-01-01T00:00:00.000Z");
  });

  it("없는 시나리오를 고치면 404 scenario-not-found", async () => {
    mocks.get.mockResolvedValue({ exists: false, data: () => undefined });
    const response = await POST(request({ id: "gone", name: "8월안", year: 2026, month: 8, snapshot: [] }));

    expect(await json(response)).toEqual({ status: 404, body: { error: "scenario-not-found" } });
    expect(mocks.commit).not.toHaveBeenCalled();
  });
});

describe("schedule-scenarios route — 삭제", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue(STAFF);
    mocks.get.mockResolvedValue(stored());
    mocks.commit.mockResolvedValue(undefined);
  });

  it("내 시나리오를 지우고 감사 로그에 이름·달·근무 수를 남긴다", async () => {
    const response = await DELETE(deleteRequest({ id: "scenario-1" }));

    expect(await json(response)).toEqual({ status: 200, body: { success: true } });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.remove.mock.calls[0][0].path).toBe("scheduleScenarios/scenario-1");
    expect(auditWrites()).toEqual([expect.objectContaining({
      action: "scenario.delete", actorUid: "staff1", summary: { name: "8월안", year: 2026, month: 8, scheduleCount: 1 },
    })]);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it("남의 시나리오는 403 scenario-forbidden — 아무것도 지우지 않는다", async () => {
    mocks.get.mockResolvedValue(stored({ ownerId: "staff2" }));
    const response = await DELETE(deleteRequest({ id: "scenario-1" }));

    expect(await json(response)).toEqual({ status: 403, body: { error: "scenario-forbidden" } });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("관리자는 남의 시나리오도 지운다", async () => {
    mocks.editor.mockResolvedValue(ADMIN);
    mocks.get.mockResolvedValue(stored({ ownerId: "staff2" }));
    expect((await DELETE(deleteRequest({ id: "scenario-1" }))).status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });

  // B5-026: 예전에는 아무 사회복지사나 옛 문서를 지울 수 있었다.
  it("소유자 표시가 없는 옛 문서는 사회복지사가 지울 수 없고(403) 관리자만 지운다", async () => {
    mocks.get.mockResolvedValue(stored({ ownerId: undefined }));
    expect(await json(await DELETE(deleteRequest({ id: "scenario-1" })))).toEqual({ status: 403, body: { error: "scenario-forbidden" } });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();

    mocks.editor.mockResolvedValue(ADMIN);
    expect((await DELETE(deleteRequest({ id: "scenario-1" }))).status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });

  it("없는 시나리오는 404 scenario-not-found", async () => {
    mocks.get.mockResolvedValue({ exists: false, data: () => undefined });
    expect(await json(await DELETE(deleteRequest({ id: "gone" })))).toEqual({ status: 404, body: { error: "scenario-not-found" } });
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it.each([
    ["id가 없다", {}],
    ["id가 문자열이 아니다", { id: 7 }],
    ["경로가 깨지는 id", { id: "a/b" }],
  ])("%s → 400 invalid-scenario, 문서도 읽지 않는다", async (_label, body) => {
    expect(await json(await DELETE(deleteRequest(body)))).toEqual({ status: 400, body: { error: "invalid-scenario" } });
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

describe("schedule-scenarios route — 입력 검사·스냅샷 정규화", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.editor.mockResolvedValue(STAFF);
    mocks.commit.mockResolvedValue(undefined);
  });

  it("스냅샷 근무의 모르는 필드는 버리고, 메모는 500자로 자르고, 2인 동시 지원 표시는 허용 서비스에만 남긴다", async () => {
    const response = await POST(request({
      name: "9월안", year: 2026, month: 9,
      snapshot: [
        { ...SNAPSHOT_ROW, pairSupport: true, note: "가".repeat(600), longTermCareMonthlyAmount: 1_000_000, ownerId: "x" },
        { ...SNAPSHOT_ROW, id: "row-2", service: "데이케어", pairSupport: true, isOvernightEnd: "yes" },
      ],
    }));

    expect(response.status).toBe(200);
    const [first, second] = scenarioWrites()[0][1].snapshot;
    expect(first).toEqual({
      ...SNAPSHOT_ROW, pairSupport: true, note: "가".repeat(500), createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    });
    expect(second).not.toHaveProperty("pairSupport");
    expect(second).not.toHaveProperty("isOvernightEnd");
  });

  it.each([
    ["연도 2101", { year: 2101 }],
    ["0월", { month: 0 }],
    ["13월", { month: 13 }],
    ["빈 이름", { name: "  " }],
    ["61자 이름", { name: "가".repeat(61) }],
    ["스냅샷 1001건", { snapshot: Array.from({ length: 1001 }, (_, index) => ({ ...SNAPSHOT_ROW, id: `row-${index}` })) }],
    ["모르는 서비스", { snapshot: [{ ...SNAPSHOT_ROW, service: "없는서비스" }] }],
    ["끝이 시작보다 이른데 익일 종료가 아니다", { snapshot: [{ ...SNAPSHOT_ROW, startTime: "12:00", endTime: "09:00" }] }],
    ["음수 시간", { snapshot: [{ ...SNAPSHOT_ROW, hours: -1 }] }],
    ["경로가 깨지는 대상자 id", { snapshot: [{ ...SNAPSHOT_ROW, clientId: "a/b" }] }],
    ["형식이 틀린 원본 지문", { baseline: [{ id: "live-1", clientId: "c1", updatedAt: "x", fingerprint: "ZZ" }] }],
  ])("%s → 400 invalid-scenario", async (_label, patch) => {
    const response = await POST(request({ name: "9월안", year: 2026, month: 9, snapshot: [], ...patch }));
    expect(await json(response)).toEqual({ status: 400, body: { error: "invalid-scenario" } });
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("2100년은 받는다(다른 기간 입력과 같은 상한)", async () => {
    expect((await POST(request({ name: "먼 미래", year: 2100, month: 12, snapshot: [] }))).status).toBe(200);
  });
});

describe("schedule-scenarios route — 반영 결과 표시 (설계 D4-05)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-20T05:00:00.000Z"));
    mocks.editor.mockResolvedValue({ uid: "staff1", name: "직원", role: "staff" });
    mocks.get.mockResolvedValue(stored());
    mocks.commit.mockResolvedValue(undefined);
  });
  afterEach(() => { vi.useRealTimers(); });

  it("반영됨을 시각·사람·건수와 함께 시나리오 문서에만 쓴다 — 감사 로그·편집 시각은 건드리지 않는다", async () => {
    const response = await PATCH(request({ id: "scenario-1", outcome: "promoted", added: 3, deleted: 2 }, "PATCH"));

    expect(response.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const [ref, data] = mocks.update.mock.calls[0];
    expect(ref.path).toBe("scheduleScenarios/scenario-1");
    expect(data).toEqual({
      promotion: { status: "promoted", at: "2026-08-20T05:00:00.000Z", by: "staff1", byName: "직원", added: 3, deleted: 2 },
    });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it("중단도 남긴다", async () => {
    const response = await PATCH(request({ id: "scenario-1", outcome: "interrupted", added: 1, deleted: 4 }, "PATCH"));

    expect(response.status).toBe(200);
    expect(mocks.update.mock.calls[0][1].promotion).toMatchObject({ status: "interrupted", added: 1, deleted: 4 });
  });

  it.each([
    ["모르는 결과", { id: "scenario-1", outcome: "done", added: 0, deleted: 0 }],
    ["건수 없음", { id: "scenario-1", outcome: "promoted" }],
    ["음수 건수", { id: "scenario-1", outcome: "promoted", added: -1, deleted: 0 }],
    ["소수 건수", { id: "scenario-1", outcome: "promoted", added: 1.5, deleted: 0 }],
    ["잘못된 id", { id: "a/b", outcome: "promoted", added: 0, deleted: 0 }],
  ])("입력이 틀리면(%s) 400 invalid-scenario — 읽지도 쓰지도 않는다", async (_label, body) => {
    const response = await PATCH(request(body, "PATCH"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid-scenario" });
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("남의 시나리오는 403 scenario-forbidden, 없는 시나리오는 404 — 쓰지 않는다", async () => {
    mocks.get.mockResolvedValueOnce(stored({ ownerId: "staff2" }));
    const forbidden = await PATCH(request({ id: "scenario-1", outcome: "promoted", added: 0, deleted: 0 }, "PATCH"));
    mocks.get.mockResolvedValueOnce({ exists: false, data: () => undefined });
    const missing = await PATCH(request({ id: "scenario-1", outcome: "promoted", added: 0, deleted: 0 }, "PATCH"));

    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: "scenario-forbidden" });
    expect(missing.status).toBe(404);
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("관리자는 남의 시나리오에도 남긴다", async () => {
    mocks.editor.mockResolvedValue({ uid: "admin1", name: "관리자", role: "admin" });
    mocks.get.mockResolvedValue(stored({ ownerId: "staff2" }));

    const response = await PATCH(request({ id: "scenario-1", outcome: "promoted", added: 0, deleted: 0 }, "PATCH"));

    expect(response.status).toBe(200);
    expect(mocks.update.mock.calls[0][1].promotion).toMatchObject({ by: "admin1", byName: "관리자" });
  });

  it("편집 저장(POST 갱신)은 문서를 통째로 바꿔도 반영 결과를 그대로 싣는다 — 늦게 온 저장이 '반영됨'을 지우지 않는다", async () => {
    const promotion = { status: "promoted", at: "2026-08-19T00:00:00.000Z", by: "staff1", byName: "직원", added: 1, deleted: 1 };
    mocks.get.mockResolvedValue(stored({ promotion }));

    const response = await POST(request({ id: "scenario-1", name: "8월안", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW] }));

    expect(response.status).toBe(200);
    expect(scenarioWrites()[0][1].promotion).toEqual(promotion);
  });

  it("편집 저장이 본문으로 반영 결과를 실어도 받지 않는다 — 만들기는 표시 없이 시작한다", async () => {
    const response = await POST(request({
      name: "새안", year: 2026, month: 8, snapshot: [SNAPSHOT_ROW],
      promotion: { status: "promoted", at: "2026-08-19T00:00:00.000Z", by: "x", byName: "x", added: 0, deleted: 0 },
    }));

    expect(response.status).toBe(200);
    expect(scenarioWrites()[0][1]).not.toHaveProperty("promotion");
  });
});
