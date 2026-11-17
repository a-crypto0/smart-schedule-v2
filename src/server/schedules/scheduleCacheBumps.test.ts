// src/server/schedules/scheduleCacheBumps.test.ts
// 근무 캐시 무효화(조직 월 게이트·근무자/대상자 월 게이트·달력 신호)의 지문과 쓰기 수.
//
// B1 2-B(A3-040)에서 POST·DELETE·마이그레이션이 따로 조립하던 무효화를 한 계획으로 모으기 **전에**
// 라우트의 인라인 조립(`queueScheduleMonthGateBumps` → 근무자·대상자 `queueReportSourceBumps` → `queueScheduleVersionBumps`)으로
// 이 해시를 쟀다. 모은 뒤에도 같은 문서에 같은 값을 써야 한다(트랜잭션 안의 쓰기 순서는 결과에 영향이 없어 경로순으로 정렬해 비교한다).
import { describe, expect, it } from "vitest";
import type { Firestore, Transaction } from "@/server/firebase/firestore";
import {
  planScheduleCacheBumps,
  queueScheduleCacheBumps,
  scheduleCacheBumpWrites,
} from "@/server/schedules/scheduleCacheBumps";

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

/** JSON 길이 + FNV-1a 32비트. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash.toString(16).padStart(8, "0")}`;
}

const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];

interface Write { path: string; data: string; options: string }

/** `set(ref, data, options)`만 받는 가짜 writer·db — FieldValue는 클래스 이름과 값으로 적는다. */
function fakeWriter() {
  const writes: Write[] = [];
  const serialize = (value: unknown) => JSON.stringify(value, (_key, item) => (
    item && typeof item === "object" && /Transform$/.test(item.constructor?.name ?? "")
      ? `${item.constructor.name}(${(item as { operand?: number }).operand ?? ""})`
      : item
  ));
  const writer = {
    set: (ref: { path: string }, data: unknown, options?: unknown) => {
      writes.push({ path: ref.path, data: serialize(data), options: serialize(options ?? null) });
    },
  };
  const db = { collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}` }) }) };
  return { writer: writer as unknown as Transaction, db: db as unknown as Firestore, writes };
}

const DATES = ["2025-12-31", "2026-01-01", "2026-01-15", "2026-06-30", "2026-07-01", "2026-07-02"];

/** 저장·삭제가 넘기는 근무 축(저장 항목·수정 전 문서·형제). 축이 빈 행도 섞는다(대상자 없는 달 = 맵을 올리지 않음). */
function randomSources(random: () => number) {
  return Array.from({ length: Math.floor(random() * 8) }, () => ({
    clientId: random() < 0.1 ? "" : pick(random, ["c1", "c2", "c3"]),
    workerId: random() < 0.1 ? "" : pick(random, ["w1", "w2", "vacant"]),
    date: random() < 0.05 ? "" : pick(random, DATES),
  }));
}

const byPath = (a: Write, b: Write) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

describe("근무 캐시 무효화 지문 — 한 계획으로 모으기 전후 같은 쓰기(B1 2-B)", () => {
  it("저장·삭제 경로 — 게이트·근무자·대상자·신호", () => {
    const random = seeded(97);
    const rows = Array.from({ length: 300 }, () => {
      const { writer, db, writes } = fakeWriter();
      queueScheduleCacheBumps(writer, db, planScheduleCacheBumps(randomSources(random)).bumps, "2026-11-17T00:00:00.000Z");
      return [...writes].sort(byPath);
    });
    expect(rows.some((writes) => writes.some((write) => write.data.includes("trackedVersion")))).toBe(true);
    expect(fingerprint(rows)).toBe("597353:a528886c");
  });

  it("계획의 쓰기 수 = 실제 쓰기 수 — 커밋 전 상한 검사가 이 값을 더한다(A3-022)", () => {
    const random = seeded(103);
    for (let index = 0; index < 500; index += 1) {
      const { writer, db, writes } = fakeWriter();
      const plan = planScheduleCacheBumps(randomSources(random), random() < 0.2 ? [{ kind: "clientNames", key: "all" }] : []);
      queueScheduleCacheBumps(writer, db, plan.bumps, "now");
      expect(writes).toHaveLength(scheduleCacheBumpWrites(plan.bumps));
      // 같은 문서를 두 번 쓰지 않는다 — 두 번 쓰면 수가 맞아도 증가가 겹친다.
      expect(new Set(writes.map((write) => write.path)).size).toBe(writes.length);
    }
  });

  it("조직 월 게이트를 올리는 달 = 응답의 affectedMonths — 형제의 다른 달 포함, 처음 나온 순", () => {
    const plan = planScheduleCacheBumps([
      { clientId: "c1", workerId: "w1", date: "2026-01-01" },
      { clientId: "c1", workerId: "w1", date: "2026-01-02" },
      { clientId: "c1", workerId: "w1", date: "2025-12-31" },
    ]);
    expect(plan.months).toEqual(["2026-01", "2025-12"]);
    expect(plan.bumps.filter((bump) => bump.kind === "orgMonth")).toHaveLength(2);
  });
});
