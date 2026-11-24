// src/server/routes/house-coach-shifts.atomic.test.ts
// 연차 자동배치는 "원래 근무 삭제 + 연차 표시·대체 저장"을 POST 한 번(`deleteIds`)으로 보낸다(A2-003).
// 예전에는 DELETE를 먼저 끝내고 POST를 보내, 대체가 주 52시간으로 거부되면 삭제만 남았다.
// 이 mock은 트랜잭션 함수가 끝까지 돌았을 때만 쓰기를 "커밋"한다 — Firestore와 같은 원자성.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type Ref = { id: string; path: string };
type Where = [field: string, op: string, value: unknown];
type Query = { collection: string; wheres: Where[] };
type Write = { kind: "set" | "delete"; path: string; data?: Record<string, unknown> };

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  committed: [] as Array<{ kind: "set" | "delete"; path: string; data?: Record<string, unknown> }>,
}));

function matches(data: Record<string, unknown>, [field, op, value]: Where): boolean {
  const actual = data[field];
  if (op === "in") return (value as unknown[]).includes(actual);
  if (op === ">=") return String(actual) >= String(value);
  if (op === "<=") return String(actual) <= String(value);
  if (op === "==") return actual === value;
  return false;
}

vi.mock("@/server/firebase/admin", () => {
  let autoId = 0;
  const makeQuery = (collection: string, wheres: Where[]): Query & { where: (...w: Where) => unknown } => ({
    collection,
    wheres,
    where: (...w: Where) => makeQuery(collection, [...wheres, w]),
  });
  return {
    requireAdmin: async () => ({ uid: "admin-1", name: "관리자", role: "admin", roles: ["admin"] }),
    getAdminDb: () => ({
      collection: (name: string) => ({
        doc: (id?: string) => {
          const docId = id ?? `auto-${++autoId}`;
          return { id: docId, path: `${name}/${docId}` };
        },
        where: (...w: Where) => makeQuery(name, [w]),
      }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const staged: Write[] = [];
        const transaction = {
          getAll: async (...refs: Ref[]) => refs.map((ref) => {
            const data = mocks.docs.get(ref.path);
            return { id: ref.id, exists: data !== undefined, data: () => data };
          }),
          get: async (query: Query) => ({
            docs: [...mocks.docs.entries()]
              .filter(([path]) => path.startsWith(`${query.collection}/`))
              .filter(([, data]) => query.wheres.every((w) => matches(data, w)))
              .map(([path, data]) => ({ id: path.split("/")[1], data: () => data })),
          }),
          set: (ref: Ref, data: Record<string, unknown>) => { staged.push({ kind: "set", path: ref.path, data }); },
          delete: (ref: Ref) => { staged.push({ kind: "delete", path: ref.path }); },
        };
        const result = await fn(transaction);
        // 함수가 던지면 여기까지 오지 않는다 — 스테이징한 쓰기는 버려진다(원자성).
        mocks.committed.push(...staged);
        return result;
      },
    }),
  };
});
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));
vi.mock("@/server/cache/reportCache", () => ({
  monthKeysFromCurrentAndPrevious: () => [],
  monthKeysFromDates: () => [],
  queueReportSourceBumps: () => {},
}));

import { POST } from "./house-coach-shifts";

function request(body: Record<string, unknown>): NextRequest {
  return new NextRequest("https://example.test/api/house-coach-shifts", {
    method: "POST",
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const stamp = { note: "", createdBy: "admin-1", updatedBy: "admin-1", createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" };
// D12: 08:00~21:00, 휴게 60분 → 실근로 12시간
const d12 = (coachId: string, date: string) => ({
  coachId, coachName: coachId, date, startTime: "08:00", endTime: "21:00", isOvernightEnd: false,
  shiftCode: "D12", breakMinutes: 60, nightBreakMinutes: 0, ...stamp,
});

// 2026-10-02(금)에 코치 A가 연차 — A의 원래 근무(5시간)를 코치 B에게 넘긴다.
const leaveMarker = { coachId: "coach-a", date: "2026-10-02", dayType: "annualLeave", startTime: "00:00", endTime: "00:00", isOvernightEnd: false, note: "" };
const backfill = { coachId: "coach-b", date: "2026-10-02", startTime: "09:00", endTime: "14:00", isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0, note: "" };

const committedPaths = (kind: "set" | "delete") =>
  mocks.committed.filter((write) => write.kind === kind).map((write) => write.path);

describe("house-coach-shifts POST deleteIds — 삭제와 저장을 한 트랜잭션으로 (A2-003)", () => {
  beforeEach(() => {
    mocks.docs.clear();
    mocks.committed.length = 0;
    mocks.docs.set("users/coach-a", { name: "코치A", role: "coach", roles: ["coach"], isActive: true });
    mocks.docs.set("users/coach-b", { name: "코치B", role: "coach", roles: ["coach"], isActive: true });
    mocks.docs.set("houseCoachShifts/a-oct2", {
      coachId: "coach-a", coachName: "코치A", date: "2026-10-02", startTime: "09:00", endTime: "14:00",
      isOvernightEnd: false, breakMinutes: 0, nightBreakMinutes: 0, ...stamp,
    });
  });

  it("원래 근무를 지우면서 같은 날 연차 표시와 대체 근무를 함께 저장한다", async () => {
    const response = await POST(request({ items: [leaveMarker, backfill], deleteIds: ["a-oct2"] }));

    expect(response.status).toBe(200);
    expect(committedPaths("delete")).toContain("houseCoachShifts/a-oct2");
    const savedShifts = mocks.committed.filter((write) => write.kind === "set" && write.path.startsWith("houseCoachShifts/"));
    expect(savedShifts.map((write) => [write.data?.coachId, write.data?.dayType ?? "work"])).toEqual([
      ["coach-a", "annualLeave"],
      ["coach-b", "work"],
    ]);
    // 삭제도 변경 이력에 남는다(DELETE 경로와 같은 감사 로그).
    const auditActions = mocks.committed
      .filter((write) => write.path.startsWith("auditLogs/"))
      .map((write) => write.data?.action);
    expect(auditActions).toContain("houseCoachShift.delete");
  });

  it("대체 근무가 달 경계 주의 52시간으로 거부되면 원래 근무도 지워지지 않는다", async () => {
    // B는 9/28~9/30(전월)과 10/1에 12시간씩 = 48시간. 10/2 대체 5시간을 더하면 53시간 > 52시간.
    for (const date of ["2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01"]) {
      mocks.docs.set(`houseCoachShifts/b-${date}`, d12("coach-b", date));
    }

    const response = await POST(request({ items: [leaveMarker, backfill], deleteIds: ["a-oct2"] }));

    // 업무 규칙 거부라 409다 — 예전에는 500(서버 오류)으로 나갔다(A2-042).
    expect(response.status).toBe(409);
    expect((await response.json()).error).toBe("coach-weekly-hour-limit-exceeded");
    expect(mocks.committed).toEqual([]);
  });

  it("이미 지워진 근무를 지우라고 하면 저장도 하지 않는다 (낡은 계획)", async () => {
    const response = await POST(request({ items: [leaveMarker, backfill], deleteIds: ["gone"] }));

    expect(response.status).toBe(404);
    expect(mocks.committed).toEqual([]);
  });

  it.each([
    ["배열이 아님", { deleteIds: "a-oct2" }],
    ["중복 id", { deleteIds: ["a-oct2", "a-oct2"] }],
    ["문자열 아님", { deleteIds: [1] }],
    ["문서 경로가 깨지는 id", { deleteIds: ["a/b"] }],
    ["고치는 문서를 지움", { items: [{ ...backfill, id: "a-oct2" }], deleteIds: ["a-oct2"] }],
    ["상한 초과", { deleteIds: Array.from({ length: 200 }, (_, index) => `x${index}`) }],
  ])("deleteIds 형식이 틀리면 배치 전체를 400으로 거부한다: %s", async (_label, patch) => {
    const response = await POST(request({ items: [leaveMarker, backfill], ...patch }));

    expect(response.status).toBe(400);
    expect(mocks.committed).toEqual([]);
  });
});
