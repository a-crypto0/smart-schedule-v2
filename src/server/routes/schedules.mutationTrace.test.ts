// src/server/routes/schedules.mutationTrace.test.ts
// 근무 라우트(POST·DELETE /api/schedules)의 **읽기 단계·조회 범위·커밋 전 쓰기 수**와 삭제 결과의 특성 테스트.
//
// 3-3(B1 3-B)에서 라우트를 단계 함수(`server/schedules/*`)로 나누기 **전에** 쟀다 — 나눈 뒤에도 표와 지문이 그대로여야 한다.
// 저장 결과(상태·오류 코드·커밋된 쓰기)의 지문은 `schedules.saveRules.test.ts`가 갖고 있고, 여기서는 같은 요청으로
// 그 지문이 같음을 확인한 뒤 읽기 쪽을 잰다. 삭제는 결과·읽기 모두 여기서 잰다.
// 지킬 것(CLAUDE.md 근무 저장 트랜잭션): 모든 읽기가 쓰기보다 앞선다, 검증 조회는 관여하는 축만 읽는다,
// POST·DELETE의 커밋 전 쓰기 수 식은 따로다(A3-022). 규칙을 의도해서 바꾸면 읽을 수 있는 표에 먼저 줄을 더한다.
// 3-4 3-b ②(계획 5.5)에서 의도해 바꾼 것: 판정·재배분 뒤 **마지막 읽기**로 대상자-월 캐시 문서(`getAll reportCaches`)를, 캐시가 있으면 그 게이트
// (`getAll reportSources`)를 읽는다(write-through). 그래서 읽기 지문 셋이 바뀌었고 결과 지문(저장·삭제)은 그대로다 — 무작위 세계에는 캐시가
// 없어 고쳐 쓰는 캐시가 없다. 캐시가 맞으면 고친 캐시 1건이 커밋 전 쓰기 수에 더해진다(아래 표).
// 3-4 3-c(P14 · A3-036)에서 의도해 바꾼 것: 서로 기대지 않는 읽기를 **함께** 보낸다(`readConcurrently`). 그래서 읽기 **순서** 지문을 버리고
// (a) 단계 순서와 (b) 단계마다의 읽기 집합(`digestReadStages`)을 고정한다. 바꾸기 전(71bfed5) 같은 요청으로 잰 **읽기 집합** 지문(순서·단계와
// 무관 — `digestReadSet`)이 그대로라 더하거나 빼거나 범위를 바꾼 읽기가 없다. 결과 지문도 그대로다. 락 읽기는 검증 조회보다 앞 단계다
// (`expectValidationAfterLocks` — 함께 보내면 겹침 판정 경합이 열린다). 왕복 합(가짜 DB `transactionRounds`): 저장 400개 3,371 → 1,133,
// 공휴일 색인 없이 3,771 → 1,533, 삭제 279건 1,491 → 1,058.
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
import { getAdminDb } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import {
  DAYS,
  SLOTS,
  digestOutcome,
  digestReadSet,
  digestReadStages,
  fingerprint,
  groupReadStages,
  pick,
  randomSaveRequest,
  randomShift,
  readStageOf,
  routeFake,
  seedSchedule,
  seedWorld,
  seeded,
  type Read,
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

/** 읽기의 짧은 이름 — getAll은 컬렉션, 조회는 `컬렉션(필드 연산자…)`. */
const readLabel = (read: Read) => ("getAll" in read
  ? `getAll ${[...new Set(read.getAll.map((path) => path.split("/")[0]))].join("+")}`
  : `get ${read.get}(${read.where.map(([field, op]) => `${field} ${op}`).join(", ")})`);

/** 읽기를 단계(함께 나간 묶음)로, 단계 안은 정렬한 짧은 이름(집합 — 보낸 순서는 보지 않는다). */
function readStageLabels(): string[][] {
  return groupReadStages().map((stage) => stage.map(readLabel).sort());
}

const isLockRead = (read: Read) => "getAll" in read && read.getAll.every((path) => path.startsWith("scheduleMutationLocks/"));
/** 검증 조회 — 근무(근무자·대상자 축, 돌봄코치 연간, 삭제의 형제)와 겸직 주거코치 근무 조회. */
const isValidationQuery = (read: Read) => "get" in read && (read.get === "schedules" || read.get === "houseCoachShifts");

/**
 * ⚠️ 락 읽기가 끝난 **뒤에** 검증 조회가 나간다 — 같은 트랜잭션에서 락의 왕복 < 모든 검증 조회의 왕복. 락(`date-*`·`annual-*`)이 같은 날짜를
 * 만지는 트랜잭션을 줄 세우는 것은 검증 조회가 락을 쥔 뒤에 읽힐 때뿐이다 — 함께 보내면 조회가 먼저 처리되고 그사이 다른 저장이
 * 커밋한 뒤 락을 읽는 틈이 생긴다(겹침 판정 경합, 3-4 3-c). 락이 없는 요청(사전 판정·본문 오류)은 보지 않는다.
 */
function expectValidationAfterLocks(label: string) {
  const lock = routeFake.reads.find(isLockRead);
  if (!lock) return;
  const lockRound = readStageOf(lock)!.round;
  for (const read of routeFake.reads.filter(isValidationQuery)) {
    expect(readStageOf(read)!.round, `${label} ${JSON.stringify(read)}`).toBeGreaterThan(lockRound);
  }
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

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

describe("POST /api/schedules — 읽기 단계", () => {
  it("수정 대상 → 락 → (대상자·인력·근무자 축·대상자 축·겸직 주거코치·공휴일·돌봄코치 연간을 함께) → 대상자-월 캐시", async () => {
    seedSchedule("e1", { ...base, service: "돌봄코치", clientId: "c2" });

    const { status } = await send("POST", { items: [{ ...base, id: "e1", service: "돌봄코치", clientId: "c2", note: "" }] });

    expect(status).toBe(200);
    expect(readStageLabels()).toEqual([
      ["getAll schedules"],
      ["getAll scheduleMutationLocks"],
      [
        "get houseCoachShifts(coachId in, date >=, date <=)",
        "get schedules(clientId ==, service ==, date >=, date <=)",
        "get schedules(clientId in, date >=, date <=)",
        "get schedules(workerId in, date >=, date <=)",
        "getAll clients",
        "getAll holidayIndex",
        "getAll users",
      ],
      // 대상자-월 캐시 write-through — 판정 뒤의 마지막 읽기(캐시 문서가 없으면 게이트는 읽지 않는다).
      ["getAll reportCaches"],
    ]);
    expect(routeFake.transactionRounds).toEqual([4]);
    // 쓰기 = 저장·감사 2 + 락 2(날짜·돌봄코치 연간) + 캐시 무효화 4(조직 월·근무자 월·대상자 월·신호).
    expect(routeFake.writeCounts).toEqual([8]);
  });

  it("새 근무만이면 수정 대상을 읽지 않고(락이 첫 읽기), 공백은 근무자 축에서 빠진다", async () => {
    const { status } = await send("POST", { items: [{ ...base, workerId: "vacant", note: "" }] });

    expect(status).toBe(200);
    expect(readStageLabels()).toEqual([
      ["getAll scheduleMutationLocks"],
      ["get schedules(clientId in, date >=, date <=)", "getAll clients", "getAll holidayIndex", "getAll users"],
      ["getAll reportCaches"],
    ]);
    expect(routeFake.transactionRounds).toEqual([3]);
  });

  it("공휴일 색인이 조각이면 날짜별 원본은 색인 다음 단계다(색인에 기댄다)", async () => {
    withoutHolidayIndex();

    const { status } = await send("POST", { items: [{ ...base, note: "" }] });

    expect(status).toBe(200);
    expect(readStageLabels()).toEqual([
      ["getAll scheduleMutationLocks"],
      [
        "get houseCoachShifts(coachId in, date >=, date <=)",
        "get schedules(clientId in, date >=, date <=)",
        "get schedules(workerId in, date >=, date <=)",
        "getAll clients",
        "getAll holidayIndex",
        "getAll users",
      ],
      ["getAll holidays"],
      ["getAll reportCaches"],
    ]);
  });

  it("대상자-월 캐시가 맞으면 게이트(전월·당월·익월)까지 읽고, 고친 캐시 1건을 커밋 전 쓰기 수에 더한다", async () => {
    await getOrComputeClientMonthSchedules(getAdminDb() as never, "c1", 2026, 12, false);

    const { status } = await send("POST", { items: [{ ...base, note: "" }] });

    expect(status).toBe(200);
    expect(routeFake.reads.slice(-2)).toEqual([
      { getAll: ["reportCaches/clientMonth-c1-2026-12"] },
      { getAll: ["reportSources/schedulesClient-c1-2026-11", "reportSources/schedulesClient-c1-2026-12", "reportSources/schedulesClient-c1-2027-01"] },
    ]);
    // 쓰기 = 저장·감사 2 + 락 1 + 캐시 무효화 4 + 고친 대상자-월 캐시 1.
    expect(routeFake.writeCounts).toEqual([8]);
    expect(routeFake.committed.at(-1)).toMatchObject({
      kind: "set", path: "reportCaches/clientMonth-c1-2026-12",
      data: { sourceVersions: { "schedulesClient-c1-2026-11": 0, "schedulesClient-c1-2026-12": 1, "schedulesClient-c1-2027-01": 0 } },
    });
  });
});

describe("DELETE /api/schedules — 결과와 읽기 단계", () => {
  it("활동지원 삭제는 같은 근무자·날짜의 자부담 가산을 되살린다 — 삭제 대상 → (대상자·락을 함께) → (형제(근무자 축)·공휴일을 함께) → 대상자-월 캐시", async () => {
    // 신정 — 활동지원이 가산 일 4h 캡을 다 써서 자부담 가산이 0으로 저장돼 있다.
    seedSchedule("e1", { ...base, date: "2027-01-01", startTime: "09:00", endTime: "17:00" });
    seedSchedule("e2", { ...base, clientId: "c2", service: "자부담", date: "2027-01-01", startTime: "18:00", endTime: "21:00" });
    withoutBonus("e2");

    const { status, body } = await send("DELETE", { ids: ["e1"] });

    expect({ status, body }).toEqual({ status: 200, body: { success: true, affectedMonths: ["2027-01"] } });
    expect(readStageLabels()).toEqual([
      ["getAll schedules"],
      ["getAll clients", "getAll scheduleMutationLocks"],
      ["get schedules(workerId in, date >=, date <=)", "getAll holidayIndex"],
      ["getAll reportCaches"],
    ]);
    expect(routeFake.transactionRounds).toEqual([4]);
    const scheduleWrites = routeFake.committed.filter((write) => write.path.startsWith("schedules/"));
    expect(scheduleWrites.map(({ kind, path }) => `${kind} ${path}`)).toEqual(["delete schedules/e1", "update schedules/e2"]);
    expect(scheduleWrites[1].data?.bonusHours).toBeGreaterThan(0);
  });

  it("가산 서비스가 아니면 형제를 읽지 않는다", async () => {
    seedSchedule("e1", { ...base, service: "데이케어" });

    const { status } = await send("DELETE", { ids: ["e1"] });

    expect(status).toBe(200);
    expect(readStageLabels()).toEqual([["getAll schedules"], ["getAll clients", "getAll scheduleMutationLocks"], ["getAll reportCaches"]]);
    expect(routeFake.transactionRounds).toEqual([3]);
    // 쓰기 = 삭제·감사 2 + 락 1 + 캐시 무효화 4.
    expect(routeFake.writeCounts).toEqual([7]);
  });

  it("대상자-월 캐시가 맞으면 지운 근무를 뺀 캐시를 쓰고 쓰기 수에 1을 더한다", async () => {
    seedSchedule("e1", { ...base, service: "데이케어" });
    await getOrComputeClientMonthSchedules(getAdminDb() as never, "c1", 2026, 12, false);

    const { status } = await send("DELETE", { ids: ["e1"] });

    expect(status).toBe(200);
    expect(readStageLabels().slice(-2)).toEqual([["getAll reportCaches"], ["getAll reportSources"]]);
    // 쓰기 = 삭제·감사 2 + 락 1 + 캐시 무효화 4 + 고친 대상자-월 캐시 1.
    expect(routeFake.writeCounts).toEqual([8]);
    expect(routeFake.committed.at(-1)).toMatchObject({ kind: "set", path: "reportCaches/clientMonth-c1-2026-12", data: { schedules: [] } });
  });

  it.each([
    ["없는 근무", ["e1", "gone"], "admin", 400, "schedule-not-found"],
    ["같은 id 두 번", ["e1", "e1"], "admin", 400, "invalid-schedule-ids"],
    ["staff — 담당 아닌 대상자", ["e3"], "staff", 403, "unassigned-client"],
    ["staff — 담당 대상자와 섞여도 전체 거부", ["e1", "e3"], "staff", 403, "unassigned-client"],
    // 지운(비활성) 담당 대상자의 근무는 사회복지사에게 없는 대상자의 근무다(사용자 결정 2026-11-25 — 이 경로는 *-not-found를 400으로).
    // 문서 없는 대상자는 범위 밖이다(설계 D3-05 — 범위를 먼저 본다).
    ["staff — 지운 대상자의 근무", ["e5"], "staff", 400, "client-not-found"],
    ["staff — 문서 없는 대상자의 근무", ["e9"], "staff", 403, "unassigned-client"],
    ["staff — 담당 근무와 섞여도 전체 거부(지운 대상자)", ["e1", "e5"], "staff", 400, "client-not-found"],
  ] as const)("%s → %i %s, 아무것도 쓰지 않는다", async (_name, ids, editor, status, error) => {
    seedSchedule("e1", base);
    seedSchedule("e3", { ...base, clientId: "c3", date: "2026-12-31" });
    seedSchedule("e5", { ...base, clientId: "c5", date: "2026-12-31" });
    seedSchedule("e9", { ...base, clientId: "c9", date: "2026-12-31" });

    const result = await send("DELETE", { ids }, editor);

    expect(result).toEqual({ status, body: { error } });
    expect(routeFake.committed).toEqual([]);
  });

  it("staff — 담당 대상자는 지운다", async () => {
    seedSchedule("e1", base);

    expect((await send("DELETE", { ids: ["e1"] }, "staff")).status).toBe(200);
    expect(routeFake.committed.some((write) => write.kind === "delete" && write.path === "schedules/e1")).toBe(true);
  });

  it("관리자는 지운 대상자의 근무도 지운다(정리는 관리자 몫)", async () => {
    seedSchedule("e5", { ...base, clientId: "c5" });

    expect((await send("DELETE", { ids: ["e5"] })).status).toBe(200);
    expect(routeFake.committed.some((write) => write.kind === "delete" && write.path === "schedules/e5")).toBe(true);
  });
});

// ── 시드 고정 무작위 요청의 지문 ─────────────────────────────────────────────

describe("POST /api/schedules — 시드 고정 무작위 요청의 읽기 지문", () => {
  it("saveRules와 같은 400개 요청 — 결과 지문·읽기 집합(조회 조건)·커밋 전 쓰기 수가 그대로, 읽기 단계와 왕복", async () => {
    const random = seeded(20261118);
    const outcomes: string[] = [];
    const readSets: string[] = [];
    const readStages: string[] = [];
    const rounds: number[] = [];
    for (let round = 0; round < 400; round += 1) {
      const { items, editor } = randomSaveRequest(random);
      const { status, body } = await send("POST", { items }, editor);
      outcomes.push(digestOutcome(status, body));
      readSets.push(digestReadSet());
      readStages.push(digestReadStages());
      rounds.push(...routeFake.transactionRounds);
      expectValidationAfterLocks(`요청 ${round}`);
    }

    // 같은 요청인지 — `schedules.saveRules.test.ts`의 결과 지문과 같아야 한다.
    expect(fingerprint(outcomes.join("\n"))).toBe("269328:5aaa11ff");
    // 읽기 집합(순서·단계와 무관)은 3-4 3-c(독립 읽기를 함께 보내기) **전**(71bfed5)에 잰 값 그대로다 — 읽기를 더하거나 빼거나 범위를 바꾸지 않았다.
    expect(fingerprint(readSets.join("\n"))).toBe("366423:784fe619");
    // 단계(함께 나간 읽기 묶음)와 왕복 합은 의도해 바뀌었다 — 직렬일 때 `373565:29de4ba1`, 왕복 3,371.
    expect(fingerprint(readStages.join("\n"))).toMatchInlineSnapshot(`"369089:74c25071"`);
    expect({ transactions: rounds.length, rounds: sum(rounds) }).toMatchInlineSnapshot(`
      {
        "rounds": 1133,
        "transactions": 400,
      }
    `);
  });

  it("같은 요청을 공휴일 색인 없이 — 결과는 같고, 날짜별로 읽는 공휴일 범위(D−2 … D+3)가 그대로", async () => {
    const random = seeded(20261118);
    const outcomes: string[] = [];
    const readSets: string[] = [];
    const readStages: string[] = [];
    const rounds: number[] = [];
    for (let round = 0; round < 400; round += 1) {
      const { items, editor } = randomSaveRequest(random);
      withoutHolidayIndex();
      const { status, body } = await send("POST", { items }, editor);
      outcomes.push(digestOutcome(status, body));
      readSets.push(digestReadSet());
      readStages.push(digestReadStages());
      rounds.push(...routeFake.transactionRounds);
      expectValidationAfterLocks(`요청 ${round}`);
    }

    expect(fingerprint(outcomes.join("\n"))).toBe("269328:5aaa11ff");
    expect(fingerprint(readSets.join("\n"))).toBe("445775:80fe33f3");
    // 직렬일 때 `453717:da343809`, 왕복 3,771.
    expect(fingerprint(readStages.join("\n"))).toMatchInlineSnapshot(`"449241:79ae7845"`);
    expect({ transactions: rounds.length, rounds: sum(rounds) }).toMatchInlineSnapshot(`
      {
        "rounds": 1533,
        "transactions": 400,
      }
    `);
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
  it("300개 요청의 상태·오류 코드·커밋된 쓰기와 읽기 집합·단계·커밋 전 쓰기 수", async () => {
    const random = seeded(20261119);
    const outcomes: string[] = [];
    const readSets: string[] = [];
    const readStages: string[] = [];
    const rounds: number[] = [];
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
      readSets.push(digestReadSet());
      readStages.push(digestReadStages());
      rounds.push(...routeFake.transactionRounds);
      expectValidationAfterLocks(`요청 ${round}`);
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
    expect(fingerprint(outcomes.join("\n"))).toMatchInlineSnapshot(`"608524:b6595076"`);
    expect(fingerprint(readSets.join("\n"))).toBe("128413:cc938cca");
    // 직렬일 때 `131695:7fb294d4`, 왕복 1,491.
    expect(fingerprint(readStages.join("\n"))).toMatchInlineSnapshot(`"130829:1e4e6c3e"`);
    expect({ transactions: rounds.length, rounds: sum(rounds) }).toMatchInlineSnapshot(`
      {
        "rounds": 1058,
        "transactions": 279,
      }
    `);
  });
});
