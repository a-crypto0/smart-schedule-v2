// src/server/schedules/bulkSaveOrder.route.test.ts
// 일괄 저장을 대상자 묶음별 순서(`groupedChunkOrder` — `planChunkedSave`가 읽기를 견줘 받은 순서와 이것 중 하나를 고른다)로 보내도
// **실제 라우트의 결과가 같다**(3-4 3-a · B4-001 — C2 수락 조건 "청크 분할 전후 판정 동일성(오류 코드)").
//
// 운영 모양 센터(`bulkSaveFixture.ts`)의 한 달치 계획을 흔들어(빼기 · 같은 대상자·같은 인력 겹침 추가 · 공백 · 시니어 하드 일일 한도 ·
// 작은 돌봄코치 연간 한도 · 배정 안 된 인력) 날짜순 그대로와 묶음순으로 각각 150건씩 실제 POST /api/schedules에 잇따라 보낸다.
//  - 다 통과하는 묶음(서버 판정 의미대로 걸러 낸 것): 둘 다 모든 청크가 200이고, 끝난 뒤 근무 문서 전체(가산 재배분한 형제 포함)가 같다.
//  - 실패가 섞인 묶음: 항목마다의 판정(실패해도 계속 보는 의미)이 두 순서에서 같고, 각 순서로 보냈을 때 멈춘 청크의 오류 코드는
//    그 순서에서 처음 실패하는 항목의 판정 코드다. 실패 때 이미 저장된 부분은 다르다 — 예전은 날짜 앞부분, 이제는 앞선 대상자 묶음.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { POST } from "@/server/routes/schedules";
import { pick, routeFake, seeded } from "@/server/schedules/scheduleRouteFakeDb";
import { bulkClientId, monthShifts, seedBulkWorld, seedShifts, type BulkShift, type BulkWorldKind } from "@/server/schedules/bulkSaveFixture";
import { groupedChunkOrder } from "@/domain/schedule/bulkSaveOrder";
import { checkScheduleWrite } from "@/domain/schedule/scheduleWriteCheck";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import type { Client, Schedule } from "@/types";

const CENTER = 150;
const HOLIDAYS = new Set(["2027-03-01"]);

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-02-20T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

interface Scenario {
  kind: BulkWorldKind;
  batch: number;
  othersFilled: boolean;
  /** 작은 돌봄코치 연간 한도(시간)를 둘 대상자 — 3월 중에 넘친다. */
  annualLimitClient: string;
}

function seedScenario({ kind, batch, othersFilled, annualLimitClient }: Scenario): void {
  seedBulkWorld(kind, CENTER);
  const batchClients = Array.from({ length: batch }, (_, index) => index);
  seedShifts(monthShifts(kind, batchClients, CENTER, 2027, 2), "feb-");
  if (othersFilled) {
    const others = Array.from({ length: CENTER - batch }, (_, index) => index + batch);
    seedShifts(monthShifts(kind, others, CENTER, 2027, 3), "mar-o-");
  }
  const path = `clients/${annualLimitClient}`;
  routeFake.docs.set(path, { ...routeFake.docs.get(path), careCoachAnnualLimit: 9 });
}

/** 한 달치 계획을 흔든다 — 겹침·한도·배정 실패가 섞이게. 결과는 날짜·시작 시각순(계획이 보내는 순서). */
function perturbedPlan(random: () => number, scenario: Scenario): BulkShift[] {
  const planned = monthShifts(scenario.kind, Array.from({ length: scenario.batch }, (_, index) => index), CENTER, 2027, 3);
  const items: BulkShift[] = [];
  for (const shift of planned) {
    const roll = random();
    if (roll < 0.12) continue;
    items.push(roll < 0.16 ? { ...shift, workerId: "vacant" } : shift);
    if (random() < 0.025) {
      // 같은 대상자 다른 인력이 30분 늦게(대상자 축 겹침) 또는 같은 인력이 다른 대상자를 같은 시각에(인력 축 겹침).
      const other = planned[Math.floor(random() * planned.length)];
      items.push(random() < 0.5
        ? { ...shift, workerId: other.workerId, startTime: shift.startTime.replace(":00", ":30") }
        : { ...shift, clientId: other.clientId });
    }
    if (random() < 0.03) {
      // 시니어(하드 3시간) — 같은 인력이 같은 날 2시간씩 두 번이면 두 번째가 넘친다. 배정 안 된 대상자면 배정 불가.
      const senior = { ...shift, service: "시니어", startTime: "06:00", endTime: "08:00", isOvernightEnd: undefined };
      items.push(senior, { ...senior, clientId: pick(random, planned).clientId, startTime: "21:00", endTime: "23:00" });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}

/** 서버 판정 의미 그대로(보낸 순서대로, 통과한 근무만 풀에) — 실패해도 멈추지 않고 항목마다 오류 코드 또는 "ok". */
function judgeInOrder(items: readonly BulkShift[]): Map<BulkShift, string> {
  const clients = new Map<string, Client>();
  const workers = new Map<string, Record<string, unknown>>();
  const stored: Schedule[] = [];
  for (const [path, data] of routeFake.docs) {
    const [collection, id] = path.split("/");
    if (collection === "clients") clients.set(id, { id, ...data } as unknown as Client);
    if (collection === "users") workers.set(id, data);
    if (collection === "schedules") stored.push({ id, ...data } as unknown as Schedule);
  }
  const passed: Schedule[] = [];
  const verdicts = new Map<BulkShift, string>();
  items.forEach((item, index) => {
    const pool = [...stored, ...passed];
    const result = checkScheduleWrite(item, {
      editor: { uid: "admin-1", role: "admin" },
      client: clients.get(item.clientId),
      worker: workers.get(item.workerId),
      others: pool,
      coachShiftSlots: [],
      holidaySet: HOLIDAYS,
      careCoachAnnualPool: () => pool.filter((schedule) => schedule.clientId === item.clientId && schedule.service === "돌봄코치"),
    });
    verdicts.set(item, result.ok ? "ok" : result.code);
    if (result.ok) passed.push({ ...item, id: `judged-${index}`, hours: result.work.effectiveHours } as unknown as Schedule);
  });
  return verdicts;
}

async function post(items: BulkShift[]) {
  const response = await POST(new NextRequest("https://example.test/api/schedules", {
    method: "POST",
    headers: { Authorization: "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  }));
  return { status: response.status, body: await response.json() as { error?: string } };
}

/** 150건씩 잇따라 보내고 실패한 청크에서 멈춘다(화면과 같다) — 멈춘 오류 코드(다 통과면 null). */
async function sendInChunks(items: BulkShift[]): Promise<string | null> {
  for (let start = 0; start < items.length; start += MAX_SCHEDULE_BATCH_SIZE) {
    const { status, body } = await post(items.slice(start, start + MAX_SCHEDULE_BATCH_SIZE));
    if (status !== 200) return String(body.error);
  }
  return null;
}

/** 끝난 뒤 근무 문서 전체 — 심어 둔 문서는 경로로, 새 문서는 자동 id를 빼고 내용으로 견준다. */
function scheduleDocs(): { seeded: Record<string, unknown>; created: string[] } {
  const seededDocs: Record<string, unknown> = {};
  const created: string[] = [];
  for (const [path, data] of routeFake.docs) {
    if (!path.startsWith("schedules/")) continue;
    if (path.startsWith("schedules/auto-")) created.push(JSON.stringify(data));
    else seededDocs[path] = data;
  }
  return { seeded: seededDocs, created: created.sort() };
}

const SCENARIOS: Scenario[] = [
  { kind: "sparse", batch: 12, othersFilled: true, annualLimitClient: bulkClientId(10) },
  { kind: "shared", batch: 10, othersFilled: false, annualLimitClient: bulkClientId(0) },
  { kind: "chained", batch: 10, othersFilled: true, annualLimitClient: bulkClientId(0) },
  { kind: "tangled", batch: 10, othersFilled: true, annualLimitClient: bulkClientId(0) },
  // 여러 대상자를 다른 날 맡는 인력 — 묶음 사이 앞뒤는 없고, 인력이 겹치는 대상자를 먼저 고르는 순서가 원래 순서와 많이 다르다.
  { kind: "spread3", batch: 10, othersFilled: true, annualLimitClient: bulkClientId(0) },
];

describe("일괄 저장 — 날짜순과 대상자 묶음순이 같은 결과", () => {
  it.each(SCENARIOS)("$kind 대상자 $batch명: 다 통과하는 묶음은 근무 문서가 같고, 실패가 섞이면 항목마다 같은 판정·멈춘 코드도 판정대로", async (scenario) => {
    const random = seeded(scenario.batch * 1000 + scenario.kind.length);
    const codes = new Set<string>();
    let reorderedRounds = 0;
    let reorderedCleanRounds = 0;
    for (let round = 0; round < 4; round += 1) {
      seedScenario(scenario);
      const raw = perturbedPlan(random, scenario);
      const grouped = groupedChunkOrder(raw);
      if (grouped.some((item, index) => item !== raw[index])) reorderedRounds += 1;

      // 실패가 섞인 묶음 — 항목마다 판정이 같고, 멈춘 코드는 그 순서에서 처음 실패하는 항목의 판정.
      const before = judgeInOrder(raw);
      const after = judgeInOrder(grouped);
      for (const item of raw) expect(after.get(item), JSON.stringify(item)).toBe(before.get(item));
      before.forEach((verdict) => { if (verdict !== "ok") codes.add(verdict); });
      const firstFailure = (items: BulkShift[]) => items.map((item) => before.get(item)!).find((verdict) => verdict !== "ok") ?? null;
      expect(await sendInChunks(raw)).toBe(firstFailure(raw));
      seedScenario(scenario);
      expect(await sendInChunks(grouped)).toBe(firstFailure(grouped));

      // 다 통과하는 묶음 — 둘 다 끝까지 저장되고 근무 문서(형제 가산 재배분 포함)가 같다.
      const clean = raw.filter((item) => before.get(item) === "ok");
      if (groupedChunkOrder(clean).some((item, index) => item !== clean[index])) reorderedCleanRounds += 1;
      seedScenario(scenario);
      expect(await sendInChunks(clean)).toBeNull();
      const dateOrderDocs = scheduleDocs();
      seedScenario(scenario);
      expect(await sendInChunks(groupedChunkOrder(clean))).toBeNull();
      expect(scheduleDocs()).toEqual(dateOrderDocs);
      expect(dateOrderDocs.created).toHaveLength(clean.length);
    }
    // 실제로 순서를 바꾼 묶음(서로 얽힌 tangled는 바꿀 수 없다 — 그대로 보낸다)과 여러 실패 코드가 있어야 의미가 있다.
    if (scenario.kind === "tangled") {
      expect([reorderedRounds, reorderedCleanRounds]).toEqual([0, 0]);
    } else {
      expect(reorderedCleanRounds).toBe(4);
      expect(reorderedRounds).toBeGreaterThan(0);
    }
    expect([...codes].sort()).toEqual(["annual-limit-exceeded", "daily-limit-exceeded", "invalid-assignment", "schedule-overlap"]);
  }, 120_000);
});
