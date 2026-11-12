import { describe, expect, it } from "vitest";
import {
  buildBulkCreatePlan,
  buildBulkEditPlan,
  hasBulkEditChanges,
  type BulkScheduleTemplate,
} from "@/domain/schedule/bulkSchedulePlan";
import type { Schedule } from "@/types";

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

describe("buildBulkCreatePlan", () => {
  it("creates one schedule per selected date", () => {
    const plan = buildBulkCreatePlan({
      dates: ["2026-06-03", "2026-06-01", "2026-06-02"],
      template: template(),
      existingSchedules: [],
      holidaySet,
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
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.softLimitHits).toHaveLength(1);
    expect(plan.softLimitHits[0].totalHours).toBe(13);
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
    });

    expect(plan.items.map((item) => item.id)).toEqual(["b", "a"]);
  });
});

describe("buildBulkEditPlan — 지정 휴게(휴게시간 추가)", () => {
  const night = (over: Partial<Schedule> = {}) => schedule({
    id: "n1", service: "일용근로", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
    breakStart: "01:00", breakEnd: "03:00", hours: 7, ...over,
  });

  it("keeps a break that still fits the edited shift — omitting it would silently raise the hours", () => {
    const target = night();
    const plan = buildBulkEditPlan({
      targets: [target], changes: { workerId: "worker-2", workerName: "다른 인력" },
      existingSchedules: [target], holidaySet,
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).toMatchObject({ id: "n1", breakStart: "01:00", breakEnd: "03:00" });
  });

  it("drops a break that no longer fits the new time", () => {
    const target = night();
    const plan = buildBulkEditPlan({
      targets: [target], changes: { endTime: "02:00" },
      existingSchedules: [target], holidaySet,
    });

    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).not.toHaveProperty("breakStart");
    expect(plan.items[0]).not.toHaveProperty("breakEnd");
  });

  it("drops the break when the service changes to one without break deduction", () => {
    const target = night();
    const plan = buildBulkEditPlan({
      targets: [target], changes: { service: "자부담" },
      existingSchedules: [target], holidaySet,
    });

    expect(plan.items[0]).not.toHaveProperty("breakStart");
  });
});

describe("buildBulkEditPlan — 2인 동시 지원", () => {
  const first = schedule({ id: "p1", workerId: "worker-1", pairSupport: true });
  const second = schedule({ id: "p2", workerId: "worker-2", workerName: "짝", pairSupport: true });

  it("keeps the pair flag so the partner does not count as an overlap", () => {
    const plan = buildBulkEditPlan({
      targets: [first],
      changes: { note: "메모 수정" },
      existingSchedules: [first, second],
      holidaySet,
    });
    expect(plan.skipped).toEqual([]);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]).toMatchObject({ id: "p1", note: "메모 수정", pairSupport: true });
  });

  it("drops the flag when the new service does not allow pair support", () => {
    const lone = schedule({ id: "p1", pairSupport: true });
    const plan = buildBulkEditPlan({
      targets: [lone],
      changes: { service: "방문요양" },
      existingSchedules: [lone],
      holidaySet,
    });
    expect(plan.items[0]).not.toHaveProperty("pairSupport");
  });
});
