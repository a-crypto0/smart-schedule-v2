// src/domain/schedule/bulkSaveOrder.test.ts
// 일괄 저장 순서가 저장 판정을 바꾸지 않는다는 증명(3-4 3-a · B4-001) — 무작위. `planChunkedSave`는 받은 순서와 대상자 묶음순 후보
// (`groupedChunkOrder`) 중 하나를 고르므로 후보의 판정이 같으면 충분하다(받은 순서는 바뀌지 않는다).
//
// 서버는 같은 일괄의 항목을 보내는 순서대로 판정하고, 통과한 근무를 다음 항목의 풀에 넣는다(청크가 나뉘어도 앞 청크는 저장돼 있다).
// 그 의미를 그대로 옮긴 `judgeInOrder`(실패한 항목은 풀에 넣지 않고 다음 항목을 계속 본다)로
//  ① 영향 술어(`mayAffectWriteCheck`)가 거짓인 근무는 풀에 있든 없든 판정 결과가 똑같다 — 술어가 실제 판정을 덮는다,
//  ② 원래 순서와 바꾼 순서에서 항목마다 판정(오류 코드·계산값·경고)이 같고 통과한 집합이 같다 — 겹침·2인 지원·일일 한도·
//     돌봄코치 연간·공백·배정 불가·비활성·staff 담당 밖이 섞인 무작위 묶음,
//  ③ 영향을 주는 두 근무의 앞뒤가 원래와 같다, ④ 한 번 더 돌려도 같다(멱등), ⑤ 150건 이하·수정이 섞이면 그대로,
//  ⑥ `planChunkedSave`가 고른 순서는 받은 순서 아니면 후보이고, 후보를 고르면 청크 셈의 서버 읽기가 받은 순서보다 많지 않다(쓰기 상한에
//     걸리는 순서는 고르지 않는다).
import { describe, expect, it } from "vitest";
import { groupedChunkOrder, mayAffectWriteCheck, orderForChunkedSave, planChunkedSave } from "@/domain/schedule/bulkSaveOrder";
import { overWriteCapChunkNumbers, simulateChunkedSave, totalChunkReads } from "@/domain/schedule/chunkedSaveCost";
import { checkScheduleWrite } from "@/domain/schedule/scheduleWriteCheck";
import type { Client, Schedule, ScheduleWriteInput, UserRole } from "@/types";

/** 시드 고정 난수(mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];

const DAYS = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
const SLOTS: Array<[string, string, boolean]> = [
  ["09:00", "11:00", false], ["10:00", "12:00", false], ["10:30", "11:30", false], ["11:00", "13:00", false],
  ["08:00", "14:00", false], ["13:00", "17:00", false], ["00:00", "02:00", false], ["01:00", "03:00", false],
  ["22:00", "02:00", true], ["23:00", "06:00", true], ["20:00", "08:00", true], ["18:00", "20:30", false],
];
const SERVICES = ["활동지원", "활동지원", "활동지원", "자부담", "돌봄코치", "돌봄코치", "시니어", "시니어", "주간활동", "데이케어", "방문요양", "일용근로"];
const PAIR_SERVICES = new Set(["활동지원", "자부담", "돌봄코치", "일용근로"]);
const HOLIDAYS = new Set(["2027-01-01"]);

interface World {
  editor: { uid: string; role: "admin" | "staff" };
  clients: Map<string, Client>;
  workers: Map<string, { role?: UserRole; roles?: UserRole[]; isActive?: boolean } | undefined>;
  /** 대상자마다 주로 맡는 인력 — 같은 인력이 여러 대상자를 맡아 대상자 사이 영향이 생긴다. */
  homeWorkers: Map<string, string[]>;
  stored: Schedule[];
}

/** 대상자 30명(2명 비활성)·인력 20명(1명 사용 중지, 1명 주거코치만)·공백, 연간 한도가 작거나 틀린 대상자, 자정 분할 대상자. */
function buildWorld(random: () => number): World {
  const workerIds = Array.from({ length: 20 }, (_, index) => `w${String(index).padStart(2, "0")}`);
  const workers = new Map<string, World["workers"] extends Map<string, infer V> ? V : never>(workerIds.map((id, index) => [
    id,
    index === 18 ? { role: "worker", roles: ["worker"], isActive: false }
      : index === 19 ? { role: "coach", roles: ["coach"], isActive: true }
        : { role: "worker", roles: ["worker"], isActive: true },
  ]));
  const clients = new Map<string, Client>();
  const homeWorkers = new Map<string, string[]>();
  for (let index = 0; index < 30; index += 1) {
    const id = `c${String(index).padStart(2, "0")}`;
    const home = [pick(random, workerIds), pick(random, workerIds), pick(random, workerIds)];
    homeWorkers.set(id, home);
    clients.set(id, {
      id, name: `대상자${index}`, isActive: index < 28, createdAt: "",
      // 담당이 아닌 인력도 가끔 고른다(배정 불가) — 주로 맡는 인력 중 하나는 담당에서 빠질 때가 있다.
      assigneeIds: [...home.filter(() => random() < 0.9), ...(index % 3 === 0 ? ["staff-1"] : [])],
      ...(index % 5 === 0 && { splitBonusAtMidnight: true }),
      ...(index % 4 === 1 && { careCoachAnnualLimit: 5 }),
      ...(index === 7 && { careCoachAnnualLimit: "제한 없음" as unknown as number }),
    } as Client);
  }
  const world: World = {
    editor: random() < 0.25 ? { uid: "staff-1", role: "staff" } : { uid: "admin-1", role: "admin" },
    clients, workers, homeWorkers, stored: [],
  };
  // 저장돼 있는 근무 — 실제로 저장될 수 있었던 모양(활성 대상자, 판정 통과)만.
  const candidates = Array.from({ length: 40 }, () => randomItem(random, world));
  world.stored = judgeInOrder(candidates, world).passed;
  return world;
}

function randomItem(random: () => number, world: World): ScheduleWriteInput {
  const clientId = pick(random, [...world.clients.keys()]);
  const service = pick(random, SERVICES);
  const [startTime, endTime, overnight] = pick(random, SLOTS);
  const roll = random();
  const workerId = roll < 0.1 ? "vacant" : roll < 0.18 ? pick(random, [...world.workers.keys()]) : pick(random, world.homeWorkers.get(clientId)!);
  return {
    clientId, workerId, service, date: pick(random, DAYS), startTime, endTime, note: "",
    ...(overnight && { isOvernightEnd: true }),
    ...(PAIR_SERVICES.has(service) && random() < 0.2 && { pairSupport: true }),
  };
}

/** 서버의 판정 의미 그대로(항목 순서대로, 통과한 근무만 풀에) — 실패해도 멈추지 않고 항목마다의 판정을 낸다. */
function judgeInOrder(items: readonly ScheduleWriteInput[], world: World) {
  const passed: Schedule[] = [];
  const verdicts = new Map<ScheduleWriteInput, string>();
  items.forEach((item, index) => {
    const pool = [...world.stored, ...passed];
    const result = checkScheduleWrite(item, {
      editor: world.editor,
      client: world.clients.get(item.clientId),
      worker: world.workers.get(item.workerId),
      others: pool,
      coachShiftSlots: [],
      holidaySet: HOLIDAYS,
      careCoachAnnualPool: () => pool.filter((schedule) => schedule.clientId === item.clientId && schedule.service === "돌봄코치"),
    });
    verdicts.set(item, JSON.stringify(result.ok ? { ok: true, work: result.work, hasWarning: result.hasWarning } : result));
    if (result.ok) {
      passed.push({
        ...item, id: `p${passed.length}-${index}`, clientName: "", workerName: "", hours: result.work.effectiveHours,
        createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
      } as Schedule);
    }
  });
  return { verdicts, passed };
}

describe("mayAffectWriteCheck — 거짓이면 그 근무는 판정에 아무 영향이 없다", () => {
  it("무작위 3,000쌍: 술어가 거짓인 근무 a를 풀에 넣어도 b의 판정 결과가 같다", () => {
    const random = seeded(20261118);
    let independent = 0;
    for (let round = 0; round < 3000; round += 1) {
      const world = buildWorld(random);
      const a = randomItem(random, world);
      const b = randomItem(random, world);
      if (round % 3 === 0) Object.assign(a, { workerId: b.workerId }); // 같은 인력의 이웃 날·같은 날을 자주 만든다
      if (mayAffectWriteCheck(a, b)) continue;
      independent += 1;
      const withA = judgeInOrder([a, b], world).verdicts.get(b);
      const withoutA = judgeInOrder([b], world).verdicts.get(b);
      expect(withA, JSON.stringify({ a, b })).toBe(withoutA);
    }
    expect(independent).toBeGreaterThan(1500);
  }, 30_000);

  it("같은 인력이라도 날짜가 떨어져 있거나 앞 근무가 자정을 넘기지 않으면 거짓 — 공백끼리는 늘 거짓", () => {
    const base = { clientId: "c1", workerId: "w1", date: "2027-01-02" };
    expect(mayAffectWriteCheck(base, { ...base, clientId: "c2" })).toBe(true);
    expect(mayAffectWriteCheck(base, { ...base, clientId: "c2", date: "2027-01-03" })).toBe(false);
    expect(mayAffectWriteCheck({ ...base, isOvernightEnd: true }, { ...base, clientId: "c2", date: "2027-01-03" })).toBe(true);
    expect(mayAffectWriteCheck({ ...base, clientId: "c2", date: "2027-01-03" }, { ...base, isOvernightEnd: true })).toBe(true);
    expect(mayAffectWriteCheck({ ...base, isOvernightEnd: true }, { ...base, clientId: "c2", date: "2027-01-04" })).toBe(false);
    expect(mayAffectWriteCheck({ ...base, workerId: "vacant" }, { ...base, clientId: "c2", workerId: "vacant" })).toBe(false);
    expect(mayAffectWriteCheck({ ...base, date: "2026-12-01" }, { ...base, workerId: "vacant" })).toBe(true); // 같은 대상자
  });
});

describe("groupedChunkOrder · planChunkedSave — 판정이 원래 순서와 같다", () => {
  it("무작위 200묶음(151~260건): 항목마다 판정·통과한 집합이 같고, 영향 주는 두 근무의 앞뒤가 그대로이며, 멱등이다", () => {
    const random = seeded(20261119);
    let reordered = 0;
    let chosenGrouped = 0;
    let failingItems = 0;
    const codes = new Set<string>();
    for (let round = 0; round < 200; round += 1) {
      const world = buildWorld(random);
      const items: ScheduleWriteInput[] = [];
      for (let count = 151 + Math.floor(random() * 110); items.length < count;) {
        const earlier = items.length > 0 && random() < 0.08 ? pick(random, items) : undefined;
        // 앞 근무와 같은 대상자·같은 시간의 2인 지원 — 짝과 세 번째(정원 초과)가 생긴다.
        items.push(earlier && PAIR_SERVICES.has(earlier.service)
          ? { ...earlier, workerId: pick(random, world.homeWorkers.get(earlier.clientId)!), pairSupport: true }
          : randomItem(random, world));
      }
      // 일괄 계획처럼 날짜·시작 시각 순이거나(절반) 아무 순서(CSV 원본 등)다.
      const original = round % 2 === 0
        ? [...items].sort((x, y) => x.date.localeCompare(y.date) || x.startTime.localeCompare(y.startTime))
        : items;
      const ordered = groupedChunkOrder(original);

      expect(new Set(ordered)).toEqual(new Set(original));
      expect(ordered).toHaveLength(original.length);
      if (ordered.some((item, index) => item !== original[index])) reordered += 1;
      const before = judgeInOrder(original, world);
      const after = judgeInOrder(ordered, world);
      for (const item of original) expect(after.verdicts.get(item), JSON.stringify(item)).toBe(before.verdicts.get(item));
      for (const verdict of before.verdicts.values()) {
        const parsed = JSON.parse(verdict) as { ok?: boolean; code?: string };
        if (!parsed.ok) { failingItems += 1; codes.add(parsed.code!); }
      }

      const position = new Map(ordered.map((item, index) => [item, index]));
      original.forEach((later, laterIndex) => {
        for (let earlierIndex = 0; earlierIndex < laterIndex; earlierIndex += 1) {
          const earlier = original[earlierIndex];
          if (mayAffectWriteCheck(earlier, later)) expect(position.get(earlier)!).toBeLessThan(position.get(later)!);
        }
      });
      expect(groupedChunkOrder(ordered)).toEqual(ordered);

      // 고른 순서 — 받은 순서이거나 후보, 후보면 청크 셈의 읽기가 늘지 않고 쓰기 상한에 걸리지 않는다(받은 순서가 걸리지 않는 한).
      const plan = planChunkedSave(original, world.stored);
      const asIs = simulateChunkedSave(original, world.stored);
      if (plan.grouped) {
        chosenGrouped += 1;
        expect(plan.items).toEqual(ordered);
        const asIsOver = asIs.some((chunk) => chunk.transactionWrites > 480);
        expect(plan.overWriteCapChunks.length === 0 || asIsOver).toBe(true);
        if (!asIsOver) expect(totalChunkReads(plan.chunks)).toBeLessThanOrEqual(totalChunkReads(asIs));
      } else {
        expect(plan.items).toEqual(original);
        expect(plan.items).not.toBe(original);
      }
    }
    // 실제로 순서를 바꾼 묶음과 실패가 섞인 묶음이 충분해야 증명이 의미가 있다.
    expect(reordered).toBeGreaterThan(150);
    expect(chosenGrouped).toBeGreaterThan(50);
    expect(failingItems).toBeGreaterThan(5000);
    expect([...codes].sort()).toEqual([
      "annual-limit-exceeded", "daily-limit-exceeded", "inactive-client", "invalid-assignment", "invalid-client-limit",
      "pair-support-capacity-exceeded", "schedule-overlap", "unassigned-client",
    ]);
  }, 60_000);
});

describe("groupedChunkOrder — 묶는 방식", () => {
  const shift = (clientId: string, workerId: string, date: string, startTime = "09:00"): ScheduleWriteInput => ({
    clientId, workerId, date, startTime, endTime: "10:00", service: "활동지원", note: "",
  });
  /** 날짜순 150건 초과 — 대상자 a·b가 날마다 번갈아 나온다. */
  const days = Array.from({ length: 31 }, (_, index) => `2027-03-${String(index + 1).padStart(2, "0")}`);

  it("대상자 사이 영향이 없으면 대상자마다 모은다(처음 나온 차례, 대상자 안은 원래 순서)", () => {
    const items = days.flatMap((date) => ["a", "b", "c", "d", "e"].map((client) => shift(client, `w-${client}`, date)));
    const ordered = groupedChunkOrder(items);
    expect(ordered.map((item) => item.clientId).join("")).toBe(["a", "b", "c", "d", "e"].map((client) => client.repeat(31)).join(""));
    expect(ordered.filter((item) => item.clientId === "c").map((item) => item.date)).toEqual(days);
  });

  it("같은 인력이 같은 날 두 대상자를 늘 같은 순서로 맡으면 앞선 대상자부터 통째로, 날마다 엇갈리면 두 대상자를 원래 순서대로 섞는다", () => {
    // c가 b보다 늘 늦게(11시) 같은 인력에게 — 날짜·시각순 계획에서 c는 b 전체 뒤에 나가고, 인력이 겹쳐 b 바로 다음이다(같은 청크에).
    const sameWay = days.flatMap((date) => [
      shift("c", "shared", date, "11:00"), shift("a", "w-a", date), shift("b", "shared", date, "09:00"),
      shift("d", "w-d", date), shift("e", "w-e", date),
    ]).sort((x, y) => x.date.localeCompare(y.date) || x.startTime.localeCompare(y.startTime));
    expect(groupedChunkOrder(sameWay).map((item) => item.clientId).join(""))
      .toBe(["a", "b", "c", "d", "e"].map((client) => client.repeat(31)).join(""));
    // 목록에서 c가 날마다 b보다 앞이면(시각과 무관하게 보내는 순서가 기준) c 전체가 b보다 먼저다.
    const listed = days.flatMap((date) => [shift("c", "shared", date, "11:00"), shift("b", "shared", date, "09:00"),
      shift("a", "w-a", date), shift("d", "w-d", date), shift("e", "w-e", date)]);
    expect(groupedChunkOrder(listed).map((item) => item.clientId).join(""))
      .toBe(["c", "b", "a", "d", "e"].map((client) => client.repeat(31)).join(""));

    const crossing = days.flatMap((date, day) => [
      shift("a", "w-a", date),
      shift(day % 2 ? "c" : "b", "shared", date, "09:00"), shift(day % 2 ? "b" : "c", "shared", date, "11:00"),
      shift("d", "w-d", date), shift("e", "w-e", date),
    ]);
    const ordered = groupedChunkOrder(crossing);
    expect(ordered.slice(0, 31).every((item) => item.clientId === "a")).toBe(true);
    expect(ordered.slice(31, 93)).toEqual(crossing.filter((item) => item.clientId === "b" || item.clientId === "c"));
    expect(ordered.slice(93).map((item) => item.clientId).join("")).toBe("d".repeat(31) + "e".repeat(31));
  });

  it("공백(미배정)은 인력으로 묶지 않는다 — 공백끼리 같은 날이어도 대상자마다 모은다", () => {
    const items = days.flatMap((date) => ["a", "b", "c", "d", "e"].map((client) => shift(client, "vacant", date)));
    expect(groupedChunkOrder(items).map((item) => item.clientId).join(""))
      .toBe(["a", "b", "c", "d", "e"].map((client) => client.repeat(31)).join(""));
  });

  it("영향 관계가 없는 묶음 중에서는 지금 채우는 청크의 인력과 많이 겹치는 대상자부터 — 같은 인력의 대상자가 한 청크에 모인다", () => {
    // 인력 x가 a·c를, y가 b·d를 다른 요일에 맡는다(같은 날이 아니라 앞뒤 관계는 없다). 받은 순서대로면 a·b·c·d.
    const items = days.flatMap((date, day) => ["a", "b", "c", "d", "e"].map((client) => shift(
      client, client === "e" ? "w-e" : ({ a: "x", c: "x", b: "y", d: "y" } as Record<string, string>)[client] + (day % 2), date,
    )));
    expect(groupedChunkOrder(items).map((item) => item.clientId).join(""))
      .toBe(["a", "c", "b", "d", "e"].map((client) => client.repeat(31)).join(""));
  });
});

describe("planChunkedSave — 받은 순서와 묶음순 중 고르기", () => {
  const shift = (clientId: string, workerId: string, date: string): ScheduleWriteInput => ({
    clientId, workerId, date, startTime: "09:00", endTime: "10:00", service: "활동지원", note: "",
  });
  const days = Array.from({ length: 31 }, (_, index) => `2027-03-${String(index + 1).padStart(2, "0")}`);

  it("150건 이하이거나 수정(id)이 섞이면 원래 순서 그대로(복사본)", () => {
    const small = days.flatMap((date) => ["a", "b", "c", "d"].map((client) => shift(client, `w-${client}`, date))).slice(0, 150);
    expect(orderForChunkedSave(small)).toEqual(small);
    expect(orderForChunkedSave(small)).not.toBe(small);
    const withUpdate = days.flatMap((date) => ["a", "b", "c", "d", "e"].map((client) => shift(client, `w-${client}`, date)));
    withUpdate[3] = { ...withUpdate[3], id: "s1" };
    expect(orderForChunkedSave(withUpdate)).toEqual(withUpdate);
  });

  it("인력이 날마다 바뀌면 묶음순 청크가 인력마다 한 달을 거듭 읽어 더 비싸다 — 받은 순서(날짜순) 그대로", () => {
    // 대상자 10명 × 31일, 대상자 i의 d일은 인력 (i + d) mod 10 — 같은 날 한 인력이 한 대상자뿐이라 묶음은 대상자마다다.
    const items = days.flatMap((date, day) => Array.from({ length: 10 }, (_, client) => shift(`c${client}`, `w${(client + day) % 10}`, date)));
    const grouped = simulateChunkedSave(groupedChunkOrder(items));
    const asIs = simulateChunkedSave(items);
    expect(totalChunkReads(grouped)).toBeGreaterThan(totalChunkReads(asIs));
    const plan = planChunkedSave(items);
    expect(plan.grouped).toBe(false);
    expect(plan.items).toEqual(items);
    expect(plan.chunks).toEqual(asIs);
  });

  it("받은 순서가 쓰기 상한(480)에 걸리면 걸리지 않는 묶음순 — 읽기가 더 많아도", () => {
    // 하루에 대상자 60명(각자 인력) × 5일: 날짜순 첫 청크가 대상자 60 · 인력 60 → 300 + 락 + 1 + 60 + 60 + 60 > 480.
    const items = days.slice(0, 5).flatMap((date) => Array.from({ length: 60 }, (_, client) => shift(`c${client}`, `w${client}`, date)));
    const plan = planChunkedSave(items);
    expect(overWriteCapChunkNumbers(simulateChunkedSave(items))).toEqual([1, 2]);
    expect(plan.grouped).toBe(true);
    expect(plan.overWriteCapChunks).toEqual([]);
    expect(plan.chunks.every((chunk) => chunk.clients <= 31)).toBe(true);
  });

  it("넘겨받은 기존 근무도 센다 — 묶음순 청크만 다시 읽는 날에 같은 인력의 다른 근무가 많으면 받은 순서", () => {
    // 전담 인력 5명 × 31일(155건)은 묶음순이 싸다: 날짜순 청크 2 = 31일 5건(창 29일~), 묶음순 청크 2 = e의 27~31일(창 25일~).
    const items = days.flatMap((date) => ["a", "b", "c", "d", "e"].map((client) => shift(client, `w-${client}`, date)));
    expect(planChunkedSave(items).grouped).toBe(true);
    // e의 인력이 25~28일에 일괄 밖 대상자 근무 32건 — 묶음순은 두 청크가 다 읽고(e가 두 청크에 걸친다) 날짜순은 첫 청크만 읽는다.
    const existing = days.slice(24, 28).flatMap((date, day) => Array.from({ length: 8 }, (_, n) => ({
      ...shift("other", "w-e", date), id: `s-${day}-${n}`,
    })));
    const grouped = totalChunkReads(simulateChunkedSave(groupedChunkOrder(items), existing));
    const asIs = totalChunkReads(simulateChunkedSave(items, existing));
    expect(grouped).toBeGreaterThan(asIs);
    const plan = planChunkedSave(items, existing);
    expect(plan.grouped).toBe(false);
    expect(totalChunkReads(plan.chunks)).toBe(asIs);
    // 같은 id는 한 번만 센다(검증 조회와 원본이 겹쳐 넘어와도).
    expect(simulateChunkedSave(items, [...existing, ...existing])).toEqual(simulateChunkedSave(items, existing));
  });
});
