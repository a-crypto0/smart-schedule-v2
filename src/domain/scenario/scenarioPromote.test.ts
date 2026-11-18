// src/domain/scenario/scenarioPromote.test.ts
// 반영이 "바뀐 것만" 쓰는지, 그리고 부분 실패 후 다시 눌러도 안전한지를 고정한다.
import { describe, expect, it } from "vitest";
import {
  buildScenarioPromotePlan,
  findPromoteAssignmentIssues,
  findUnconfirmedDeletions,
  missingOriginalSchedules,
  promoteWriteCount,
  scheduleContentFingerprint,
  toScenarioBaselineItem,
  toScheduleWriteInput,
  unconfirmedDeletionSignature,
} from "@/domain/scenario/scenarioPromote";
import { checkScheduleWrite } from "@/domain/schedule/scheduleWriteCheck";
import type { Client, Schedule, ScenarioSchedule, Worker } from "@/types";

function live(over: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1", date: "2026-09-07", clientId: "c1", clientName: "가나다", service: "활동지원",
    workerId: "w1", workerName: "일번", startTime: "09:00", endTime: "12:00", hours: 3,
    note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
    ...over,
  };
}

function snap(over: Partial<ScenarioSchedule> = {}): ScenarioSchedule {
  return { ...live(), id: "snap-1", ...over } as ScenarioSchedule;
}

describe("buildScenarioPromotePlan", () => {
  it("바뀌지 않은 근무는 손대지 않는다 — 전체 교체 대비 아끼는 지점", () => {
    const plan = buildScenarioPromotePlan([live()], [snap()]);
    expect(plan.deleteIds).toEqual([]);
    expect(plan.writes).toEqual([]);
    expect(plan.keptCount).toBe(1);
    expect(promoteWriteCount(plan)).toBe(0);
  });

  it("추가된 근무만 저장한다", () => {
    const plan = buildScenarioPromotePlan(
      [live()],
      [snap(), snap({ id: "snap-2", date: "2026-09-14" })],
    );
    expect(plan.writes).toHaveLength(1);
    expect(plan.writes[0].date).toBe("2026-09-14");
    expect(plan.deleteIds).toEqual([]);
    expect(plan.keptCount).toBe(1);
  });

  it("스냅샷에서 사라진 근무만 지운다", () => {
    const plan = buildScenarioPromotePlan(
      [live(), live({ id: "s2", date: "2026-09-14" })],
      [snap()],
    );
    expect(plan.deleteIds).toEqual(["s2"]);
    expect(plan.writes).toEqual([]);
  });

  it("시간이 바뀐 근무는 삭제+추가로 나온다 — 그래서 삭제가 먼저여야 한다", () => {
    const plan = buildScenarioPromotePlan(
      [live()],
      [snap({ startTime: "10:00", endTime: "13:00" })],
    );
    expect(plan.deleteIds).toEqual(["s1"]);
    expect(plan.writes).toHaveLength(1);
    expect(plan.writes[0].startTime).toBe("10:00");
    expect(plan.keptCount).toBe(0);
  });

  it("저장 입력에 hours·이름을 넣지 않는다 — 서버가 다시 산출한다", () => {
    const plan = buildScenarioPromotePlan([], [snap()]);
    expect(Object.keys(plan.writes[0]).sort()).toEqual(
      ["clientId", "date", "endTime", "note", "service", "startTime", "workerId"],
    );
  });

  it("자정 넘김 표시를 보존한다", () => {
    const plan = buildScenarioPromotePlan([], [snap({ isOvernightEnd: true })]);
    expect(plan.writes[0].isOvernightEnd).toBe(true);
  });

  it("2인 동시 지원 표시만 켠 기존 근무도 다시 쓴다 — 유지로 잡히면 새 짝이 겹침으로 거부된다", () => {
    // 시나리오에서 짝을 넣으면 근무 창이 기존 근무(김)에도 표시를 붙인다.
    const kim = live({ id: "kim" });
    const plan = buildScenarioPromotePlan([kim], [
      snap({ id: "snap-kim", pairSupport: true }),
      snap({ id: "snap-lee", workerId: "w2", pairSupport: true }),
    ]);
    expect(plan.deleteIds).toEqual(["kim"]);
    expect(plan.writes).toHaveLength(2);
    expect(plan.writes.every((write) => write.pairSupport === true)).toBe(true);
  });
});

describe("buildScenarioPromotePlan — 부분 실패 후 재실행", () => {
  // 청크는 각각 독립 트랜잭션이라 중간 실패 시 앞선 청크는 이미 반영돼 있다.
  // 사용자가 할 일이 "다시 누르기"뿐이려면 계획이 그때의 실제 근무에서 다시 계산돼야 한다.
  it("이미 저장된 것은 유지로 잡혀 중복이 생기지 않는다", () => {
    const snapshot = [
      snap({ id: "snap-1", date: "2026-09-07" }),
      snap({ id: "snap-2", date: "2026-09-14" }),
      snap({ id: "snap-3", date: "2026-09-21" }),
    ];
    // 1차 시도: 3건 모두 추가 대상.
    const first = buildScenarioPromotePlan([], snapshot);
    expect(first.writes).toHaveLength(3);

    // 2건까지만 저장되고 실패했다고 하자 — 실제 근무에 2건이 생겼다.
    const partiallyApplied = [
      live({ id: "new-1", date: "2026-09-07" }),
      live({ id: "new-2", date: "2026-09-14" }),
    ];

    // 2차 시도: 남은 1건만 추가하고, 지울 것은 없다.
    const second = buildScenarioPromotePlan(partiallyApplied, snapshot);
    expect(second.writes).toHaveLength(1);
    expect(second.writes[0].date).toBe("2026-09-21");
    expect(second.deleteIds).toEqual([]);
    expect(second.keptCount).toBe(2);
  });

  it("전부 반영된 뒤 다시 눌러도 아무것도 쓰지 않는다", () => {
    const snapshot = [snap()];
    const applied = [live({ id: "new-1" })];
    const plan = buildScenarioPromotePlan(applied, snapshot);
    expect(promoteWriteCount(plan)).toBe(0);
  });
});

describe("scheduleContentFingerprint — 2인 동시 지원", () => {
  it("표시 없는 근무의 지문은 그대로다 — 이미 저장된 baseline이 '수정'으로 바뀌지 않게", () => {
    expect(scheduleContentFingerprint(live())).toBe(scheduleContentFingerprint(live({ pairSupport: undefined })));
    expect(scheduleContentFingerprint(live({ pairSupport: true }))).not.toBe(scheduleContentFingerprint(live()));
  });
});

describe("toScheduleWriteInput", () => {
  it("자정 넘김이 아니면 그 키를 넣지 않는다 — 서버 계약에 없는 false를 보내지 않는다", () => {
    expect("isOvernightEnd" in toScheduleWriteInput(live())).toBe(false);
  });
});

describe("시나리오 삭제 범위 안전장치", () => {
  const reasons = (...args: Parameters<typeof findUnconfirmedDeletions>) =>
    findUnconfirmedDeletions(...args).map(({ schedule, reason }) => [schedule.id, reason]);

  it("기존 시나리오처럼 원본 증명이 없으면 모든 삭제가 확인 대상이다", () => {
    expect(reasons([live()], undefined)).toEqual([["s1", "unverifiable"]]);
  });

  it("삭제 대상이 없으면 확인할 것도 없다", () => {
    expect(findUnconfirmedDeletions([], undefined)).toEqual([]);
  });

  it("복제 당시 그대로인 근무는 확인 없이 지운다", () => {
    const original = live();
    expect(findUnconfirmedDeletions([original], [toScenarioBaselineItem(original)])).toEqual([]);
  });

  it("복제 뒤 생긴 근무는 '추가'로 확인받는다", () => {
    const baseline = [toScenarioBaselineItem(live())];
    expect(reasons([live({ id: "new" })], baseline)).toEqual([["new", "added"]]);
  });

  it("복제 뒤 사람이 바꾼 내용(시간·인력·메모)은 '수정'으로 확인받는다", () => {
    const baseline = [toScenarioBaselineItem(live())];
    expect(reasons([live({ startTime: "10:00" })], baseline)).toEqual([["s1", "modified"]]);
    expect(reasons([live({ workerId: "w2" })], baseline)).toEqual([["s1", "modified"]]);
    expect(reasons([live({ note: "변경" })], baseline)).toEqual([["s1", "modified"]]);
  });

  it("가산 재배분으로 bonusHours·updatedAt만 바뀐 근무는 수정이 아니다 — 아무도 손대지 않았다", () => {
    const baseline = [toScenarioBaselineItem(live({ updatedAt: "before" }))];
    const redistributed = live({ bonusHours: 1, hours: 3.5, updatedAt: "after", updatedBy: "someone" });
    expect(findUnconfirmedDeletions([redistributed], baseline)).toEqual([]);
  });

  it("지문 없는 예전 baseline은 갱신 시각으로 판정한다", () => {
    const baseline = [{ id: "s1", updatedAt: "before" }];
    expect(findUnconfirmedDeletions([live({ updatedAt: "before" })], baseline)).toEqual([]);
    expect(reasons([live({ updatedAt: "after" })], baseline)).toEqual([["s1", "modified"]]);
  });

  it("updatedAt이 없던 예전 근무를 \"\"로 기록한 baseline과 일치로 본다", () => {
    const legacy = live();
    delete (legacy as Partial<Schedule>).updatedAt;
    expect(findUnconfirmedDeletions([legacy], [{ id: "s1", updatedAt: "" }])).toEqual([]);
  });
});

describe("scheduleContentFingerprint", () => {
  it("서버 검증 형식(16자리 hex)으로 나온다", () => {
    expect(scheduleContentFingerprint(live())).toMatch(/^[0-9a-f]{16}$/);
  });

  it("자정 넘김 표시가 다르면 다른 근무다", () => {
    expect(scheduleContentFingerprint(live({ isOvernightEnd: true }))).not.toBe(scheduleContentFingerprint(live()));
  });
});

describe("unconfirmedDeletionSignature", () => {
  it("확인 대상이 바뀌면 서명이 달라진다 — 본 적 없는 근무까지 확인한 것으로 치지 않는다", () => {
    const one = findUnconfirmedDeletions([live({ id: "a" })], []);
    const two = findUnconfirmedDeletions([live({ id: "a" }), live({ id: "b", date: "2026-09-08" })], []);
    expect(unconfirmedDeletionSignature(one)).not.toBe(unconfirmedDeletionSignature(two));
    expect(unconfirmedDeletionSignature(one)).toBe(unconfirmedDeletionSignature([...one]));
  });

  it("같은 근무라도 내용이 다시 바뀌면 서명이 달라진다", () => {
    const before = findUnconfirmedDeletions([live({ id: "a" })], []);
    const after = findUnconfirmedDeletions([live({ id: "a", endTime: "13:00" })], []);
    expect(unconfirmedDeletionSignature(before)).not.toBe(unconfirmedDeletionSignature(after));
  });
});

describe("부분 실패 후 원본 복구 범위", () => {
  it("150건 청크 성공 뒤 다음 청크 실패·응답 유실 모두 조회 시점에 없는 원본만 고른다", () => {
    const original = Array.from({ length: 151 }, (_, index) => live({ id: `s${index}`, date: "2026-09-07" }));
    expect(missingOriginalSchedules(original, original.slice(150))).toHaveLength(150);
    // 실패 응답이어도 마지막 청크가 실제로 삭제됐다면 151건 모두 빠져 있다.
    expect(missingOriginalSchedules(original, [])).toHaveLength(151);
    // 아무 삭제도 커밋되지 않았다면 복구 쓰기를 하지 않는다.
    expect(missingOriginalSchedules(original, original)).toEqual([]);
  });
});

// 시나리오 편집은 배정할 수 없는 인력의 근무를 경고만 하고 넣는다(사용자 결정 2026-11-18). 반영 확인이 보내기 전에 센다.
describe("findPromoteAssignmentIssues", () => {
  const workers: Worker[] = [
    { id: "w1", name: "일번", role: "worker", isActive: true, createdAt: "" },
    { id: "w2", name: "이번", role: "worker", isActive: true, createdAt: "" },
    { id: "k1", name: "코치", role: "coach", isActive: true, createdAt: "" },
    { id: "w4", name: "사번", role: "worker", isActive: false, createdAt: "" },
  ];
  const clients: Client[] = [
    { id: "c1", name: "가나다", assignedStaffIds: ["w1", "w4", "k1"], isActive: true, createdAt: "" },
    { id: "c2", name: "라마바", assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: "" },
    { id: "c9", name: "지운", assignedStaffIds: [], isActive: false, createdAt: "" },
  ];

  it("서버가 막을 근무를 인력·이유별로 세고 이름순으로 돌려준다", () => {
    const added = [
      snap({ id: "a", workerId: "w2", workerName: "이번" }),
      snap({ id: "b", workerId: "w2", workerName: "이번", date: "2026-09-08" }),
      snap({ id: "c", workerId: "k1", workerName: "코치" }),
      snap({ id: "d", workerId: "w4", workerName: "사번" }),
      snap({ id: "e", workerId: "gone", workerName: "옛 인력" }),
      snap({ id: "f", workerId: "w2", workerName: "이번", clientId: "c2" }),
    ];
    expect(findPromoteAssignmentIssues(added, clients, workers)).toEqual([
      { workerId: "w4", workerName: "사번", reason: "worker-inactive", count: 1 },
      { workerId: "gone", workerName: "옛 인력", reason: "worker-missing", count: 1 },
      { workerId: "w2", workerName: "이번", reason: "not-assigned", count: 2 },
      { workerId: "k1", workerName: "코치", reason: "not-worker", count: 1 },
    ]);
  });

  it("공백(미배정)·담당 인력·지운 대상자·없는 대상자는 세지 않는다 — 지운 대상자는 서버가 다른 이유로 먼저 막는다", () => {
    const added = [
      snap({ id: "a", workerId: "vacant", workerName: "공백" }),
      snap({ id: "b", workerId: "w1" }),
      snap({ id: "c", workerId: "w2", clientId: "c9" }),
      snap({ id: "d", workerId: "w2", clientId: "c404" }),
    ];
    expect(findPromoteAssignmentIssues(added, clients, workers)).toEqual([]);
  });

  it("세는 근무는 서버 판정(checkScheduleWrite)이 배정 불가로 막는 근무와 정확히 같다", () => {
    const ids = ["w1", "w2", "k1", "w4", "gone", "vacant"];
    const added = ["c1", "c2", "c9", "c404"].flatMap((clientId) => ids.map((workerId, index) =>
      snap({ id: `${clientId}-${workerId}`, clientId, workerId, workerName: workerId, startTime: `${String(index + 8).padStart(2, "0")}:00`, endTime: `${String(index + 9).padStart(2, "0")}:00` })));
    const counted = findPromoteAssignmentIssues(added, clients, workers).reduce((sum, issue) => sum + issue.count, 0);
    const blocked = added.filter((item) => {
      const result = checkScheduleWrite(item, {
        editor: { uid: "admin-1", role: "admin" },
        client: clients.find((client) => client.id === item.clientId),
        worker: workers.find((worker) => worker.id === item.workerId),
        others: [],
        coachShiftSlots: [],
        holidaySet: new Set(),
        careCoachAnnualPool: () => [],
      });
      return !result.ok && result.code === "invalid-assignment";
    });
    expect(blocked.length).toBe(7); // 대상자 1: 인력 2·코치·사번·옛 인력, 대상자 2: 코치·사번·옛 인력
    expect(counted).toBe(blocked.length);
  });
});
