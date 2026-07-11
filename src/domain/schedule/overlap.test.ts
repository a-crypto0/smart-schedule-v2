import { describe, expect, it } from "vitest";
import { checkClientOverlap, checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";

const overnightSlot: TimeSlot = {
  id: "schedule-overnight",
  date: "2026-06-01",
  startTime: "22:00",
  endTime: "06:00",
  isOvernightEnd: true,
  workerId: "worker-1",
  clientId: "client-1",
  service: "활동지원",
};

const nextMorningSlot: TimeSlot = {
  date: "2026-06-02",
  startTime: "05:00",
  endTime: "07:00",
  workerId: "worker-1",
  clientId: "client-1",
  service: "활동지원",
};

describe("overnight overlaps", () => {
  it("blocks a worker shift that intersects the prior overnight shift", () => {
    expect(checkWorkerOverlap(nextMorningSlot, [overnightSlot]).hasOverlap).toBe(true);
  });

  it("blocks a client shift that intersects the prior overnight shift", () => {
    expect(checkClientOverlap(nextMorningSlot, [overnightSlot]).hasOverlap).toBe(true);
  });
});

// ── 서비스 조합 매트릭스 ─────────────────────────────────────────────────────
// isOverlapAllowed(비공개)와 LTC 내부 차단 규칙을 checkClientOverlap로 검증한다.
// 시간이 겹치는 같은 대상자의 두 근무에서, 서비스 조합만 바꿔가며 판정을 고정한다.

function slotWith(service: string, id: string, workerId = "worker-1"): TimeSlot {
  return {
    id,
    date: "2026-06-10",
    startTime: "10:00",
    endTime: "12:00",
    workerId,
    clientId: "client-1",
    service,
  };
}

describe("client overlap service matrix", () => {
  const allowedPairs: Array<[string, string]> = [
    ["시니어", "활동지원"],
    ["시니어", "방문요양"],
    ["시니어", "돌봄코치"],
    ["시니어", "자부담"],
  ];
  const blockedPairs: Array<[string, string]> = [
    ["시니어", "주간활동"],
    ["시니어", "데이케어"],
    ["방문요양", "방문목욕"],
    ["방문요양", "데이케어"],
    ["방문목욕", "데이케어"],
    ["활동지원", "자부담"],
    ["활동지원", "활동지원"],
    ["주간활동", "활동지원"],
  ];

  it.each(allowedPairs)("allows %s ↔ %s to coexist", (a, b) => {
    // 다른 인력이 수행하는 겹침 — 대상자 기준 조합 허용 여부만 판정
    expect(checkClientOverlap(slotWith(a, "new"), [slotWith(b, "exist", "worker-2")]).hasOverlap).toBe(false);
    expect(checkClientOverlap(slotWith(b, "new"), [slotWith(a, "exist", "worker-2")]).hasOverlap).toBe(false);
  });

  it.each(blockedPairs)("blocks %s ↔ %s", (a, b) => {
    expect(checkClientOverlap(slotWith(a, "new"), [slotWith(b, "exist", "worker-2")]).hasOverlap).toBe(true);
    expect(checkClientOverlap(slotWith(b, "new"), [slotWith(a, "exist", "worker-2")]).hasOverlap).toBe(true);
  });

  it("ignores non-overlapping times, other clients, and self on edit", () => {
    const later: TimeSlot = { ...slotWith("활동지원", "later"), startTime: "12:00", endTime: "14:00" };
    expect(checkClientOverlap(later, [slotWith("활동지원", "exist")]).hasOverlap).toBe(false);

    const otherClient: TimeSlot = { ...slotWith("활동지원", "other"), clientId: "client-2" };
    expect(checkClientOverlap(otherClient, [slotWith("활동지원", "exist")]).hasOverlap).toBe(false);

    // 수정 시 자기 자신(id 동일)은 충돌로 치지 않는다
    expect(checkClientOverlap(slotWith("활동지원", "same-id"), [slotWith("활동지원", "same-id")]).hasOverlap).toBe(false);
  });
});
