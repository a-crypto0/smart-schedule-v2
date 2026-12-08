// src/domain/schedule/bulkSchedulePlan.writeCheck.test.ts
// 일괄 작성·수정이 서버 저장 판정(checkScheduleWrite)을 그대로 쓰는지 — 2인 동시 지원 표시(A2-007), 담당·사용 중지,
// 그리고 계획이 보낼 항목이 서버 배치 판정을 그대로 통과하는지. 이 파일의 회귀 테스트는 옛 코드(자체 판정)에서 실패한다.
import { describe, expect, it } from "vitest";
import {
  buildBulkCreatePlan,
  buildBulkEditPlan,
  type BulkEditChanges,
  type BulkScheduleTemplate,
} from "@/domain/schedule/bulkSchedulePlan";
import { checkScheduleWriteBatch } from "@/domain/schedule/scheduleWriteCheck";
import type { Client, Schedule, Worker } from "@/types";

const template = (over: Partial<BulkScheduleTemplate> = {}): BulkScheduleTemplate => ({
  clientId: "client-1",
  clientName: "대상자",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "지원인력",
  startTime: "09:00",
  endTime: "12:00",
  isOvernightEnd: false,
  note: "",
  ...over,
});

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "schedule-1",
  date: "2026-06-01",
  clientId: "client-1",
  clientName: "대상자",
  service: "활동지원",
  workerId: "worker-1",
  workerName: "지원인력",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin",
  updatedBy: "admin",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const holidaySet = new Set<string>();

const clientDoc = (over: Partial<Client>): Client => ({
  id: "client-1", name: "대상자", assignedStaffIds: ["worker-1", "worker-2"], isActive: true, createdAt: "", ...over,
});
const workerDoc = (id: string, name: string, over: Partial<Worker> = {}): Worker => ({
  id, name, role: "worker", roles: ["worker"], isActive: true, createdAt: "", ...over,
});
const writeContext = {
  editor: { uid: "admin-1", role: "admin" as const },
  clients: [clientDoc({}), clientDoc({ id: "client-2", name: "다른 대상자" })],
  workers: [workerDoc("worker-1", "지원인력"), workerDoc("worker-2", "다른 인력")],
};

// A2-007 — 일괄 수정은 근무를 다시 저장하는 경로라 2인 동시 지원 표시를 실어야 한다.
describe("buildBulkEditPlan — 2인 동시 지원 (A2-007)", () => {
  const pairA = schedule({ id: "pair-a", pairSupport: true });
  const pairB = schedule({ id: "pair-b", workerId: "worker-2", workerName: "다른 인력", pairSupport: true });

  it("표시된 짝의 한쪽 메모만 바꿔도 충돌로 건너뛰지 않고 표시를 실어 보낸다", () => {
    const plan = buildBulkEditPlan({
      targets: [pairA],
      changes: { note: "함께 외출" },
      existingSchedules: [pairA, pairB],
      holidaySet,
      ...writeContext,
    });

    expect(plan.skipped).toEqual([]);
    expect(plan.items).toEqual([{
      id: "pair-a", date: "2026-06-01", clientId: "client-1", service: "활동지원", workerId: "worker-1",
      startTime: "09:00", endTime: "12:00", note: "함께 외출", pairSupport: true,
    }]);
  });

  it("짝 둘을 함께 다른 시간으로 옮기면 둘 다 표시를 지닌 채 옮긴다", () => {
    const plan = buildBulkEditPlan({
      targets: [pairB, pairA],
      changes: { startTime: "14:00", endTime: "16:00", isOvernightEnd: false },
      existingSchedules: [pairA, pairB],
      holidaySet,
      ...writeContext,
    });

    expect(plan.skipped).toEqual([]);
    // 같은 날·같은 시각이면 고른 순서대로 판정·저장한다 — 먼저 옮긴 근무는 뒤 근무의 짝이 된다.
    expect(plan.items.map((item) => [item.id, item.startTime, item.pairSupport])).toEqual([
      ["pair-b", "14:00", true],
      ["pair-a", "14:00", true],
    ]);
  });

  it("짝이 없는 표시 근무도 다시 저장할 때 표시가 사라지지 않는다", () => {
    const plan = buildBulkEditPlan({
      targets: [pairA],
      changes: { note: "메모" },
      existingSchedules: [pairA],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items[0].pairSupport).toBe(true);
  });

  it("2인 지원이 되는 서비스(자부담)로 바꾸면 표시를 지닌 채 짝과 함께 통과한다", () => {
    const plan = buildBulkEditPlan({
      targets: [pairA],
      changes: { service: "자부담" },
      existingSchedules: [pairA, pairB],
      holidaySet,
      ...writeContext,
    });

    expect(plan.skipped).toEqual([]);
    expect(plan.items.map((item) => [item.service, item.pairSupport])).toEqual([["자부담", true]]);
  });

  it("2인 지원이 없는 서비스로 바꾸면 표시를 떼지 않고 그 근무를 건너뛴다 — 짝이 없어도", () => {
    const toVisitCare = { service: "방문요양" };
    const paired = buildBulkEditPlan({
      targets: [pairA], changes: toVisitCare, existingSchedules: [pairA, pairB], holidaySet, ...writeContext,
    });
    const lone = buildBulkEditPlan({
      targets: [pairA], changes: toVisitCare, existingSchedules: [pairA], holidaySet, ...writeContext,
    });

    expect(paired.items).toEqual([]);
    expect(paired.skipped).toEqual([{ date: "2026-06-01", reason: "pairSupport" }]);
    expect(lone.items).toEqual([]);
    expect(lone.skipped).toEqual([{ date: "2026-06-01", reason: "pairSupport" }]);
  });

  it("같은 순간 세 번째 사람은 표시가 있어도 겹침으로 건너뛴다(정원 2명)", () => {
    const third = schedule({ id: "third", startTime: "13:00", endTime: "14:00", workerId: "worker-3", pairSupport: true });
    const plan = buildBulkEditPlan({
      targets: [third],
      changes: { startTime: "10:00", endTime: "11:00", isOvernightEnd: false },
      existingSchedules: [pairA, pairB, third],
      holidaySet,
      ...writeContext,
      clients: [clientDoc({ assignedStaffIds: ["worker-1", "worker-2", "worker-3"] })],
      workers: [...writeContext.workers, workerDoc("worker-3", "세번째")],
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "conflict" }]);
  });
});

// 3-2 — 서버 저장 판정(checkScheduleWrite)을 그대로 쓰므로 서버가 배치째 거부하던 근무를 미리 건너뛴다.
describe("일괄 작성·수정 — 서버와 같은 저장 판정", () => {
  it("대상자 담당이 아닌 지원인력으로 바꾸는 수정은 건너뛴다 — 예전에는 그대로 보내 배치 전체가 거부됐다", () => {
    const target = schedule({ id: "s1" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { workerId: "worker-3", workerName: "담당 밖" },
      existingSchedules: [target],
      holidaySet,
      ...writeContext,
      workers: [...writeContext.workers, workerDoc("worker-3", "담당 밖")],
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "assignment" }]);
  });

  it("사회복지사는 담당하지 않는 대상자의 근무를 고칠 수 없다", () => {
    const mine = schedule({ id: "mine" });
    const teamOnly = schedule({ id: "team", clientId: "client-2", date: "2026-06-02" });
    const plan = buildBulkEditPlan({
      targets: [mine, teamOnly],
      changes: { note: "메모" },
      existingSchedules: [mine, teamOnly],
      holidaySet,
      ...writeContext,
      editor: { uid: "staff-1", role: "staff" },
      clients: [
        clientDoc({ assignedStaffIds: ["worker-1", "worker-2", "staff-1"] }),
        clientDoc({ id: "client-2", name: "같은 팀 대상자" }),
      ],
    });

    expect(plan.items.map((item) => item.id)).toEqual(["mine"]);
    expect(plan.skipped).toEqual([{ date: "2026-06-02", reason: "assignment" }]);
  });

  it("사용 중지된 지원인력의 근무는 메모만 바꿔도 건너뛴다 — 서버가 배정을 다시 확인한다", () => {
    const target = schedule({ id: "s1" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { note: "메모" },
      existingSchedules: [target],
      holidaySet,
      ...writeContext,
      workers: [workerDoc("worker-1", "지원인력", { isActive: false })],
    });

    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "assignment" }]);
  });

  it("메모 필드가 없는 옛 근무도 빈 메모로 보낸다 — 서버는 문자열만 받는다", () => {
    const legacy = { ...schedule({ id: "legacy" }), note: undefined } as unknown as Schedule;
    const plan = buildBulkEditPlan({
      targets: [legacy],
      changes: { startTime: "09:30", endTime: "12:30" },
      existingSchedules: [legacy],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items[0].note).toBe("");
  });

  it("일괄 작성도 담당이 아닌 지원인력이면 날짜마다 건너뛴다", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01", "2026-06-02"],
      template: template({ workerId: "worker-3", workerName: "담당 밖" }),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
      workers: [...writeContext.workers, workerDoc("worker-3", "담당 밖")],
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([
      { date: "2026-06-01", reason: "assignment" },
      { date: "2026-06-02", reason: "assignment" },
    ]);
  });
});

// 계획 == 서버: 계획이 보낼 항목을 그 순서대로 서버 배치 판정(checkScheduleWriteBatch)에 넣으면 그대로 통과한다.
describe("일괄 수정 — 보낼 항목은 서버 배치 판정을 통과한다", () => {
  const pairA = schedule({ id: "pair-a", pairSupport: true });
  const pairB = schedule({ id: "pair-b", workerId: "worker-2", workerName: "다른 인력", pairSupport: true });
  const plain = schedule({ id: "plain", date: "2026-06-02" });
  const busy = schedule({ id: "busy", clientId: "client-2", workerId: "worker-2", date: "2026-06-02", startTime: "10:00", endTime: "11:00", hours: 1 });
  const free = schedule({ id: "free", date: "2026-06-03" });
  const stored = [pairA, pairB, plain, busy, free];
  const cases: Array<[string, Schedule[], BulkEditChanges]> = [
    ["짝 메모", [pairA, pairB], { note: "메모" }],
    ["짝 시간 옮기기", [pairA, pairB], { startTime: "13:00", endTime: "15:00", isOvernightEnd: false }],
    ["인력 바꾸기(일부 겹침)", [pairA, plain, free], { workerId: "worker-2", workerName: "다른 인력" }],
    ["자부담으로", [pairA, pairB, plain], { service: "자부담" }],
  ];

  it.each(cases)("%s", (_label, targets, changes) => {
    const plan = buildBulkEditPlan({ targets, changes, existingSchedules: stored, holidaySet, ...writeContext });
    const server = checkScheduleWriteBatch(plan.items, {
      editor: writeContext.editor,
      clients: new Map(writeContext.clients.map((entry) => [entry.id, entry])),
      workers: new Map(writeContext.workers.map((entry) => [entry.id, entry])),
      existingById: new Map(stored.map((entry) => [entry.id, entry])),
      schedules: stored,
      coachShiftSlots: [],
      holidaySet,
      careCoachAnnualPool: () => [],
    }, (item, pass, index) => ({ ...schedule({}), ...item, id: item.id ?? `new-${index}`, hours: pass.work.effectiveHours }));

    expect(plan.items.length).toBeGreaterThan(0);
    expect(server.ok).toBe(true);
  });
});
