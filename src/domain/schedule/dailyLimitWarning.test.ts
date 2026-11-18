// src/domain/schedule/dailyLimitWarning.test.ts
import { describe, expect, it } from "vitest";
import type { DailyLimitPeer } from "@/domain/schedule/dailyLimit";
import { checkSoftDailyLimit, describeSoftDailyLimitHits } from "@/domain/schedule/dailyLimitWarning";

const candidate = (over: Partial<DailyLimitPeer> = {}) => ({
  date: "2026-06-01",
  service: "활동지원",
  workerId: "worker-1",
  clientId: "client-1",
  ...over,
});

const peer = (over: Partial<DailyLimitPeer> = {}): DailyLimitPeer => ({
  ...candidate(),
  id: "peer-1",
  hours: 0,
  ...over,
});

describe("checkSoftDailyLimit", () => {
  it("flags 활동지원 over the 12h soft limit", () => {
    const hit = checkSoftDailyLimit(candidate(), 5, [peer({ hours: 8 })]);
    expect(hit).toEqual({ date: "2026-06-01", service: "활동지원", limitHours: 12, totalHours: 13 });
  });

  it("stays silent exactly at the limit", () => {
    expect(checkSoftDailyLimit(candidate(), 4, [peer({ hours: 8 })])).toBeNull();
  });

  it("ignores 시니어 — that limit is hard and the caller already blocks it", () => {
    // 시니어 3h를 크게 넘겨도 여기서는 경고를 만들지 않는다(차단이 이미 일어난다).
    const hit = checkSoftDailyLimit(
      candidate({ service: "시니어" }),
      5,
      [peer({ service: "시니어", hours: 3 })],
    );
    expect(hit).toBeNull();
  });

  it("ignores services without a daily limit", () => {
    expect(checkSoftDailyLimit(candidate({ service: "돌봄코치" }), 20, [])).toBeNull();
  });

  it("skips 공백(미배정) shifts — the server and the modal skip them too", () => {
    const hit = checkSoftDailyLimit(
      candidate({ workerId: "vacant" }),
      5,
      [peer({ workerId: "vacant", hours: 8 })],
    );
    expect(hit).toBeNull();
  });

  it("sums 방문형 per worker, not per client", () => {
    // 방문요양 8h 한도. 같은 근무자가 다른 대상자를 봐도 합산된다.
    const hit = checkSoftDailyLimit(
      candidate({ service: "방문요양" }),
      5,
      [peer({ service: "방문요양", clientId: "client-2", hours: 5 })],
    );
    expect(hit).toMatchObject({ limitHours: 8, totalHours: 10 });
  });

  it("sums 기관형(데이케어) per client, not per worker", () => {
    // 한 인력이 여러 이용자를 동시에 담당하므로 근무자로 세면 남의 이용시간까지 더해진다.
    const otherClient = checkSoftDailyLimit(
      candidate({ service: "데이케어" }),
      5,
      [peer({ service: "데이케어", clientId: "client-2", workerId: "worker-1", hours: 5 })],
    );
    expect(otherClient).toBeNull();

    const sameClient = checkSoftDailyLimit(
      candidate({ service: "데이케어" }),
      5,
      [peer({ service: "데이케어", clientId: "client-1", workerId: "worker-9", hours: 5 })],
    );
    expect(sameClient).toMatchObject({ limitHours: 8, totalHours: 10 });
  });

  it("excludes the shift being edited", () => {
    const peers = [peer({ id: "editing", hours: 8 })];
    expect(checkSoftDailyLimit(candidate(), 5, peers, "editing")).toBeNull();
    expect(checkSoftDailyLimit(candidate(), 5, peers)).not.toBeNull();
  });

  it("counts peers with no stored hours as 0", () => {
    expect(checkSoftDailyLimit(candidate(), 5, [peer({ hours: undefined })])).toBeNull();
  });
});

describe("describeSoftDailyLimitHits", () => {
  it("groups by service and limit", () => {
    const text = describeSoftDailyLimitHits([
      { date: "2026-06-01", service: "활동지원", limitHours: 12, totalHours: 13 },
      { date: "2026-06-02", service: "활동지원", limitHours: 12, totalHours: 14 },
      { date: "2026-06-03", service: "방문요양", limitHours: 8, totalHours: 9 },
    ]);
    expect(text).toBe("활동지원 12시간 초과 2건 · 방문요양 8시간 초과 1건");
  });

  it("is empty when nothing exceeded", () => {
    expect(describeSoftDailyLimitHits([])).toBe("");
  });
});
