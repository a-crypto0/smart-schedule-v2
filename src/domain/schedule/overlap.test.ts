// src/domain/schedule/overlap.test.ts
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

  // 날짜는 타입에서 필수다(A2-055). 아래 `@ts-expect-error`가 그 약속을 `npx tsc --noEmit`으로 지킨다 —
  // date를 다시 선택으로 내리면 "쓰이지 않는 @ts-expect-error"로 tsc가 실패한다.
  it("날짜 없는 슬롯은 타입 오류다 — 빠뜨리면 전날 밤 근무와의 겹침을 놓친다", () => {
    // @ts-expect-error 날짜(date)가 없는 슬롯은 만들 수 없다
    const undated: TimeSlot = { startTime: "05:00", endTime: "07:00", workerId: "worker-1", clientId: "client-1", service: "활동지원" };
    expect(checkWorkerOverlap(undated, [overnightSlot]).hasOverlap).toBe(false);
    expect(checkWorkerOverlap(nextMorningSlot, [overnightSlot]).hasOverlap).toBe(true);
  });
});

// ── 기관 서비스 동시 담당 ────────────────────────────────────────────────────
// 데이케어·주간활동은 센터에 모인 여러 이용자를 한 인력이 함께 돌본다 —
// 같은 시간에 대상자만 다르면 같은 인력에게 배정할 수 있어야 한다.

describe("facility service concurrency (worker axis)", () => {
  function facilitySlot(service: string, clientId: string, id?: string): TimeSlot {
    return {
      ...(id ? { id } : {}),
      date: "2026-06-10",
      startTime: "09:00",
      endTime: "16:00",
      workerId: "worker-1",
      clientId,
      service,
    };
  }

  it.each(["데이케어", "주간활동"])("allows one worker to cover two clients in %s at the same time", (service) => {
    const existing = facilitySlot(service, "client-1", "exist");
    expect(checkWorkerOverlap(facilitySlot(service, "client-2"), [existing]).hasOverlap).toBe(false);
  });

  it("still blocks the same client's duplicate facility session on the worker axis", () => {
    const existing = facilitySlot("데이케어", "client-1", "exist");
    expect(checkWorkerOverlap(facilitySlot("데이케어", "client-1"), [existing]).hasOverlap).toBe(true);
  });

  it("still blocks a facility session overlapping a visit service or coach shift", () => {
    const visit = { ...facilitySlot("활동지원", "client-1", "exist") };
    expect(checkWorkerOverlap(facilitySlot("데이케어", "client-2"), [visit]).hasOverlap).toBe(true);

    // 주거코치 근무 슬롯은 service 없이 만들어진다 — 겸직 이중배정은 그대로 막힌다.
    const coachShift: TimeSlot = {
      id: "shift-1", date: "2026-06-10", startTime: "09:00", endTime: "16:00",
      workerId: "worker-1", clientId: "house-coach",
    };
    expect(checkWorkerOverlap(facilitySlot("데이케어", "client-2"), [coachShift]).hasOverlap).toBe(true);
  });

  it("does not mix different facility services", () => {
    const dayCare = facilitySlot("데이케어", "client-1", "exist");
    expect(checkWorkerOverlap(facilitySlot("주간활동", "client-2"), [dayCare]).hasOverlap).toBe(true);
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

  it("keeps blocking the same client's overlapping facility sessions", () => {
    // 같은 대상자가 같은 시간에 데이케어를 두 번 이용할 수는 없다
    expect(checkClientOverlap(slotWith("데이케어", "new"), [slotWith("데이케어", "exist")]).hasOverlap).toBe(true);
    expect(checkClientOverlap(slotWith("주간활동", "new"), [slotWith("주간활동", "exist")]).hasOverlap).toBe(true);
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

// ── 2인 동시 지원(예외) ──────────────────────────────────────────────────────
// 같은 대상자·같은 시간에 지원인력 2명. 두 근무 **모두** 체크 + 허용 서비스일 때만 열리고,
// 정원은 2명, 인력 축(그 두 사람은 같은 시간에 다른 대상자 불가)은 그대로다.
// 설계: docs/pair-support-plan-2026-10-27.md §2.3 진리표

describe("pair support (client axis exception)", () => {
  function pair(
    service: string,
    id: string,
    workerId: string,
    options: { pairSupport?: boolean; startTime?: string; endTime?: string; clientId?: string } = {},
  ): TimeSlot {
    return {
      ...slotWith(service, id, workerId),
      ...(options.startTime && { startTime: options.startTime }),
      ...(options.endTime && { endTime: options.endTime }),
      ...(options.clientId && { clientId: options.clientId }),
      ...(options.pairSupport && { pairSupport: true }),
    };
  }

  it("keeps blocking two unmarked 활동지원 shifts — the exception needs a person's check", () => {
    const result = checkClientOverlap(pair("활동지원", "b", "lee"), [pair("활동지원", "a", "kim")]);
    expect(result.hasOverlap).toBe(true);
    // 예외가 있다는 것과 여는 방법을 문구로 알려 준다
    expect(result.message).toContain("2인 동시 지원");
  });

  it("blocks when only one side is marked", () => {
    expect(checkClientOverlap(
      pair("활동지원", "b", "lee", { pairSupport: true }),
      [pair("활동지원", "a", "kim")],
    ).hasOverlap).toBe(true);
    expect(checkClientOverlap(
      pair("활동지원", "b", "lee"),
      [pair("활동지원", "a", "kim", { pairSupport: true })],
    ).hasOverlap).toBe(true);
  });

  it("allows two marked shifts on the same client at the same time", () => {
    expect(checkClientOverlap(
      pair("활동지원", "b", "lee", { pairSupport: true }),
      [pair("활동지원", "a", "kim", { pairSupport: true })],
    )).toEqual({ hasOverlap: false, message: "" });
  });

  it.each([
    ["활동지원", "자부담"],
    ["활동지원", "돌봄코치"],
    ["자부담", "일용근로"],
    ["돌봄코치", "일용근로"],
  ])("lets the 허용 서비스 mix: %s + %s", (a, b) => {
    expect(checkClientOverlap(
      pair(a, "new", "lee", { pairSupport: true }),
      [pair(b, "exist", "kim", { pairSupport: true })],
    ).hasOverlap).toBe(false);
  });

  it.each(["방문요양", "방문목욕", "데이케어", "주간활동"])(
    "never opens for %s, even when both are marked",
    (service) => {
      expect(checkClientOverlap(
        pair("활동지원", "new", "lee", { pairSupport: true }),
        [pair(service, "exist", "kim", { pairSupport: true })],
      ).hasOverlap).toBe(true);
      expect(checkClientOverlap(
        pair(service, "new", "lee", { pairSupport: true }),
        [pair(service, "exist", "kim", { pairSupport: true })],
      ).hasOverlap).toBe(true);
    },
  );

  it("blocks a third marked person at the same instant (capacity 2)", () => {
    const result = checkClientOverlap(
      pair("활동지원", "c", "park", { pairSupport: true }),
      [
        pair("활동지원", "a", "kim", { pairSupport: true }),
        pair("활동지원", "b", "lee", { pairSupport: true }),
      ],
    );
    expect(result.hasOverlap).toBe(true);
    expect(result.reason).toBe("pair-support-full");
  });

  it("allows a hand-over where no instant has more than two people", () => {
    // 김 10–12 · 이 10–11 · 박 11–12 → 10–11은 김·이, 11–12는 김·박
    expect(checkClientOverlap(
      pair("활동지원", "c", "park", { pairSupport: true, startTime: "11:00", endTime: "12:00" }),
      [
        pair("활동지원", "a", "kim", { pairSupport: true }),
        pair("활동지원", "b", "lee", { pairSupport: true, startTime: "10:00", endTime: "11:00" }),
      ],
    ).hasOverlap).toBe(false);
    // 같은 배치를 김의 근무를 다시 저장하는 쪽에서 봐도 통과해야 한다(수정 순서와 무관)
    expect(checkClientOverlap(
      pair("활동지원", "a", "kim", { pairSupport: true }),
      [
        pair("활동지원", "b", "lee", { pairSupport: true, startTime: "10:00", endTime: "11:00" }),
        pair("활동지원", "c", "park", { pairSupport: true, startTime: "11:00", endTime: "12:00" }),
      ],
    ).hasOverlap).toBe(false);
  });

  it("does not count a 시니어 shift toward the two-person capacity", () => {
    expect(checkClientOverlap(
      pair("시니어", "c", "park"),
      [
        pair("활동지원", "a", "kim", { pairSupport: true }),
        pair("활동지원", "b", "lee", { pairSupport: true }),
      ],
    ).hasOverlap).toBe(false);
  });

  it("counts overnight pairs by absolute time", () => {
    const night = (id: string, workerId: string, date: string, startTime: string, endTime: string): TimeSlot => ({
      id, date, startTime, endTime, isOvernightEnd: date === "2026-06-09", workerId,
      clientId: "client-1", service: "활동지원", pairSupport: true,
    });
    // 전날 22–06(자정 넘김) 둘 + 다음날 05–07 셋째 → 05–06에 3명
    const result = checkClientOverlap(
      night("c", "park", "2026-06-10", "05:00", "07:00"),
      [night("a", "kim", "2026-06-09", "22:00", "06:00"), night("b", "lee", "2026-06-09", "22:00", "06:00")],
    );
    expect(result.reason).toBe("pair-support-full");
  });

  it("⚠️ keeps the worker axis untouched — a paired worker still cannot serve another client then", () => {
    const kimPaired = pair("활동지원", "a", "kim", { pairSupport: true });
    const kimElsewhere = pair("활동지원", "y", "kim", { pairSupport: true, clientId: "client-2", startTime: "11:00" });
    expect(checkWorkerOverlap(kimElsewhere, [kimPaired]).hasOverlap).toBe(true);
    // 같은 사람이 짝의 양쪽이 될 수도 없다
    expect(checkWorkerOverlap(pair("활동지원", "a2", "kim", { pairSupport: true }), [kimPaired]).hasOverlap).toBe(true);
  });
});

// ── 공백(미배정) — 인력 축 예외는 이 함수 한 곳에 있다(A5-003) ─────────────────
// 서버·근무 창만 호출 전에 공백을 빼고 계획 경로(지난달 복사·CSV·일괄 작성·패턴·바우처 채우기·끌기)는 빼지 않아,
// 서로 다른 대상자의 같은 시간 공백이 "겹침"으로 조용히 건너뛰어졌다.
describe("vacant (미배정) shifts", () => {
  const vacant = (clientId: string, id?: string): TimeSlot => ({
    id, date: "2026-06-01", startTime: "09:00", endTime: "12:00", workerId: "vacant", clientId, service: "활동지원",
  });

  it("다른 대상자의 같은 시간 공백끼리는 인력 축으로 겹치지 않는다", () => {
    expect(checkWorkerOverlap(vacant("client-2"), [vacant("client-1", "s1")]).hasOverlap).toBe(false);
  });

  it("대상자 축은 그대로 본다 — 같은 대상자의 같은 시간 공백 두 칸은 겹침이다", () => {
    expect(checkClientOverlap(vacant("client-1"), [vacant("client-1", "s1")]).hasOverlap).toBe(true);
  });

  it("실제 인력의 근무는 공백 칸과 인력 축으로 겹치지 않는다", () => {
    const real: TimeSlot = { ...vacant("client-2"), workerId: "worker-1" };
    expect(checkWorkerOverlap(real, [vacant("client-1", "s1")]).hasOverlap).toBe(false);
  });
});
