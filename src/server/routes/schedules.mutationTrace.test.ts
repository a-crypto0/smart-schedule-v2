// src/server/routes/schedules.mutationTrace.test.ts
// 근무 라우트(POST·DELETE /api/schedules)의 **읽기 순서·조회 범위·커밋 전 쓰기 수**와 삭제 결과의 특성 테스트.
//
// 3-3(B1 3-B)에서 라우트를 단계 함수(`server/schedules/*`)로 나누기 **전에** 쟀다 — 나눈 뒤에도 표와 지문이 그대로여야 한다.
// 저장 결과(상태·오류 코드·커밋된 쓰기)의 지문은 `schedules.saveRules.test.ts`가 갖고 있고, 여기서는 같은 요청으로
// 그 지문이 같음을 확인한 뒤 읽기 쪽을 잰다. 삭제는 결과·읽기 모두 여기서 잰다.
// 지킬 것(CLAUDE.md 근무 저장 트랜잭션): 모든 읽기가 쓰기보다 앞선다, 검증 조회는 관여하는 축만 읽는다,
// POST·DELETE의 커밋 전 쓰기 수 식은 따로다(A3-022). 규칙을 의도해서 바꾸면 읽을 수 있는 표에 먼저 줄을 더한다.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));
// 커밋 전 쓰기 수 검사는 그대로 하되 넘어간 값을 기록한다.
vi.mock("@/server/schedules/scheduleRequestGuards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/schedules/scheduleRequestGuards")>();
  const { routeFake } = await import("@/server/schedules/scheduleRouteFakeDb");
  return {
    ...actual,
    assertScheduleTransactionWrites: (count: number) => {
      routeFake.writeCounts.push(count);
      actual.assertScheduleTransactionWrites(count);
    },
  };
});

import { DELETE, POST } from "./schedules";
import {
  DAYS,
  SLOTS,
  digestOutcome,
  digestReads,
  fingerprint,
  pick,
  randomSaveRequest,
  randomShift,
  routeFake,
  seedSchedule,
  seedWorld,
  seeded,
  type Shift,
  type ShiftShape,
} from "@/server/schedules/scheduleRouteFakeDb";

async function send(method: "POST" | "DELETE", body: unknown, editor: "admin" | "staff" = "admin") {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method,
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as { success?: boolean; error?: string; affectedMonths?: string[] } };
}

/** 읽기를 짧은 이름으로 — getAll은 컬렉션, 조회는 `컬렉션(필드 연산자…)`. */
function readLabels(): string[] {
  return routeFake.reads.map((read) => ("getAll" in read
    ? `getAll ${[...new Set(read.getAll.map((path) => path.split("/")[0]))].join("+")}`
    : `get ${read.get}(${read.where.map(([field, op]) => `${field} ${op}`).join(", ")})`));
}

/** 저장된 가산을 지운다 — 같은 근무자·날짜의 다른 근무가 일 4h 캡을 다 쓴 형제. */
function withoutBonus(id: string) {
  const { bonusHours: _capped, ...rest } = routeFake.docs.get(`schedules/${id}`)!;
  routeFake.docs.set(`schedules/${id}`, rest);
}

/**
 * 공휴일 연 색인을 조각(complete 없음)으로 — 라우트가 날짜별 원본(`holidays/{date}`)으로 폴백해 **읽는 날짜 목록**이
 * 읽기 기록에 드러난다(색인을 읽을 때는 연 문서 1~2건이라 날짜 범위가 보이지 않는다). 공휴일 자체는 같다.
 */
function withoutHolidayIndex() {
  routeFake.docs.set("holidayIndex/2026", { year: "2026", dates: {} });
  routeFake.docs.set("holidayIndex/2027", { year: "2027", dates: { "2027-01-01": "신정" } });
  routeFake.docs.set("holidays/2027-01-01", { date: "2027-01-01", name: "신정" });
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => seedWorld());

const base: Shift = { clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" };

// ── 읽을 수 있는 표 ─────────────────────────────────────────────────────────

describe("POST /api/schedules — 읽기 순서", () => {
  it("수정 대상 → 대상자 → 인력 → 락 → 근무자 축 → 대상자 축 → 겸직 주거코치 → 공휴일 → 돌봄코치 연간", async () => {
    seedSchedule("e1", { ...base, service: "돌봄코치", clientId: "c2" });

    const { status } = await send("POST", { items: [{ ...base, id: "e1", service: "돌봄코치", clientId: "c2", note: "" }] });

    expect(status).toBe(200);
    expect(readLabels()).toEqual([
      "getAll schedules",
      "getAll clients",
      "getAll users",
      "getAll scheduleMutationLocks",
      "get schedules(workerId in, date >=, date <=)",
      "get schedules(clientId in, date >=, date <=)",
      "get houseCoachShifts(coachId in, date >=, date <=)",
      "getAll holidayIndex",
      "get schedules(clientId ==, service ==, date >=, date <=)",
    ]);
    // 쓰기 = 저장·감사 2 + 락 2(날짜·돌봄코치 연간) + 캐시 무효화 4(조직 월·근무자 월·대상자 월·신호).
    expect(routeFake.writeCounts).toEqual([8]);
  });

  it("새 근무만이면 수정 대상을 읽지 않고, 공백은 근무자 축에서 빠진다", async () => {
    const { status } = await send("POST", { items: [{ ...base, workerId: "vacant", note: "" }] });

    expect(status).toBe(200);
    expect(readLabels()).toEqual([
      "getAll clients",
      "getAll users",
      "getAll scheduleMutationLocks",
      "get schedules(clientId in, date >=, date <=)",
      "getAll holidayIndex",
    ]);
  });
});

describe("DELETE /api/schedules — 결과와 읽기 순서", () => {
  it("활동지원 삭제는 같은 근무자·날짜의 자부담 가산을 되살린다 — 삭제 대상 → 대상자 → 락 → 형제(근무자 축) → 공휴일", async () => {
    // 신정 — 활동지원이 가산 일 4h 캡을 다 써서 자부담 가산이 0으로 저장돼 있다.
    seedSchedule("e1", { ...base, date: "2027-01-01", startTime: "09:00", endTime: "17:00" });
    seedSchedule("e2", { ...base, clientId: "c2", service: "자부담", date: "2027-01-01", startTime: "18:00", endTime: "21:00" });
    withoutBonus("e2");

    const { status, body } = await send("DELETE", { ids: ["e1"] });

    expect({ status, body }).toEqual({ status: 200, body: { success: true, affectedMonths: ["2027-01"] } });
    expect(readLabels()).toEqual([
      "getAll schedules",
      "getAll clients",
      "getAll scheduleMutationLocks",
      "get schedules(workerId in, date >=, date <=)",
      "getAll holidayIndex",
    ]);
    const scheduleWrites = routeFake.committed.filter((write) => write.path.startsWith("schedules/"));
    expect(scheduleWrites.map(({ kind, path }) => `${kind} ${path}`)).toEqual(["delete schedules/e1", "update schedules/e2"]);
    expect(scheduleWrites[1].data?.bonusHours).toBeGreaterThan(0);
  });

  it("가산 서비스가 아니면 형제를 읽지 않는다", async () => {
    seedSchedule("e1", { ...base, service: "데이케어" });

    const { status } = await send("DELETE", { ids: ["e1"] });

    expect(status).toBe(200);
    expect(readLabels()).toEqual(["getAll schedules", "getAll clients", "getAll scheduleMutationLocks"]);
    // 쓰기 = 삭제·감사 2 + 락 1 + 캐시 무효화 4.
    expect(routeFake.writeCounts).toEqual([7]);
  });

  it.each([
    ["없는 근무", ["e1", "gone"], "admin", 400, "schedule-not-found"],
    ["같은 id 두 번", ["e1", "e1"], "admin", 400, "invalid-schedule-ids"],
    ["staff — 담당 아닌 대상자", ["e3"], "staff", 403, "unassigned-client"],
    ["staff — 담당 대상자와 섞여도 전체 거부", ["e1", "e3"], "staff", 403, "unassigned-client"],
  ] as const)("%s → %i %s, 아무것도 쓰지 않는다", async (_name, ids, editor, status, error) => {
    seedSchedule("e1", base);
    seedSchedule("e3", { ...base, clientId: "c3", date: "2026-12-31" });

    const result = await send("DELETE", { ids }, editor);

    expect(result).toEqual({ status, body: { error } });
    expect(routeFake.committed).toEqual([]);
  });

  it("staff — 담당 대상자는 지운다", async () => {
    seedSchedule("e1", base);

    expect((await send("DELETE", { ids: ["e1"] }, "staff")).status).toBe(200);
    expect(routeFake.committed.some((write) => write.kind === "delete" && write.path === "schedules/e1")).toBe(true);
  });
});

// ── 시드 고정 무작위 요청의 지문 ─────────────────────────────────────────────

describe("POST /api/schedules — 시드 고정 무작위 요청의 읽기 지문", () => {
  it("saveRules와 같은 400개 요청 — 결과 지문이 같고, 읽기 순서·조회 조건·커밋 전 쓰기 수가 그대로", async () => {
    const random = seeded(20261118);
    const outcomes: string[] = [];
    const reads: string[] = [];
    for (let round = 0; round < 400; round += 1) {
      const { items, editor } = randomSaveRequest(random);
      const { status, body } = await send("POST", { items }, editor);
      outcomes.push(digestOutcome(status, body));
      reads.push(digestReads());
    }

    // 같은 요청인지 — `schedules.saveRules.test.ts`의 결과 지문과 같아야 한다.
    expect(fingerprint(outcomes.join("\n"))).toBe("267611:985aaadf");
    expect(fingerprint(reads.join("\n"))).toMatchInlineSnapshot(`"302707:eaa6372a"`);
  });

  it("같은 요청을 공휴일 색인 없이 — 결과는 같고, 날짜별로 읽는 공휴일 범위(D−2 … D+3)가 그대로", async () => {
    const random = seeded(20261118);
    const outcomes: string[] = [];
    const reads: string[] = [];
    for (let round = 0; round < 400; round += 1) {
      const { items, editor } = randomSaveRequest(random);
      withoutHolidayIndex();
      const { status, body } = await send("POST", { items }, editor);
      outcomes.push(digestOutcome(status, body));
      reads.push(digestReads());
    }

    expect(fingerprint(outcomes.join("\n"))).toBe("267611:985aaadf");
    expect(fingerprint(reads.join("\n"))).toMatchInlineSnapshot(`"374413:5de4a912"`);
  });
});

/** 삭제 세계 — 가산 재배분(활동지원·자부담, 자정 분할 c1, 연말·신정)과 staff 담당 밖(c3)이 고루 나오게. */
const DELETE_SHAPE: ShiftShape = {
  clients: ["c1", "c1", "c2", "c2", "c3"],
  workers: ["w1", "w1", "w1", "w2", "w6", "vacant"],
  services: ["활동지원", "활동지원", "활동지원", "자부담", "자부담", "돌봄코치", "데이케어", "시니어"],
  days: DAYS.slice(2, 4),
  slots: SLOTS,
  pair: 0.2,
};

describe("DELETE /api/schedules — 시드 고정 무작위 요청의 지문", () => {
  it("300개 요청의 상태·오류 코드·커밋된 쓰기와 읽기 순서·커밋 전 쓰기 수", async () => {
    const random = seeded(20261119);
    const outcomes: string[] = [];
    const reads: string[] = [];
    const codes = new Map<string, number>();
    for (let round = 0; round < 300; round += 1) {
      seedWorld();
      const existing = Array.from({ length: 3 + Math.floor(random() * 8) }, (_, index) => {
        seedSchedule(`e${index}`, randomShift(random, DELETE_SHAPE));
        // 앞선 근무가 캡을 다 써서 가산 0으로 저장된 형제 — 삭제가 되살린다.
        if (random() < 0.4) withoutBonus(`e${index}`);
        return `e${index}`;
      });
      const ids = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(random, existing))
        .filter((id, index, all) => all.indexOf(id) === index);
      if (random() < 0.5) withoutHolidayIndex();
      if (random() < 0.1) ids.push("gone");
      if (random() < 0.06) ids.push(ids[0]);
      const editor = random() < 0.3 ? "staff" : "admin";

      const { status, body } = await send("DELETE", { ids }, editor);

      const siblings = routeFake.committed.some((write) => write.kind === "update");
      const code = status === 200 ? (siblings ? "ok+siblings" : "ok") : String(body.error);
      codes.set(code, (codes.get(code) ?? 0) + 1);
      outcomes.push(digestOutcome(status, body));
      reads.push(digestReads());
    }

    for (const code of ["ok", "ok+siblings", "schedule-not-found", "invalid-schedule-ids", "unassigned-client"]) {
      expect(codes.get(code) ?? 0, code).toBeGreaterThanOrEqual(3);
    }
    expect(Object.fromEntries([...codes].sort())).toMatchInlineSnapshot(`
      {
        "invalid-schedule-ids": 21,
        "ok": 199,
        "ok+siblings": 31,
        "schedule-not-found": 23,
        "unassigned-client": 26,
      }
    `);
    expect(fingerprint(outcomes.join("\n"))).toMatchInlineSnapshot(`"608534:b33b5da6"`);
    expect(fingerprint(reads.join("\n"))).toMatchInlineSnapshot(`"94237:a209f039"`);
  });
});
