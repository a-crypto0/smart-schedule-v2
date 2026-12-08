// src/server/schedules/clientMonthWriteThrough.route.test.ts
// 대상자-월 캐시(`reportCaches/clientMonth-*`)의 **동일성 속성 테스트** — 저장·삭제를 무작위로 잇따라 보낸 뒤에도 캐시 빌더
// (`getOrComputeClientMonthSchedules` — by-clients가 쓰는 것)가 돌려주는 근무가 원본 전체에서 다시 고른 것과 **순서까지** 같은가(3-4 3-b ② · 계획 5.5).
//
// 실제 라우트(POST·DELETE /api/schedules)와 실제 캐시 빌더를 같은 가짜 DB(`scheduleRouteFakeDb.ts` — 커밋을 Firestore처럼 반영)에 댄다.
// 세계는 연말·연초(12/29~1/2 — 달·해가 바뀐다)의 대상자 c1~c4·인력 w1~w3·w6·공백이고, 요청은 새 근무·수정(대상자·날짜·인력 바꾸기 포함)·
// 삭제·2인 지원·자정 넘김(12/31 → 1/1)·같은 근무자 같은 날 활동지원/자부담(형제 가산 재배분)·담당 밖 사회복지사(거부)를 고루 낸다.
// 요청 사이에는 화면이 캐시를 데우거나(빌더 호출), 캐시 문서가 사라지거나, 다른 쓰기(마이그레이션 등)가 게이트를 올린다.
// 요청 뒤에 대상자 4명 × 두 달(12월·1월) 캐시마다:
//  - 빌더 결과 = 원본에서 바로 고른 대상자의 그 달 ±1일(Firestore 순서 — 날짜 → 문서 id),
//  - 캐시가 게이트와 맞으면(빌더가 그대로 돌려줄 캐시) 그 문서 = 빌더가 지금 새로 계산해 쓰는 문서(`computedAt`만 다르다).
// 그리고 write-through(3-4 3-b ②)의 약속 — 옛 코드(무효화만)에서는 첫째가 실패한다:
//  - 요청 전에 맞던 캐시가 이 요청의 후보(저장·삭제하는 근무와 수정 전 문서의 대상자-월)면 요청 뒤에도 맞다(다음 요청이 히트),
//  - 요청 전에 낡은 캐시(다른 쓰기가 게이트를 올림 · 문서 없음)는 요청 뒤에도 맞지 않다 — 낡은 캐시에 덧대어 맞는 척하지 않는다,
//  - 거부된 요청은 캐시를 바꾸지 않는다.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { DELETE, POST } from "@/server/routes/schedules";
import { getAdminDb } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import {
  DAYS,
  SLOTS,
  pick,
  randomShift,
  routeFake,
  seedSchedule,
  seedWorld,
  seeded,
  type ShiftShape,
} from "@/server/schedules/scheduleRouteFakeDb";
import { getMonthRange, shiftDate } from "@/domain/shared/dateHelpers";
import type { Firestore } from "@/server/firebase/firestore";
import type { Schedule } from "@/types";

const db = () => getAdminDb() as unknown as Firestore;

const CLIENTS = ["c1", "c2", "c3", "c4"];
const MONTHS: Array<[number, number]> = [[2026, 12], [2027, 1]];

const SHAPE: ShiftShape = {
  clients: ["c1", "c1", "c2", "c2", "c3", "c4"],
  workers: ["w1", "w1", "w2", "w2", "w3", "w6", "vacant"],
  services: ["활동지원", "활동지원", "활동지원", "자부담", "자부담", "돌봄코치", "데이케어", "시니어"],
  days: DAYS,
  slots: SLOTS,
  pair: 0.3,
};

/** 같은 근무자·같은 날 활동지원/자부담(신정·야간 가산) — 가산 일 4h 캡을 나눠 써 저장·삭제가 다른 대상자의 형제 가산을 바꾼다. */
const SIBLING_SHAPE: ShiftShape = {
  clients: ["c1", "c2", "c4"],
  workers: ["w1", "w1", "w2"],
  services: ["활동지원", "활동지원", "자부담"],
  days: ["2026-12-31", "2027-01-01"],
  slots: [["07:00", "11:00", false], ["12:00", "17:00", false], ["18:00", "21:00", false], ["21:00", "23:30", false], ["23:00", "05:00", true]],
  pair: 0.1,
};

const pad2 = (value: number) => String(value).padStart(2, "0");
const cacheId = (clientId: string, year: number, month: number) => `clientMonth-${clientId}-${year}-${pad2(month)}`;
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 원본에서 바로 고른 대상자의 그 달 ±1일 — 캐시 빌더 조회와 같은 조건, Firestore 순서(날짜 → 문서 id). */
function recomputed(clientId: string, year: number, month: number): Schedule[] {
  const { from, to } = getMonthRange(year, month);
  const [low, high] = [shiftDate(from, -1), shiftDate(to, 1)];
  return [...routeFake.docs]
    .filter(([path, data]) => path.startsWith("schedules/") && data.clientId === clientId
      && String(data.date) >= low && String(data.date) <= high)
    .map(([path, data]) => ({ id: path.slice("schedules/".length), ...data }) as Schedule)
    .sort((a, b) => order(a.date, b.date) || order(a.id, b.id));
}

/** 그 캐시의 게이트(전월·당월·익월) 지금 값 — 빌더가 견주는 것과 같다(없으면 0). */
function gateVersions(clientId: string, year: number, month: number): Record<string, number> {
  const { from, to } = getMonthRange(year, month);
  const months = [...new Set([shiftDate(from, -1), from, shiftDate(to, 1)].map((date) => date.slice(0, 7)))];
  return Object.fromEntries(months.map((key) => {
    const id = `schedulesClient-${clientId}-${key}`;
    const version = routeFake.docs.get(`reportSources/${id}`)?.version;
    return [id, typeof version === "number" ? version : 0];
  }));
}

function isFresh(clientId: string, year: number, month: number): boolean {
  const cached = routeFake.docs.get(`reportCaches/${cacheId(clientId, year, month)}`);
  if (!cached || !Array.isArray(cached.schedules) || cached.schemaVersion !== 1) return false;
  const stamped = (cached.sourceVersions ?? {}) as Record<string, unknown>;
  const current = gateVersions(clientId, year, month);
  return Object.keys(stamped).length === Object.keys(current).length && Object.keys(current).every((key) => stamped[key] === current[key]);
}

/** 다른 쓰기(마이그레이션·옛 코드)가 게이트만 올린다 — 그 캐시는 이제 낡았다. */
function bumpGateElsewhere(random: () => number, clientId: string, year: number, month: number) {
  const id = pick(random, Object.keys(gateVersions(clientId, year, month)));
  const current = routeFake.docs.get(`reportSources/${id}`)?.version;
  routeFake.docs.set(`reportSources/${id}`, { version: (typeof current === "number" ? current : 0) + 1, updatedAt: "elsewhere" });
}

async function send(method: "POST" | "DELETE", body: unknown, editor: "admin" | "staff") {
  const handler = method === "POST" ? POST : DELETE;
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method,
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { status: response.status, body: await response.json() as { error?: string } };
}

const scheduleIds = () => [...routeFake.docs.keys()].filter((path) => path.startsWith("schedules/")).map((path) => path.slice(10));

/** 근무의 (대상자, 시작일의 달) 키 — 게이트 키·write-through 후보와 같은 규칙. */
const keyOf = (schedule: { clientId?: unknown; date?: unknown }) => `${schedule.clientId}-${String(schedule.date).slice(0, 7)}`;

/**
 * 무작위 요청 1건 — 저장(새 근무·수정 1~3건) 또는 삭제(1~2건). 수정이 대상자·달을 바꿨는지와 write-through 후보 대상자-월
 * (저장·삭제하는 근무와 수정 전 문서)을 함께 돌려준다.
 */
async function randomRequest(random: () => number) {
  const editor = random() < 0.2 ? "staff" as const : "admin" as const;
  const ids = scheduleIds();
  if (ids.length > 0 && random() < 0.35) {
    const picked = [...new Set(Array.from({ length: 1 + Math.floor(random() * 2) }, () => pick(random, ids)))];
    const candidates = new Set(picked.map((id) => keyOf(routeFake.docs.get(`schedules/${id}`)!)));
    return { method: "DELETE" as const, moves: [] as string[], candidates, ...(await send("DELETE", { ids: picked }, editor)) };
  }
  const editable = [...ids];
  const moves: string[] = [];
  const candidates = new Set<string>();
  const items = Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
    const shift = { note: "", ...randomShift(random, pick(random, [SHAPE, SIBLING_SHAPE])) };
    candidates.add(keyOf(shift));
    if (editable.length === 0 || random() >= 0.4) return shift;
    const id = editable.splice(Math.floor(random() * editable.length), 1)[0];
    const before = routeFake.docs.get(`schedules/${id}`)!;
    candidates.add(keyOf(before));
    if (before.clientId !== shift.clientId) moves.push("client");
    if (String(before.date).slice(0, 7) !== shift.date.slice(0, 7)) moves.push("month");
    return { ...shift, id };
  });
  return { method: "POST" as const, moves, candidates, ...(await send("POST", { items }, editor)) };
}

const watchedCaches = () => CLIENTS.flatMap((clientId) => MONTHS.map(([year, month]) => [clientId, year, month] as const));

/** 요청 사이 화면·다른 쓰기 — 캐시마다 데우기(빌더 호출) · 그대로 두기 · 캐시 문서 사라짐 · 게이트만 올라감. */
async function between(random: () => number) {
  for (const clientId of CLIENTS) {
    for (const [year, month] of MONTHS) {
      const roll = random();
      if (roll < 0.55) await getOrComputeClientMonthSchedules(db(), clientId, year, month, false);
      else if (roll < 0.62) routeFake.docs.delete(`reportCaches/${cacheId(clientId, year, month)}`);
      else if (roll < 0.68) bumpGateElsewhere(random, clientId, year, month);
    }
  }
}

interface Tally {
  requests: Record<string, number>;
  /** 요청 전에 맞던 후보 캐시가 요청 뒤에도 맞은 수(write-through) · 요청 전에 낡았던 캐시를 본 수. */
  writeThrough: { kept: number; staleSeen: number };
  /** 성공한 요청의 갈래 — 형제 가산 재배분(update) · 수정이 대상자를 바꿈 · 달을 바꿈 · 자정 넘김 · 2인 지원. */
  shapes: Record<string, number>;
  checks: number;
  freshChecks: number;
}

/** 요청 뒤 — 캐시마다 빌더 결과 = 원본, 맞는 캐시 문서 = 빌더가 새로 쓰는 문서. */
async function verifyCaches(tally: Tally) {
  for (const clientId of CLIENTS) {
    for (const [year, month] of MONTHS) {
      const id = `reportCaches/${cacheId(clientId, year, month)}`;
      const fresh = isFresh(clientId, year, month);
      const stored = routeFake.docs.get(id);
      const served = await getOrComputeClientMonthSchedules(db(), clientId, year, month, false);
      expect(served, `${clientId} ${year}-${month}`).toEqual(recomputed(clientId, year, month));
      tally.checks += 1;
      if (!fresh) continue;
      tally.freshChecks += 1;
      await getOrComputeClientMonthSchedules(db(), clientId, year, month, true);
      expect({ ...stored, computedAt: "-" }, `${clientId} ${year}-${month} 문서`).toEqual({ ...routeFake.docs.get(id), computedAt: "-" });
    }
  }
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

describe("대상자-월 캐시 — 무작위 저장·삭제 뒤 빌더 결과 = 원본 전체에서 다시 고른 것", () => {
  it("시드 고정 150판 × 요청 6건 — 수정 전 문서·형제 재배분·달 이동·자정 넘김·2인 지원·대상자 바꾸기 포함", async () => {
    const random = seeded(20261119);
    const tally: Tally = { requests: {}, writeThrough: { kept: 0, staleSeen: 0 }, shapes: {}, checks: 0, freshChecks: 0 };
    const count = (shape: string) => { tally.shapes[shape] = (tally.shapes[shape] ?? 0) + 1; };
    for (let round = 0; round < 150; round += 1) {
      seedWorld();
      routeFake.applyCommits = true;
      Array.from({ length: 3 + Math.floor(random() * 6) }, (_, index) => {
        const shift = randomShift(random, pick(random, [SHAPE, SIBLING_SHAPE]));
        seedSchedule(`e${index}`, shift);
      });
      for (let step = 0; step < 6; step += 1) {
        await between(random);
        const freshBefore = watchedCaches().map(([clientId, year, month]) => ({ clientId, year, month, fresh: isFresh(clientId, year, month) }));
        const result = await randomRequest(random);
        for (const { clientId, year, month, fresh } of freshBefore) {
          const label = `${result.method} ${result.status} ${clientId} ${year}-${month}`;
          const freshAfter = isFresh(clientId, year, month);
          if (!fresh) {
            tally.writeThrough.staleSeen += 1;
            expect(freshAfter, `낡은 캐시를 고쳐 썼다 — ${label}`).toBe(false);
          } else if (result.status !== 200) {
            expect(freshAfter, `거부된 요청이 캐시를 바꿨다 — ${label}`).toBe(true);
          } else if (result.candidates.has(`${clientId}-${year}-${pad2(month)}`)) {
            expect(freshAfter, `후보 캐시를 고쳐 쓰지 않았다 — ${label}`).toBe(true);
            tally.writeThrough.kept += 1;
          }
        }
        const label = `${result.method} ${result.status === 200 ? "ok" : result.body.error}`;
        tally.requests[label] = (tally.requests[label] ?? 0) + 1;
        if (result.status === 200) {
          result.moves.forEach(count);
          const written = routeFake.committed.filter((write) => write.path.startsWith("schedules/"));
          if (written.some((write) => write.kind === "update")) count("siblings");
          if (written.some((write) => write.data?.isOvernightEnd === true)) count("overnight");
          if (written.some((write) => write.data?.pairSupport === true)) count("pair");
        }
        routeFake.committed.length = 0;
        await verifyCaches(tally);
      }
    }
    // 갈래가 고루 나왔는지 — 저장·삭제 성공과 거부가 모두 있어야 이 테스트가 무언가를 본다.
    expect(tally.requests["POST ok"]).toBeGreaterThan(200);
    expect(tally.requests["DELETE ok"]).toBeGreaterThan(100);
    expect(Object.keys(tally.requests).filter((label) => !label.endsWith(" ok")).length).toBeGreaterThan(2);
    for (const shape of ["siblings", "client", "month", "overnight", "pair"]) expect(tally.shapes[shape] ?? 0, shape).toBeGreaterThan(20);
    expect(tally.freshChecks).toBeGreaterThan(1000);
    expect(tally.writeThrough.kept).toBeGreaterThan(300);
    expect(tally.writeThrough.staleSeen).toBeGreaterThan(300);
  }, 120_000);
});
