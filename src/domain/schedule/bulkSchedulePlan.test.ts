// src/domain/schedule/bulkSchedulePlan.test.ts
import { describe, expect, it } from "vitest";
import {
  buildBulkCreatePlan,
  buildBulkEditPlan,
  hasBulkEditChanges,
  type BulkScheduleTemplate,
} from "@/domain/schedule/bulkSchedulePlan";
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

// 판정에 쓰는 화면 데이터 — 서버처럼 대상자·인력 문서를 본다. 기본은 담당이 모두 맞는 관리자다.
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

describe("buildBulkCreatePlan", () => {
  it("creates one schedule per selected date", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-03", "2026-06-01", "2026-06-02"],
      template: template(),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
    });

    // 날짜 순으로 정렬해 내보낸다 — 저장 순서가 화면 순서와 같아야 결과를 읽을 수 있다.
    expect(plan.items.map((item) => item.date)).toEqual(["2026-06-01", "2026-06-02", "2026-06-03"]);
    expect(plan.skipped).toEqual([]);
  });

  it("sends only the server write contract fields", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01"],
      template: template({ note: "메모" }),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
    });

    // hours·clientName 등은 서버가 다시 계산·비정규화한다.
    expect(plan.items[0]).toEqual({
      date: "2026-06-01",
      clientId: "client-1",
      service: "활동지원",
      workerId: "worker-1",
      startTime: "09:00",
      endTime: "12:00",
      note: "메모",
    });
  });

  it("carries the overnight flag through", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01"],
      template: template({ startTime: "22:00", endTime: "06:00", isOvernightEnd: true }),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items[0].isOvernightEnd).toBe(true);
  });

  it("skips only the conflicting date and keeps the rest", () => {
    // 20일을 골랐는데 하루가 겹쳐서 전부 취소되면 무엇을 고쳐야 할지 알 수 없다.
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01", "2026-06-02", "2026-06-03"],
      template: template(),
      existingSchedules: [schedule({ id: "blocking", date: "2026-06-02", startTime: "10:00", endTime: "11:00" })],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items.map((item) => item.date)).toEqual(["2026-06-01", "2026-06-03"]);
    expect(plan.skipped).toEqual([{ date: "2026-06-02", reason: "conflict" }]);
  });

  it("counts schedules planned earlier in the same batch when checking overlaps", () => {
    const plan = buildBulkCreatePlan({
      // 같은 날짜를 두 번 골라도 중복 생성하지 않는다.
      dates: ["2026-06-01", "2026-06-01"],
      template: template(),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.skipped).toEqual([]);
  });

  it("skips dates that would break the 시니어 3h daily limit", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01", "2026-06-02"],
      template: template({ service: "시니어", startTime: "13:00", endTime: "15:00" }),
      existingSchedules: [
        schedule({ id: "senior-am", date: "2026-06-01", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 }),
      ],
      holidaySet,
      ...writeContext,
    });

    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "dailyLimit" }]);
    expect(plan.items.map((item) => item.date)).toEqual(["2026-06-02"]);
  });

  it("does not block on a soft daily limit (활동지원 12h is a warning, not a wall)", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01"],
      template: template({ startTime: "09:00", endTime: "20:00" }),
      existingSchedules: [
        schedule({ id: "morning", date: "2026-06-01", startTime: "00:00", endTime: "08:00", hours: 8 }),
      ],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toHaveLength(1);
    // 막지 않는 대신 초과를 보고한다 — 예전에는 아무 흔적도 남지 않았다.
    expect(plan.softLimitHits).toEqual([
      { date: "2026-06-01", service: "활동지원", limitHours: 12, totalHours: 19 },
    ]);
  });

  it("leaves softLimitHits empty when nothing exceeds the soft limit", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01", "2026-06-02"],
      template: template(),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
    });

    expect(plan.softLimitHits).toEqual([]);
  });

  it("counts schedules planned earlier in the same batch toward the soft limit", () => {
    // 같은 날 두 건을 만들면 두 번째가 첫 번째를 누계에 넣어야 한다.
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01"],
      template: template({ startTime: "09:00", endTime: "22:00" }),
      existingSchedules: [],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.softLimitHits).toHaveLength(1);
    expect(plan.softLimitHits[0].totalHours).toBe(13);
  });
});

describe("buildBulkCreatePlan — 공백(미배정) (A5-003)", () => {
  it("다른 대상자의 같은 시간 공백이 있어도 공백 근무를 만든다 — 공백끼리는 인력 겹침이 아니다", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01"],
      template: template({ workerId: "vacant", workerName: "공백" }),
      existingSchedules: [schedule({ id: "other-vacant", clientId: "client-2", workerId: "vacant", workerName: "공백" })],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.skipped).toEqual([]);
  });

  it("공백 시니어는 일일 3시간 한도로 건너뛰지 않는다 — 서버가 공백의 일일 한도를 보지 않는다", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-01"],
      template: template({ workerId: "vacant", service: "시니어", startTime: "13:00", endTime: "15:00" }),
      existingSchedules: [
        schedule({ id: "senior-am", clientId: "client-2", workerId: "vacant", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 }),
      ],
      holidaySet,
      ...writeContext,
    });

    expect(plan.skipped).toEqual([]);
    expect(plan.items).toHaveLength(1);
  });
});

describe("hasBulkEditChanges", () => {
  it("is false when nothing was checked", () => {
    expect(hasBulkEditChanges({})).toBe(false);
    expect(hasBulkEditChanges({ workerId: undefined })).toBe(false);
  });

  it("is true as soon as one field is set", () => {
    expect(hasBulkEditChanges({ note: "" })).toBe(true);
  });
});

describe("buildBulkEditPlan", () => {
  it("changes only the checked field and preserves the rest of the document", () => {
    const target = schedule({ id: "s1", note: "기존 메모", startTime: "13:00", endTime: "15:00" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { workerId: "worker-2", workerName: "다른 인력" },
      existingSchedules: [target],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toEqual([{
      id: "s1",
      date: "2026-06-01",
      clientId: "client-1",
      service: "활동지원",
      workerId: "worker-2",
      startTime: "13:00",
      endTime: "15:00",
      note: "기존 메모",
    }]);
  });

  it("drops targets whose values would not actually change", () => {
    const target = schedule({ id: "s1", workerId: "worker-2" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { workerId: "worker-2" },
      existingSchedules: [target],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([]);
  });

  it("does not treat a schedule as overlapping itself", () => {
    const target = schedule({ id: "s1" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { startTime: "09:30", endTime: "12:30" },
      existingSchedules: [target],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.skipped).toEqual([]);
  });

  it("skips an edit that would collide with another schedule", () => {
    const target = schedule({ id: "s1", date: "2026-06-01", startTime: "09:00", endTime: "12:00" });
    const other = schedule({ id: "s2", date: "2026-06-01", startTime: "14:00", endTime: "16:00" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { startTime: "14:30", endTime: "15:30" },
      existingSchedules: [target, other],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "conflict" }]);
  });

  it("uses the updated value of an already-planned sibling instead of the stale one", () => {
    // 같은 날 09-12와 13-16을 둘 다 10-13으로 옮기면 두 번째는 첫 번째와 겹친다.
    // 누계를 갱신하지 않으면 옛 값(13-16)과 비교해 통과시켜 서버에서 배치가 깨진다.
    const first = schedule({ id: "s1", date: "2026-06-01", startTime: "09:00", endTime: "12:00" });
    const second = schedule({ id: "s2", date: "2026-06-01", startTime: "13:00", endTime: "16:00" });
    const plan = buildBulkEditPlan({
      targets: [first, second],
      changes: { startTime: "10:00", endTime: "13:00" },
      existingSchedules: [first, second],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items.map((item) => item.id)).toEqual(["s1"]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "conflict" }]);
  });

  it("can clear the note by setting it to an empty string", () => {
    const target = schedule({ id: "s1", note: "지울 메모" });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { note: "" },
      existingSchedules: [target],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items[0].note).toBe("");
  });

  it("orders edits by date and start time", () => {
    const a = schedule({ id: "a", date: "2026-06-05", startTime: "09:00", endTime: "10:00" });
    const b = schedule({ id: "b", date: "2026-06-01", startTime: "15:00", endTime: "16:00" });
    const plan = buildBulkEditPlan({
      targets: [a, b],
      changes: { note: "일괄" },
      existingSchedules: [a, b],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items.map((item) => item.id)).toEqual(["b", "a"]);
  });
});

// 3-2 판정 공유(A2-007) 전에 고정한 일괄 수정 동작 — 판정을 서버 함수(checkScheduleWrite)로 옮겨도 그대로여야 한다.
describe("buildBulkEditPlan — 판정 고정(옮기기 전)", () => {
  it("시간을 늘려 활동지원 12시간을 넘으면 저장은 하되 경고로 알린다", () => {
    const target = schedule({ id: "s1", startTime: "09:00", endTime: "12:00", hours: 3 });
    const morning = schedule({ id: "s0", clientId: "client-2", startTime: "00:00", endTime: "08:00", hours: 8 });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { startTime: "09:00", endTime: "15:00", isOvernightEnd: false },
      existingSchedules: [morning, target],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items.map((item) => item.id)).toEqual(["s1"]);
    expect(plan.softLimitHits).toEqual([{ date: "2026-06-01", service: "활동지원", limitHours: 12, totalHours: 14 }]);
  });

  it("지원인력을 그 시간에 다른 대상자 근무가 있는 사람으로 바꾸면 겹침으로 건너뛴다", () => {
    const target = schedule({ id: "s1" });
    const busy = schedule({ id: "busy", clientId: "client-2", workerId: "worker-2", startTime: "10:00", endTime: "11:00", hours: 1 });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { workerId: "worker-2", workerName: "다른 인력" },
      existingSchedules: [target, busy],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "conflict" }]);
  });

  it("시니어 시간을 늘려 같은 근무자의 하루 3시간을 넘으면 한도로 건너뛴다", () => {
    const target = schedule({ id: "s1", service: "시니어", startTime: "13:00", endTime: "14:00", hours: 1 });
    const other = schedule({ id: "s0", clientId: "client-2", service: "시니어", startTime: "09:00", endTime: "11:00", hours: 2 });
    const plan = buildBulkEditPlan({
      targets: [target],
      changes: { startTime: "13:00", endTime: "15:00", isOvernightEnd: false },
      existingSchedules: [other, target],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "dailyLimit" }]);
  });

  it("서로 다른 대상자의 같은 시간 근무를 함께 공백으로 바꾼다 — 공백끼리는 인력 겹침이 아니다", () => {
    const first = schedule({ id: "s1" });
    const second = schedule({ id: "s2", clientId: "client-2", workerId: "worker-2" });
    const plan = buildBulkEditPlan({
      targets: [first, second],
      changes: { workerId: "vacant", workerName: "공백" },
      existingSchedules: [first, second],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items.map((item) => [item.id, item.workerId])).toEqual([["s1", "vacant"], ["s2", "vacant"]]);
    expect(plan.skipped).toEqual([]);
  });

  it("2인 표시가 없는 같은 대상자·같은 시간 근무는 메모만 바꿔도 겹침으로 건너뛴다", () => {
    const first = schedule({ id: "s1" });
    const second = schedule({ id: "s2", workerId: "worker-2" });
    const plan = buildBulkEditPlan({
      targets: [first],
      changes: { note: "메모" },
      existingSchedules: [first, second],
      holidaySet,
      ...writeContext,
    });

    expect(plan.items).toEqual([]);
    expect(plan.skipped).toEqual([{ date: "2026-06-01", reason: "conflict" }]);
  });
});
