// src/services/client-month-cache.test.ts
// 달력 대상자-월 IndexedDB 캐시의 보관 정책(A4-006·B5-009).
// "최대 24시간"은 읽을 때 무시하는 기준일 뿐이라 만료 항목이 300건 상한에 밀릴 때까지 디스크에 남았고,
// 로그아웃해도(공유 PC 정책이 아니면) 그 사람의 근무 문서·메모가 그대로 남았다.
//
// 이 파일은 node 환경이라 IndexedDB가 없다 — 모듈이 쓰는 만큼만 흉내 낸 메모리 구현(`fakeClientMonthIndexedDb`)을 끼운다.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CLIENT_MONTH_CACHE_MAX_AGE_MS,
  clearClientMonthCache,
  readCachedClientMonths,
  writeCachedClientMonth,
} from "./client-month-cache";
import { installFakeClientMonthIndexedDb } from "./fakeClientMonthIndexedDb";

let disk: ReturnType<typeof installFakeClientMonthIndexedDb>;

beforeAll(() => {
  disk = installFakeClientMonthIndexedDb();
});

const T0 = Date.parse("2026-11-01T09:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const month = "2026-11";
const value = (stamp: string) => ({ stamp, schedules: [] });
const storedKeys = () => disk.storedKeys();

beforeEach(async () => {
  await clearClientMonthCache({ persistent: true });
  disk.rows.clear();
});

describe("client-month-cache — 만료 항목은 지운다", () => {
  it("읽을 때 24시간이 지난 항목을 쓰지 않을 뿐 아니라 디스크에서 지운다", async () => {
    await writeCachedClientMonth("u1", "old", month, value("a"), T0);
    await writeCachedClientMonth("u1", "fresh", month, value("b"), T0 + 23 * HOUR);
    expect(storedKeys()).toEqual(["u1:fresh:2026-11", "u1:old:2026-11"]);

    const now = T0 + CLIENT_MONTH_CACHE_MAX_AGE_MS + 1;
    const found = await readCachedClientMonths("u1", month, ["old", "fresh"], now);
    expect([...found.keys()]).toEqual(["fresh"]);
    expect(storedKeys()).toEqual(["u1:fresh:2026-11"]);
  });

  it("다른 사람·다른 달의 만료 항목도 읽기·쓰기 때 함께 지운다(대상자명·메모가 남지 않게)", async () => {
    await writeCachedClientMonth("u2", "c9", "2026-09", value("x"), T0);
    await writeCachedClientMonth("u1", "c1", month, value("y"), T0 + 25 * HOUR);
    expect(storedKeys()).toEqual(["u1:c1:2026-11"]);
  });

  it("24시간 안의 항목은 그대로 둔다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    const found = await readCachedClientMonths("u1", month, ["c1"], T0 + CLIENT_MONTH_CACHE_MAX_AGE_MS - 1);
    expect(found.get("c1")?.stamp).toBe("a");
    expect(storedKeys()).toEqual(["u1:c1:2026-11"]);
  });
});

describe("client-month-cache — 로그아웃", () => {
  it("공유 PC 정책이 아니어도 로그아웃한 사람(uid)의 항목은 디스크에서 지운다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    await writeCachedClientMonth("u1", "c2", "2026-10", value("b"), T0);
    await writeCachedClientMonth("u2", "c1", month, value("c"), T0);

    await clearClientMonthCache({ uid: "u1" });

    expect(storedKeys()).toEqual(["u2:c1:2026-11"]);
    expect((await readCachedClientMonths("u1", month, ["c1"], T0 + HOUR)).size).toBe(0);
  });

  it("uid가 없으면(이미 세션이 없는 경우) 메모리만 비우고 디스크는 정책을 따른다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    await clearClientMonthCache();
    expect(storedKeys()).toEqual(["u1:c1:2026-11"]);
  });

  it("공유 PC 정책이면 모든 사람의 항목을 비운다", async () => {
    await writeCachedClientMonth("u1", "c1", month, value("a"), T0);
    await writeCachedClientMonth("u2", "c1", month, value("b"), T0);
    await clearClientMonthCache({ uid: "u1", persistent: true });
    expect(storedKeys()).toEqual([]);
  });
});
