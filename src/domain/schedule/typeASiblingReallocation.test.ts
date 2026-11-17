// src/domain/schedule/typeASiblingReallocation.test.ts
// 형제 가산 재배분의 지문(golden) — 저장(POST)·삭제(DELETE) 두 경로가 하는 재배분을 시드 고정 무작위 근무로 고정한다.
//
// B1 2-B(A3-040)에서 두 라우트에 따로 있던 "풀·구성원 나누기 → 배분 → 달라진 형제 고르기"를 한 함수로 모으기 **전에**
// 라우트의 인라인 조립으로 이 해시를 쟀다. 모은 뒤에도 같은 값이어야 "두 경로의 동작이 그대로"가 사실이다.
// 재배분 규칙을 의도해서 바꾸면 읽을 수 있는 단위 테스트로 먼저 고정하고 새 지문으로 바꾼다.
import { describe, expect, it } from "vitest";
import {
  allocateTypeADayBonusMinutes,
  collectTypeAGroupKeys,
  diffTypeASiblingBonusHours,
  typeAReallocationSet,
} from "@/domain/schedule/typeABonusAllocation";
import { VACANT_WORKER_ID } from "@/domain/schedule/vacantWorker";
import type { Schedule } from "@/types";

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
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const DATES = ["2026-06-09", "2026-06-10", "2026-06-11", "2026-06-12", "2026-06-13", "2026-06-30", "2026-07-01"];
const SERVICES = ["활동지원", "활동지원", "자부담", "자부담", "돌봄코치", "데이케어"];
const WORKERS = ["w1", "w1", "w2", "w3", VACANT_WORKER_ID];

function randomSchedule(random: () => number, index: number): Schedule {
  const start = Math.floor(random() * 48) * 30;
  const isOvernightEnd = random() < 0.35;
  const end = isOvernightEnd ? Math.floor(random() * 16) * 30 : Math.min(1439, start + 30 + Math.floor(random() * 16) * 30);
  const bonus = random() < 0.5 ? Math.floor(random() * 9) / 2 : undefined;
  return {
    id: `s${String(index).padStart(3, "0")}`,
    date: pick(random, DATES),
    clientId: pick(random, ["c1", "c2", "c3"]),
    clientName: "대상자",
    service: pick(random, SERVICES),
    workerId: pick(random, WORKERS),
    workerName: "인력",
    startTime: hhmm(start),
    endTime: hhmm(end),
    hours: 1,
    ...(bonus !== undefined && { bonusHours: bonus }),
    ...(isOvernightEnd && { isOvernightEnd: true }),
    ...(random() < 0.4 && { splitBonusAtMidnight: true }),
    note: "",
    createdBy: "u", updatedBy: "u", createdAt: "", updatedAt: "",
  };
}

function randomCase(random: () => number) {
  const schedules = Array.from({ length: 2 + Math.floor(random() * 9) }, (_, index) => randomSchedule(random, index));
  const holidays = new Set(DATES.filter(() => random() < 0.25));
  const touched = schedules.filter(() => random() < 0.4);
  return { schedules, holidays, touched };
}

/** 저장 경로(POST)의 조립 — 계획한 근무 전체가 풀, 저장 항목은 형제 갱신에서 뺀다(그 값은 배분에서 직접 꺼낸다). */
function postReallocation(planned: Schedule[], groupKeys: Set<string>, holidays: Set<string>, pendingIds: Set<string>) {
  const { pool, members } = typeAReallocationSet(planned, groupKeys);
  const allocation = allocateTypeADayBonusMinutes(pool, holidays);
  return { allocation, siblingUpdates: diffTypeASiblingBonusHours(members, allocation, pendingIds) };
}

/** 삭제 경로(DELETE)의 조립 — 지운 근무를 뺀 풀, 빼는 id 없음. */
function deleteReallocation(remaining: Schedule[], groupKeys: Set<string>, holidays: Set<string>) {
  const { pool, members } = typeAReallocationSet(remaining, groupKeys);
  return { siblingUpdates: diffTypeASiblingBonusHours(members, allocateTypeADayBonusMinutes(pool, holidays), new Set()) };
}

const summarize = (updates: Array<{ schedule: Schedule; bonusHours: number }>) =>
  updates.map(({ schedule, bonusHours }) => [schedule.id, bonusHours]);

describe("형제 가산 재배분 지문 — 저장·삭제 두 경로(B1 2-B)", () => {
  it("코퍼스가 경계를 밟는다(형제 갱신이 실제로 나오고, 공백·다른 서비스가 섞인다)", () => {
    const random = seeded(73);
    let postSiblingCases = 0;
    let deleteSiblingCases = 0;
    let vacantRows = 0;
    for (let index = 0; index < 400; index += 1) {
      const { schedules, holidays, touched } = randomCase(random);
      vacantRows += schedules.filter((schedule) => schedule.workerId === VACANT_WORKER_ID).length;
      const touchedIds = new Set(touched.map((schedule) => schedule.id));
      const groupKeys = collectTypeAGroupKeys(touched);
      if (postReallocation(schedules, groupKeys, holidays, touchedIds).siblingUpdates.length > 0) postSiblingCases += 1;
      const remaining = schedules.filter((schedule) => !touchedIds.has(schedule.id));
      if (deleteReallocation(remaining, groupKeys, holidays).siblingUpdates.length > 0) deleteSiblingCases += 1;
    }
    expect(postSiblingCases).toBeGreaterThan(30);
    expect(deleteSiblingCases).toBeGreaterThan(30);
    expect(vacantRows).toBeGreaterThan(50);
  });

  it("저장 경로 — 배분(저장 항목의 가산)과 형제 갱신", () => {
    const random = seeded(79);
    const rows = Array.from({ length: 400 }, () => {
      const { schedules, holidays, touched } = randomCase(random);
      const pendingIds = new Set(touched.map((schedule) => schedule.id));
      const { allocation, siblingUpdates } = postReallocation(schedules, collectTypeAGroupKeys(touched), holidays, pendingIds);
      return {
        pending: [...pendingIds].map((id) => [id, allocation.get(id) ?? null]),
        siblings: summarize(siblingUpdates),
      };
    });
    expect(fingerprint(rows)).toBe("24385:c03ba6cf");
  });

  it("삭제 경로 — 지운 근무를 뺀 풀의 형제 갱신", () => {
    const random = seeded(83);
    const rows = Array.from({ length: 400 }, () => {
      const { schedules, holidays, touched } = randomCase(random);
      const deletedIds = new Set(touched.map((schedule) => schedule.id));
      const remaining = schedules.filter((schedule) => !deletedIds.has(schedule.id));
      return summarize(deleteReallocation(remaining, collectTypeAGroupKeys(touched), holidays).siblingUpdates);
    });
    expect(fingerprint(rows)).toBe("1903:a266abe4");
  });
});
