// src/server/routes/clients.test.ts
// 대상자 저장 경계(`/api/clients`)의 위험 분기(A3-008):
//  - 사회복지사는 **담당 대상자의 서비스 설정 필드만** 고친다 — 그 밖의 필드(이름·담당·활성·팀·옛 시니어 한도)와 모르는 필드는 값이든
//    지우기(`deleteFields`)든 400, 담당 밖은 403, 만들기·삭제는 403. 한 항목이라도 막히면 같은 요청의 다른 항목도 쓰지 않는다.
//    지운(비활성) 담당 대상자는 없는 대상자와 같은 404 client-not-found다(사용자 결정 2026-11-25 — 관리자는 고친다). 범위(담당) 밖은
//    지웠든 없든 403 unassigned-client — 범위를 먼저 본다(설계 D3-05).
//  - 빈 칸 = 삭제: `deleteFields`는 문서의 키를 `FieldValue.delete()`로 지운다(남기면 옛 한도가 계속 적용된다).
//  - 담당자 배열에 새로 넣는 계정은 있고·활성·사회복지사 또는 지원인력이어야 한다(400 invalid-assigned-staff — 설계 D3-03). 이미 든
//    id는 대조하지 않는다(빼거나 다른 칸을 고치는 저장이 막히지 않게).
//  - 검색용 요약(`directories/clients`)은 원본과 같은 트랜잭션에서 merge로 고친다 — 비운 팀은 명시적 삭제, 비활성·삭제는 항목 삭제,
//    요약에는 이름·팀만(금액·바우처·한도는 담지 않는다). 실제 merge 결과는 통합 테스트(`tests/integration/clients.route.test.ts`)가 본다.
// 인증 경계(편집자·겸직)는 `mutationRoutes.access.test.ts`가 그대로 돌린다 — 여기서는 편집자 역할만 바꿔 건넨다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { FieldValue } from "@/server/firebase/firestore";

type Ref = { id: string; path: string };
type Where = [field: string, op: string, value: unknown];
type Query = { collection: string; wheres: Where[] };
type Write = { kind: "set" | "update" | "delete"; path: string; data?: Record<string, unknown>; options?: unknown };

const mocks = vi.hoisted(() => ({
  editor: { uid: "admin-1", name: "관리자", role: "admin" } as { uid: string; name: string; role: "admin" | "staff" },
  docs: new Map<string, Record<string, unknown>>(),
  committed: [] as Array<{ kind: "set" | "update" | "delete"; path: string; data?: Record<string, unknown>; options?: unknown }>,
  transactions: 0,
}));

vi.mock("@/server/firebase/admin", () => {
  let autoId = 0;
  const makeQuery = (collection: string, wheres: Where[]): Query & Record<string, unknown> => ({
    collection,
    wheres,
    where: (...w: Where) => makeQuery(collection, [...wheres, w]),
    limit: () => makeQuery(collection, wheres),
  });
  return {
    requireScheduleEditor: async () => mocks.editor,
    getAdminDb: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => {
          const docId = id ?? `new-${++autoId}`;
          return { id: docId, path: `${name}/${docId}` };
        },
        where: (...w: Where) => makeQuery(name, [w]),
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        mocks.transactions += 1;
        const staged: Write[] = [];
        const transaction = {
          getAll: async (...refs: Ref[]) => refs.map((ref) => {
            const data = mocks.docs.get(ref.path);
            return { id: ref.id, exists: data !== undefined, data: () => data };
          }),
          get: async (query: Query) => {
            const docs = [...mocks.docs.entries()]
              .filter(([path]) => path.startsWith(`${query.collection}/`))
              .filter(([, data]) => query.wheres.every(([field, op, value]) => op === "==" && data[field] === value));
            return { empty: docs.length === 0 };
          },
          set: (ref: Ref, data: Record<string, unknown>, options?: unknown) => { staged.push({ kind: "set", path: ref.path, data, options }); },
          update: (ref: Ref, data: Record<string, unknown>) => { staged.push({ kind: "update", path: ref.path, data }); },
          delete: (ref: Ref) => { staged.push({ kind: "delete", path: ref.path }); },
        };
        const result = await fn(transaction);
        // 함수가 던지면 여기까지 오지 않는다 — 스테이징한 쓰기는 버려진다(Firestore 트랜잭션과 같은 원자성).
        mocks.committed.push(...staged);
        return result;
      },
    }),
  };
});

import { DELETE, POST } from "./clients";

const ADMIN = { uid: "admin-1", name: "관리자", role: "admin" } as const;
const STAFF = { uid: "staff-1", name: "사회복지사", role: "staff" } as const;
const NOW_PATTERN = /^\d{4}-\d{2}-\d{2}T/;

async function call(method: "POST" | "DELETE", body: unknown) {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/clients", {
    method,
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}
const save = (items: unknown[]) => call("POST", { items });

const writesTo = (path: string) => mocks.committed.filter((write) => write.path === path);
const writesUnder = (prefix: string) => mocks.committed.filter((write) => write.path.startsWith(prefix));
const directoryWrite = () => {
  const writes = writesTo("directories/clients");
  expect(writes).toHaveLength(1);
  return writes[0] as Required<Write>;
};
const directoryEntry = (id: string) => (directoryWrite().data.entries as Record<string, unknown>)[id];

async function expectRejected(run: () => Promise<{ status: number; body: unknown }>, status: number, error: string) {
  expect(await run()).toEqual({ status, body: { error } });
  expect(mocks.committed).toEqual([]);
}

beforeEach(() => {
  mocks.editor = ADMIN;
  mocks.docs.clear();
  mocks.committed.length = 0;
  mocks.transactions = 0;
  // c1: staff-1 담당·1팀, 이월 기준 연도 있음 · c2: 담당 밖 · c3: staff-1과 같은 1팀이지만 담당 밖 · c9: 비활성(지운 대상자, staff-1 담당) ·
  // c8: 비활성(담당 밖). staff-1의 사용자 문서도 1팀이다 — 쓰기 판정이 팀을 보게 바뀌면 c3이 통과해 드러난다(설계 D3-05).
  mocks.docs.set("clients/c1", {
    name: "김민수", team: "1팀", isActive: true, assigneeIds: ["staff-1", "w1"], createdAt: "2026-01-01T00:00:00.000Z",
    serviceLimits: { 활동지원: 40 }, longTermCareGrade: "3등급", longTermCareDaycareBonus: true, activitySupportCarryoverStartYear: 2026,
  });
  mocks.docs.set("clients/c2", { name: "이영희", team: "2팀", isActive: true, assigneeIds: ["staff-2"], createdAt: "2026-01-01T00:00:00.000Z" });
  mocks.docs.set("clients/c3", { name: "정같팀", team: "1팀", isActive: true, assigneeIds: ["staff-2"], createdAt: "2026-01-01T00:00:00.000Z" });
  mocks.docs.set("users/staff-1", { name: "사회복지사", role: "staff", roles: ["staff"], team: "1팀", isActive: true });
  mocks.docs.set("users/w1", { name: "인력", role: "worker", roles: ["worker"], isActive: true });
  mocks.docs.set("users/coach-1", { name: "코치", role: "coach", roles: ["coach"], isActive: true });
  mocks.docs.set("users/off", { name: "그만둠", role: "worker", roles: ["worker"], isActive: false });
  mocks.docs.set("clients/c9", { name: "박지운", team: "1팀", isActive: false, assigneeIds: ["staff-1"], createdAt: "2026-01-01T00:00:00.000Z" });
  mocks.docs.set("clients/c8", { name: "최지운", team: "2팀", isActive: false, assigneeIds: ["staff-2"], createdAt: "2026-01-01T00:00:00.000Z" });
});

// 서비스 설정 필드 하나씩 — 사회복지사가 담당 대상자에게 고칠 수 있는 전부(`CLIENT_SERVICE_SETTING_FIELDS`).
const STAFF_FIELD_VALUES: Array<[field: string, value: unknown]> = [
  // c1은 재원 없이 활동지원 40(옛 문서 모양) — 합계 = 재원 합(설계 D1-03)이 맞도록 값을 고른다.
  ["serviceLimits", { 시니어: 8 }],
  ["activitySupportVoucher", { national: 30, metro: 10 }],
  ["activitySupportCarryoverStartMonth", 3],
  ["activitySupportCarryoverStartYear", 2027],
  ["activitySupportInitialCarryover", 5],
  ["activitySupportLunarHolidayExtraHours", 10],
  ["dayActivityExtendedHours", 20],
  ["longTermCareGrade", "2등급"],
  ["longTermCareDaycareBonus", true],
  ["careCoachAnnualLimit", 240],
  ["splitBonusAtMidnight", true],
  ["availableWindows", { 1: [{ startTime: "09:00", endTime: "18:00" }] }],
  ["defaultSessionHours", 2],
];

// 관리자만 고치는 필드 — 사회복지사가 보내면 값이 맞아도 거부한다.
const ADMIN_ONLY_FIELD_VALUES: Array<[field: string, value: unknown]> = [
  ["name", "새 이름"],
  ["assigneeIds", ["staff-1", "staff-9"]],
  ["isActive", false],
  ["team", "2팀"],
];

describe("사회복지사 — 담당 대상자의 서비스 설정 필드만", () => {
  beforeEach(() => { mocks.editor = STAFF; });

  it.each(STAFF_FIELD_VALUES)("서비스 설정 %s는 그 필드와 수정 시각만 고친다", async (field, value) => {
    expect(await save([{ id: "c1", data: { [field]: value } }])).toEqual({ status: 200, body: { success: true } });
    const updates = writesTo("clients/c1");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ kind: "update" });
    expect(Object.keys(updates[0].data!).sort()).toEqual([field, "updatedAt"].sort());
    expect(updates[0].data![field]).toEqual(value);
  });

  it.each(ADMIN_ONLY_FIELD_VALUES)("관리자 필드 %s는 값이 맞아도 400 invalid-client-field — 트랜잭션도 열지 않는다", async (field, value) => {
    await expectRejected(() => save([{ id: "c1", data: { [field]: value } }]), 400, "invalid-client-field");
    expect(mocks.transactions).toBe(0);
  });

  it("관리자 필드를 서비스 설정과 섞어 보내도 통째로 거부한다", async () => {
    await expectRejected(() => save([{ id: "c1", data: { defaultSessionHours: 2, assigneeIds: ["staff-1"] } }]), 400, "invalid-client-field");
  });

  it("관리자 필드를 지우기(deleteFields)로 보내도 거부한다 — 팀을 비우는 것도 관리자 몫", async () => {
    await expectRejected(() => save([{ id: "c1", data: {}, deleteFields: ["team"] }]), 400, "invalid-client-field");
  });

  it("서비스 설정을 비우면 문서의 키를 지운다(남기면 옛 값이 계속 적용된다)", async () => {
    expect((await save([{ id: "c1", data: {}, deleteFields: ["longTermCareGrade", "longTermCareDaycareBonus"] }])).status).toBe(200);
    const update = writesTo("clients/c1")[0].data!;
    expect(update.longTermCareGrade).toBe(FieldValue.delete());
    expect(update.longTermCareDaycareBonus).toBe(FieldValue.delete());
    // 감사 로그의 대상자는 지운 뒤 모습이다.
    expect(writesUnder("auditLogs/")).toHaveLength(1);
    expect(writesUnder("auditLogs/")[0].data).toMatchObject({ action: "client.update", actorUid: "staff-1", actorRole: "staff" });
  });

  it("담당이 아닌 대상자는 403 unassigned-client", async () => {
    await expectRejected(() => save([{ id: "c2", data: { defaultSessionHours: 2 } }]), 403, "unassigned-client");
  });

  it("같은 팀이지만 담당이 아닌 대상자도 403 — 읽기는 담당 ∪ 팀, 쓰기는 담당만(설계 D3-05)", async () => {
    await expectRejected(() => save([{ id: "c3", data: { defaultSessionHours: 2 } }]), 403, "unassigned-client");
  });

  it("담당 대상자와 담당 밖 대상자를 한 요청에 보내면 담당 대상자도 고치지 않는다", async () => {
    await expectRejected(() => save([
      { id: "c1", data: { defaultSessionHours: 2 } },
      { id: "c2", data: { defaultSessionHours: 2 } },
    ]), 403, "unassigned-client");
  });

  // 사용자 결정 2026-11-25 — 지운 담당 대상자는 사회복지사에게 없는 대상자다. 범위 밖(c8·없는 id)은 지웠는지·있는지 드러내지 않고
  // 403이다(설계 D3-05 — 범위를 대상자 상태보다 먼저 본다).
  it.each([
    ["지운 담당 대상자", "c9", 404, "client-not-found"],
    ["지운 대상자(담당 밖)", "c8", 403, "unassigned-client"],
    ["없는 대상자", "c-none", 403, "unassigned-client"],
  ] as const)("%s의 서비스 설정은 %s %s — 원본·감사 로그·요약 모두 그대로", async (_label, id, status, code) => {
    await expectRejected(() => save([{ id, data: { longTermCareDaycareBonus: true } }]), status, code);
    await expectRejected(() => save([{ id, data: {}, deleteFields: ["longTermCareGrade"] }]), status, code);
  });

  it("담당 대상자와 지운 대상자를 한 요청에 보내면 담당 대상자도 고치지 않는다", async () => {
    await expectRejected(() => save([
      { id: "c1", data: { defaultSessionHours: 2 } },
      { id: "c9", data: { defaultSessionHours: 2 } },
    ]), 404, "client-not-found");
  });

  it("관리자는 지운 대상자의 서비스 설정도 고친다(정리는 관리자 몫)", async () => {
    mocks.editor = ADMIN;
    expect((await save([{ id: "c9", data: { longTermCareDaycareBonus: true } }])).status).toBe(200);
    expect(writesTo("clients/c9")[0].data).toMatchObject({ longTermCareDaycareBonus: true });
  });

  it("새 대상자를 만들 수 없다 — 403 admin-required, 트랜잭션도 열지 않는다", async () => {
    await expectRejected(() => save([{ data: { defaultSessionHours: 2 } }]), 403, "admin-required");
    expect(mocks.transactions).toBe(0);
  });

  it("삭제(비활성화·완전 삭제)는 403 admin-required — 본문도 읽지 않는다", async () => {
    await expectRejected(() => call("DELETE", { ids: ["c1"] }), 403, "admin-required");
    await expectRejected(() => call("DELETE", { ids: ["c1"], mode: "hard" }), 403, "admin-required");
    expect(mocks.transactions).toBe(0);
  });
});

describe("입구 검사 — 역할과 무관", () => {
  it.each([
    ["모르는 필드", { id: "c1", data: { memo: "x" } }, "invalid-client-field"],
    ["작성 기록을 덮으려 한다", { id: "c1", data: { createdAt: "2020-01-01T00:00:00.000Z" } }, "invalid-client-field"],
    ["지울 수 없는 필드를 지운다(이름)", { id: "c1", data: {}, deleteFields: ["name"] }, "invalid-client-field"],
    ["지울 수 없는 필드를 지운다(서비스 한도 맵)", { id: "c1", data: {}, deleteFields: ["serviceLimits"] }, "invalid-client-field"],
    ["같은 필드를 쓰면서 지운다", { id: "c1", data: { longTermCareGrade: "1등급" }, deleteFields: ["longTermCareGrade"] }, "invalid-client-field"],
    ["모르는 서비스의 한도", { id: "c1", data: { serviceLimits: { 없는서비스: 3 } } }, "invalid-client-input"],
    ["음수 한도", { id: "c1", data: { careCoachAnnualLimit: -1 } }, "invalid-client-input"],
    ["모르는 바우처 출처", { id: "c1", data: { activitySupportVoucher: { 국비: 10 } } }, "invalid-client-input"],
    ["경로가 깨지는 id", { id: "a/b", data: {} }, "invalid-client-input"],
    ["기준 연도 없는 새 이월 초기값", { id: "c2", data: { activitySupportInitialCarryover: 5 } }, "invalid-client-input"],
  ])("%s → 400", async (_label, item, error) => {
    await expectRejected(() => save([item]), 400, error);
  });

  it.each([
    ["빈 목록", []],
    ["201건", Array.from({ length: 201 }, () => ({ id: "c1", data: { defaultSessionHours: 2 } }))],
    ["같은 대상자를 두 번", [{ id: "c1", data: { defaultSessionHours: 2 } }, { id: "c1", data: { careCoachAnnualLimit: 3 } }]],
  ])("일괄 %s → 400 invalid-client-batch", async (_label, items) => {
    await expectRejected(() => save(items), 400, "invalid-client-batch");
    expect(mocks.transactions).toBe(0);
  });

  it("없는 대상자를 고치면 404이고 같은 요청의 다른 대상자도 고치지 않는다", async () => {
    await expectRejected(() => save([
      { id: "c1", data: { defaultSessionHours: 2 } },
      { id: "gone", data: { defaultSessionHours: 2 } },
    ]), 404, "client-not-found");
  });
});

describe("관리자 — 만들기·고치기와 검색용 요약(같은 트랜잭션)", () => {
  it("만들기는 받은 필드만 싣고 기본값(빈 담당·활성)을 채운다. 요약에는 이름·팀만 — 금액·바우처·한도는 담지 않는다", async () => {
    const response = await save([{
      data: {
        name: " 최대상 ", team: "3팀", assigneeIds: ["staff-1", "staff-1"],
        longTermCareGrade: "2등급", longTermCareDaycareBonus: true, activitySupportVoucher: { national: 80 }, serviceLimits: { 활동지원: 80 },
      },
    }]);
    expect(response).toEqual({ status: 200, body: { success: true } });

    const created = writesUnder("clients/");
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ kind: "set" });
    expect(created[0].data).toEqual({
      name: "최대상", team: "3팀", assigneeIds: ["staff-1"], isActive: true, createdAt: expect.stringMatching(NOW_PATTERN),
      longTermCareGrade: "2등급", longTermCareDaycareBonus: true, activitySupportVoucher: { national: 80 }, serviceLimits: { 활동지원: 80 },
    });

    const id = created[0].path.split("/")[1];
    expect(directoryWrite().options).toEqual({ merge: true });
    // complete 표시는 전체 재작성만 찍는다 — 증분 갱신이 찍으면 한 명짜리 조각이 전체로 위장된다.
    expect(Object.keys(directoryWrite().data).sort()).toEqual(["entries", "updatedAt"]);
    expect(directoryEntry(id)).toEqual({ name: "최대상", team: "3팀" });
    expect(writesUnder("auditLogs/").map((write) => write.data!.action)).toEqual(["client.create"]);
  });

  it("이름 없이 만들면 400 invalid-client-input", async () => {
    await expectRejected(() => save([{ data: { team: "1팀" } }]), 400, "invalid-client-input");
  });

  it("팀을 비우면 원본 키를 지우고, 요약 항목의 팀도 명시적으로 지운다(merge는 깊게 병합해 옛 팀이 남는다)", async () => {
    expect((await save([{ id: "c1", data: {}, deleteFields: ["team"] }])).status).toBe(200);
    expect(writesTo("clients/c1")[0].data!.team).toBe(FieldValue.delete());
    expect(directoryEntry("c1")).toEqual({ name: "김민수", team: FieldValue.delete() });
  });

  it("관리자는 담당이 아닌 대상자의 담당·이름도 고친다 — 이름이 바뀌면 이름 캐시 게이트를 올린다", async () => {
    expect((await save([{ id: "c2", data: { name: "이영희B", assigneeIds: ["staff-1"] } }])).status).toBe(200);
    expect(writesTo("clients/c2")[0].data).toMatchObject({ name: "이영희B", assigneeIds: ["staff-1"] });
    expect(directoryEntry("c2")).toEqual({ name: "이영희B", team: "2팀" });
    expect(writesTo("reportSources/clientNames-all")).toHaveLength(1);
  });

  it.each([
    ["주거코치만인 계정", "coach-1"],
    ["사용 중지된 지원인력", "off"],
    ["없는 계정", "ghost"],
  ])("담당자로 %s을 새로 넣으면 400 invalid-assigned-staff — 만들기·고치기 모두(설계 D3-03)", async (_label, uid) => {
    await expectRejected(() => save([{ id: "c1", data: { assigneeIds: ["staff-1", "w1", uid] } }]), 400, "invalid-assigned-staff");
    await expectRejected(() => save([{ data: { name: "새 대상자", assigneeIds: [uid] } }]), 400, "invalid-assigned-staff");
  });

  it("이미 든 담당자는 대조하지 않는다 — 계정이 없어도(staff-2) 남기거나 빼고, 새로 넣는 사람만 본다", async () => {
    expect((await save([{ id: "c2", data: { assigneeIds: ["staff-2", "w1"] } }])).status).toBe(200);
    expect(writesTo("clients/c2")[0].data).toMatchObject({ assigneeIds: ["staff-2", "w1"] });
    mocks.committed.length = 0;
    mocks.docs.set("clients/c2", { ...mocks.docs.get("clients/c2"), assigneeIds: ["staff-2", "off"] });
    expect((await save([{ id: "c2", data: { assigneeIds: ["off"] } }])).status).toBe(200);
  });

  it("이름이 그대로면 이름 캐시 게이트를 올리지 않는다", async () => {
    expect((await save([{ id: "c1", data: { name: "김민수", defaultSessionHours: 3 } }])).status).toBe(200);
    expect(writesUnder("reportSources/")).toEqual([]);
  });

  it("비활성으로 고치면 요약에서 빠지고, 다시 활성으로 고치면 돌아온다", async () => {
    expect((await save([{ id: "c1", data: { isActive: false } }])).status).toBe(200);
    expect(directoryEntry("c1")).toBe(FieldValue.delete());

    mocks.committed.length = 0;
    expect((await save([{ id: "c9", data: { isActive: true } }])).status).toBe(200);
    expect(writesTo("clients/c9")[0].data).toMatchObject({ isActive: true });
    expect(directoryEntry("c9")).toEqual({ name: "박지운", team: "1팀" });
    // 지운 대상자를 다시 켜는 저장은 '수정'이 아니라 복구로 남는다(설계 D4-04)
    expect(writesUnder("auditLogs/")[0].data).toMatchObject({ action: "client.restore", summary: { isActive: true } });
  });

  it("활성 대상자를 활성으로 다시 보내는 저장은 복구가 아니라 수정이다", async () => {
    expect((await save([{ id: "c1", data: { isActive: true, name: "김민수" } }])).status).toBe(200);
    expect(writesUnder("auditLogs/")[0].data).toMatchObject({ action: "client.update" });
  });

  it("감사 로그 요약에는 금액·바우처·등급이 없다", async () => {
    expect((await save([{ id: "c1", data: { longTermCareGrade: "2등급", activitySupportVoucher: { national: 40 } } }])).status).toBe(200);
    const audit = writesUnder("auditLogs/")[0].data!;
    expect(Object.keys(audit.summary as object).sort()).toEqual(["assigneeCount", "isActive", "name", "serviceLimitKeys"]);
  });
});

// 쓸 때 검사(설계 D1-03 · D5-04) — 정본 하나: 시니어 회차 한도는 `serviceLimits.시니어`, 활동지원 합계 = 재원 합, 팀은 `settings/teamConfig.teams`,
// 장기요양 등급은 목록 안. 옛 값을 그대로 두는 저장은 막지 않는다(다른 칸을 고치는 저장이 막히지 않게 — 옛 값은 `check:legacy`가 센다).
describe("쓸 때 검사 — 정본 하나·목록 대조", () => {
  it("옛 시니어SessionLimit은 관리자도 400 invalid-client-field — 정본은 serviceLimits.시니어", async () => {
    await expectRejected(() => save([{ id: "c1", data: { 시니어SessionLimit: 12 } }]), 400, "invalid-client-field");
    await expectRejected(() => save([{ data: { name: "새 대상자", 시니어SessionLimit: 12 } }]), 400, "invalid-client-field");
  });

  it("옛 대상자별 요양급여 월 한도(longTermCareMonthlyAmount)는 400 invalid-client-field — 한도는 단가표의 등급별 월 한도액", async () => {
    await expectRejected(() => save([{ id: "c1", data: { longTermCareMonthlyAmount: 1_500_000 } }]), 400, "invalid-client-field");
    await expectRejected(() => save([{ id: "c1", data: {}, deleteFields: ["longTermCareMonthlyAmount"] }]), 400, "invalid-client-field");
    await expectRejected(() => save([{ id: "c1", data: { longTermCareDaycareBonus: false } }]), 400, "invalid-client-input");
  });

  it("목록 밖 장기요양 등급은 400 invalid-ltc-grade — 지금 저장된 옛 값을 그대로 보내는 것은 받는다", async () => {
    await expectRejected(() => save([{ id: "c1", data: { longTermCareGrade: "3 등급" } }]), 400, "invalid-ltc-grade");
    await expectRejected(() => save([{ data: { name: "새 대상자", longTermCareGrade: "공통" } }]), 400, "invalid-ltc-grade");
    mocks.docs.set("clients/c1", { ...mocks.docs.get("clients/c1"), longTermCareGrade: "3 등급" });
    expect((await save([{ id: "c1", data: { longTermCareGrade: "3 등급", defaultSessionHours: 2 } }])).status).toBe(200);
  });

  it.each([
    ["합계만 바꾼다(재원은 그대로 없음)", { serviceLimits: { 활동지원: 60 } }, []],
    ["재원만 바꾼다(합계는 그대로 40)", { activitySupportVoucher: { national: 30 } }, []],
    ["재원을 쓰면서 합계를 지운다", { activitySupportVoucher: { national: 40 }, serviceLimits: {} }, []],
  ])("활동지원 합계 ≠ 재원 합 — %s → 400 client-activity-total-mismatch", async (_label, data, deleteFields) => {
    await expectRejected(() => save([{ id: "c1", data, deleteFields }]), 400, "client-activity-total-mismatch");
  });

  it("활동지원 합계 = 재원 합이면 받는다 — 두 칸을 함께 비우는 것도(키 없음 = 0)", async () => {
    expect((await save([{ id: "c1", data: { serviceLimits: { 활동지원: 50.5 }, activitySupportVoucher: { national: 40, metro: 10.5 } } }])).status).toBe(200);
    expect((await save([{ id: "c1", data: { serviceLimits: {} }, deleteFields: ["activitySupportVoucher"] }])).status).toBe(200);
  });

  it("활동지원 두 칸을 건드리지 않는 저장은 옛 문서(재원 없이 합계만)를 막지 않는다", async () => {
    expect((await save([{ id: "c1", data: { defaultSessionHours: 2 } }])).status).toBe(200);
  });

  it("팀은 팀 목록(없으면 기본 1~3팀)에 있어야 한다 — 400 invalid-team", async () => {
    await expectRejected(() => save([{ id: "c1", data: { team: "9팀" } }]), 400, "invalid-team");
    expect((await save([{ id: "c1", data: { team: "3팀" } }])).status).toBe(200);
  });

  it("팀 목록이 있으면 그 목록과 대조하고, 목록에서 빠진 지금 팀은 그대로 둘 수 있다", async () => {
    mocks.docs.set("settings/teamConfig", { teams: ["가팀", "나팀"] });
    await expectRejected(() => save([{ id: "c2", data: { team: "3팀" } }]), 400, "invalid-team");
    expect((await save([{ id: "c1", data: { team: "1팀", name: "김민수" } }])).status).toBe(200);
    expect((await save([{ data: { name: "새 대상자", team: "나팀" } }])).status).toBe(200);
  });
});

describe("삭제 — 기본은 비활성화(이력 보존), 완전 삭제는 이력이 없을 때만", () => {
  it("비활성화는 문서를 남기고 isActive만 끈다. 요약 항목은 지운다", async () => {
    expect(await call("DELETE", { ids: ["c1"] })).toEqual({ status: 200, body: { success: true } });
    expect(writesTo("clients/c1")).toEqual([
      { kind: "update", path: "clients/c1", data: { isActive: false, updatedAt: expect.stringMatching(NOW_PATTERN) } },
    ]);
    expect(directoryEntry("c1")).toBe(FieldValue.delete());
    expect(writesUnder("auditLogs/")[0].data).toMatchObject({ action: "client.delete", summary: { isActive: false } });
  });

  it.each(["schedules", "todos", "patterns"])("완전 삭제는 %s 이력이 있으면 409 client-has-records", async (collection) => {
    mocks.docs.set(`${collection}/x1`, { clientId: "c1" });
    await expectRejected(() => call("DELETE", { ids: ["c1"], mode: "hard" }), 409, "client-has-records");
  });

  it("완전 삭제는 이력이 없으면 문서와 요약 항목을 지운다 — 다른 대상자의 이력은 상관없다", async () => {
    mocks.docs.set("schedules/x1", { clientId: "c2" });
    expect((await call("DELETE", { ids: ["c1"], mode: "hard" })).status).toBe(200);
    expect(writesTo("clients/c1")).toEqual([{ kind: "delete", path: "clients/c1" }]);
    expect(directoryEntry("c1")).toBe(FieldValue.delete());
    // 지움(`client.delete`)과 다른 기록이다(설계 D4-04)
    expect(writesUnder("auditLogs/")[0].data).toMatchObject({ action: "client.hardDelete", summary: { name: "김민수" } });
  });

  it("지울 대상자 중 하나라도 없으면 404이고 아무것도 바꾸지 않는다", async () => {
    await expectRejected(() => call("DELETE", { ids: ["c1", "gone"] }), 404, "client-not-found");
  });

  it.each([
    ["같은 id 두 번", ["c1", "c1"]],
    ["빈 목록", []],
    ["경로가 깨지는 id", ["a/b"]],
  ])("ids가 %s → 400 invalid-client-batch", async (_label, ids) => {
    await expectRejected(() => call("DELETE", { ids }), 400, "invalid-client-batch");
    expect(mocks.transactions).toBe(0);
  });
});
