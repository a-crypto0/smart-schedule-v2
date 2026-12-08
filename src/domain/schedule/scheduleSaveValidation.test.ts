// src/domain/schedule/scheduleSaveValidation.test.ts
// 화면 저장 판정(근무 창·끌기) — 같은 입력이면 서버 저장 판정(`checkScheduleWriteBatch`)과 같은 오류 코드를 내고,
// 2인 지원 짝을 먼저 판정·전송하며, 짝 때문에 막히면 어느 근무인지 말한다(A5-052 · A5-020).
import { describe, expect, it } from "vitest";
import { checkScheduleWriteBatch } from "@/domain/schedule/scheduleWriteCheck";
import { resavedScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import {
  annualLimitMessage,
  dailyLimitMessage,
  scenarioAssignmentWarning,
  scheduleWriteEditorOf,
  validateScheduleSave,
  type ScheduleSaveInput,
} from "@/domain/schedule/scheduleSaveValidation";
import type { AppUser, Client, Schedule, Worker } from "@/types";

const workers: Worker[] = [
  { id: "w1", name: "인력 1", role: "worker", isActive: true, createdAt: "" },
  { id: "w2", name: "인력 2", role: "worker", isActive: true, createdAt: "" },
  { id: "w3", name: "인력 3", role: "worker", isActive: true, createdAt: "" },
  { id: "coach", name: "코치", role: "coach", isActive: true, createdAt: "" },
];
const c1: Client = { id: "c1", name: "대상자 1", assignedStaffIds: ["w1", "w2", "w3", "coach", "staff-1"], isActive: true, createdAt: "" };
const c2: Client = { id: "c2", name: "대상자 2", assignedStaffIds: ["w1", "w2"], isActive: true, createdAt: "" };
const DATE = "2026-08-12";

function shift(id: string, over: Partial<Schedule> = {}): Schedule {
  return {
    id, date: DATE, clientId: "c1", clientName: "대상자 1", service: "활동지원", workerId: "w1", workerName: "인력 1",
    startTime: "09:00", endTime: "12:00", hours: 3, note: "", createdBy: "", updatedBy: "", createdAt: "", updatedAt: "", ...over,
  };
}

function input(over: Partial<ScheduleSaveInput> = {}): ScheduleSaveInput {
  return {
    item: { date: DATE, clientId: "c1", service: "활동지원", workerId: "w1", startTime: "09:00", endTime: "12:00", note: "" },
    editor: { uid: "admin-1", role: "admin" },
    clients: [c1, c2],
    workers,
    schedules: [],
    holidaySet: new Set(),
    careCoachAnnualSchedules: null,
    flagPairPartners: true,
    ...over,
  };
}

/** 서버가 같은 요청·같은 저장 상태를 받았을 때의 판정 — 라우트가 하는 것과 같은 맥락으로 부른다. */
function serverCode(request: ScheduleSaveInput, items = [request.item]): string {
  const result = checkScheduleWriteBatch(items, {
    editor: request.editor,
    clients: new Map(request.clients.map((client) => [client.id, client])),
    workers: new Map(request.workers.map((worker) => [worker.id, worker])),
    existingById: new Map(request.schedules.filter((s) => items.some((item) => item.id === s.id)).map((s) => [s.id, s])),
    schedules: [...request.schedules],
    coachShiftSlots: [],
    holidaySet: request.holidaySet,
    careCoachAnnualPool: (_year, clientId) => (request.careCoachAnnualSchedules ?? [])
      .filter((s) => s.clientId === clientId && !items.some((item) => item.id === s.id)),
  }, (item, pass, index) => ({ ...shift(item.id ?? `n${index}`), ...item, hours: pass.work.effectiveHours }));
  return result.ok ? "ok" : result.code;
}

describe("validateScheduleSave — 서버와 같은 오류 코드", () => {
  const overlapElsewhere = shift("x1", { clientId: "c2", clientName: "대상자 2", startTime: "10:00", endTime: "13:00" });
  const careCoachUsed = shift("used", { service: "돌봄코치", date: "2026-03-02", hours: 238 });

  const cases: Array<[string, ScheduleSaveInput]> = [
    ["통과", input()],
    ["인력 겹침", input({ schedules: [overlapElsewhere] })],
    ["대상자 겹침", input({ schedules: [shift("x2", { workerId: "w2" })] })],
    ["담당 아닌 인력", input({ item: { ...input().item, clientId: "c2", workerId: "w3" } })],
    ["사용 중지된 인력(목록에 없음)", input({ item: { ...input().item, workerId: "gone" } })],
    ["지원인력 역할 없음", input({ item: { ...input().item, workerId: "coach" } })],
    ["없는 대상자", input({ item: { ...input().item, clientId: "c9" } })],
    ["staff 담당 아님", input({ editor: { uid: "staff-1", role: "staff" }, item: { ...input().item, clientId: "c2" } })],
    ["시니어 하드", input({
      item: { ...input().item, service: "시니어", startTime: "13:00", endTime: "15:00" },
      schedules: [shift("am", { service: "시니어", clientId: "c2", startTime: "09:00", endTime: "11:00", hours: 2 })],
    })],
    ["돌봄코치 연간", input({
      item: { ...input().item, service: "돌봄코치", startTime: "09:00", endTime: "13:00" },
      careCoachAnnualSchedules: [careCoachUsed],
    })],
    // 여러 문제가 겹치면 서버 순서(겹침 → 일일 한도 → 연간 한도)로 첫 문제를 말한다 — 예전 근무 창은 연간 한도를 먼저 봤다.
    ["겹침 + 연간 한도", input({
      item: { ...input().item, service: "돌봄코치", startTime: "09:00", endTime: "13:00" },
      schedules: [overlapElsewhere],
      careCoachAnnualSchedules: [careCoachUsed],
    })],
    ["공백끼리 다른 대상자", input({
      item: { ...input().item, workerId: "vacant" },
      schedules: [shift("v2", { clientId: "c2", workerId: "vacant" })],
    })],
  ];

  it.each(cases)("%s", (_name, request) => {
    const result = validateScheduleSave(request);
    expect(result.ok ? "ok" : result.code).toBe(serverCode(request));
  });

  it("표가 실패 코드를 고루 다룬다(빈 표가 통과하지 않게)", () => {
    const codes = new Set(cases.map(([, request]) => serverCode(request)));
    expect([...codes].sort()).toEqual([
      "annual-limit-exceeded", "daily-limit-exceeded", "inactive-client", "invalid-assignment", "ok", "schedule-overlap",
      "unassigned-client",
    ]);
  });
});

describe("validateScheduleSave — 문구", () => {
  it("일일·연간 한도 문구는 근무 창과 끌기가 같다(단위는 '시간')", () => {
    expect(dailyLimitMessage({ limitHours: 3, usedHours: 2, addedHours: 2 })).toBe("일일 3시간을 초과합니다. (현재 2시간 + 신규 2.0시간)");
    expect(annualLimitMessage({ limitHours: 240, remainingHours: 2 })).toBe("연간 한도 240시간을 초과합니다. (남은 시간 2.0시간)");
  });

  it("배정할 수 없는 인력은 이유를 이름과 함께 말한다", () => {
    const notAssigned = validateScheduleSave(input({ item: { ...input().item, clientId: "c2", workerId: "w3" } }));
    expect(notAssigned).toMatchObject({
      ok: false, message: "인력 3 님은 이 대상자의 담당 지원인력이 아닙니다. 관리 › 대상자에서 담당을 확인해 주세요.",
    });
    // 목록에 없는 인력(사용 중지)은 수정 전 문서의 이름을 쓴다.
    const gone = validateScheduleSave(input({
      item: { ...input().item, id: "e1", workerId: "gone" },
      previous: shift("e1", { workerId: "gone", workerName: "옛 인력" }),
    }));
    expect(gone).toMatchObject({ ok: false, message: "옛 인력 님은 사용 중지됐거나 지원인력 목록에 없어 배정할 수 없습니다." });
  });

  it("연간 누계를 읽지 않았으면(끌기 이동) 넘침은 보지 않고 한도 값 형식만 본다", () => {
    const item = { ...input().item, service: "돌봄코치", startTime: "09:00", endTime: "13:00" };
    expect(validateScheduleSave(input({ item, clients: [{ ...c1, 돌봄코치AnnualLimit: 1 }] })).ok).toBe(true);
    expect(validateScheduleSave(input({ item, clients: [{ ...c1, 돌봄코치AnnualLimit: "x" as unknown as number }] })))
      .toMatchObject({ ok: false, code: "invalid-client-limit", message: "대상자의 돌봄코치 연간 한도 값이 올바르지 않습니다. 관리 › 대상자에서 고쳐 주세요." });
  });

  it("소프트 일일 한도는 막지 않고 경고로 돌려준다", () => {
    const soft = validateScheduleSave(input({
      item: { ...input().item, startTime: "18:00", endTime: "21:00" },
      schedules: [shift("long", { clientId: "c2", startTime: "06:00", endTime: "16:00", hours: 10 })],
    }));
    expect(soft).toMatchObject({ ok: true, hasWarning: true, warnings: ["일일 12시간을 초과합니다. (현재 10시간 + 신규 3.0시간)"] });
    expect(validateScheduleSave(input())).toMatchObject({ ok: true, hasWarning: false, warnings: [] });
  });
});

describe("validateScheduleSave — 2인 동시 지원", () => {
  const pairItem = { ...input().item, pairSupport: true };

  it("표시 없는 짝에 표시를 붙여 **먼저** 보낼 입력을 만든다 — 서버도 그 순서로 통과한다", () => {
    const partner = shift("p1", { workerId: "w2", workerName: "인력 2", note: "메모", isOvernightEnd: false });
    const request = input({ item: pairItem, schedules: [partner] });

    const result = validateScheduleSave(request);

    expect(result).toMatchObject({
      ok: true,
      partners: [partner],
      partnerSaves: [{
        id: "p1",
        data: { date: DATE, clientId: "c1", service: "활동지원", workerId: "w2", startTime: "09:00", endTime: "12:00", note: "메모", pairSupport: true },
      }],
    });
    if (!result.ok) return;
    // 짝을 먼저 보내면 서버가 받고, 본 근무를 먼저 보내면 짝이 아직 표시가 없어 거부한다.
    const partnerFirst = [...result.partnerSaves.map(({ id, data }) => ({ ...data, id })), pairItem];
    expect(serverCode(request, partnerFirst)).toBe("ok");
    expect(serverCode(request, [...partnerFirst].reverse())).toBe("schedule-overlap");
  });

  // 아래 셋은 지운 `planPairSupportSave`(근무 창이 쓰지 않게 된 옛 계획 함수)의 사례를 실제 저장 판정으로 옮긴 것이다.
  it("이미 표시된 짝에는 다시 보내지 않는다 — 본 근무 한 건만", () => {
    const request = input({ item: pairItem, schedules: [shift("p1", { workerId: "w2", pairSupport: true })] });
    expect(validateScheduleSave(request)).toMatchObject({ ok: true, partners: [], partnerSaves: [] });
    expect(serverCode(request)).toBe("ok");
  });

  it("같은 순간 3명째는 짝 표시를 함께 붙여도 막는다(정원 2명)", () => {
    const unmarked = shift("p2", { workerId: "w2" });
    const request = input({
      item: { ...pairItem, workerId: "w3" },
      schedules: [shift("p1", { workerId: "w1", pairSupport: true }), unmarked],
    });
    const result = validateScheduleSave(request);

    expect(result).toMatchObject({ ok: false, code: "pair-support-capacity-exceeded" });
    // 서버도 짝 먼저 보낸 같은 묶음을 같은 코드로 거부한다.
    const partnerFirst = [{ ...resavedScheduleWriteInput(unmarked), id: "p2", pairSupport: true }, request.item];
    expect(serverCode(request, partnerFirst)).toBe("pair-support-capacity-exceeded");
    if (result.ok) return;
    // 짝(인력 2)의 표시 추가는 통과하고 본 근무에서 막힌다 — "함께 지원하는 … 표시하지 못했습니다"가 아니다.
    expect(result.message).toBe("대상자가 09:00~12:00에 이미 2명이 함께 지원하고 있습니다. 2인 동시 지원은 2명까지입니다.");
  });

  it("2인 지원이 안 되는 서비스(방문요양)와 겹치면 체크해도 막는다 — 짝으로 붙이지 않는다", () => {
    const request = input({ item: pairItem, schedules: [shift("x1", { workerId: "w2", service: "방문요양" })] });
    const result = validateScheduleSave(request);

    expect(result).toMatchObject({ ok: false, code: "schedule-overlap" });
    expect(serverCode(request)).toBe("schedule-overlap");
  });

  it("끌기(짝 표시 안 붙임)는 짝을 만들지 않는다", () => {
    const partner = shift("p1", { workerId: "w2", workerName: "인력 2" });
    expect(validateScheduleSave(input({ item: pairItem, schedules: [partner], flagPairPartners: false })))
      .toMatchObject({ ok: false, code: "schedule-overlap" });
  });

  it("짝의 인력을 배정할 수 없으면 어느 근무 때문인지 말한다(A5-020)", () => {
    const partner = shift("p1", { clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3" });
    const result = validateScheduleSave(input({ item: { ...pairItem, clientId: "c2" }, schedules: [partner] }));

    expect(result).toEqual({
      ok: false,
      code: "invalid-assignment",
      message: "함께 지원하는 인력 3 근무(09:00~12:00)를 2인 동시 지원으로 표시하지 못했습니다. "
        + "인력 3 님은 이 대상자의 담당 지원인력이 아닙니다. 관리 › 대상자에서 담당을 확인해 주세요.",
    });
  });

  it("짝 때문이 아닌 대상자 단위 실패는 그대로 말한다", () => {
    const partner = shift("p1", { clientId: "c2", clientName: "대상자 2", workerId: "w2", workerName: "인력 2" });
    const result = validateScheduleSave(input({
      editor: { uid: "staff-1", role: "staff" }, item: { ...pairItem, clientId: "c2" }, schedules: [partner],
    }));
    expect(result).toMatchObject({ ok: false, code: "unassigned-client", message: "담당하지 않는 대상자의 일정을 수정할 수 없습니다." });
  });

  it("표시를 풀려는데 표시된 짝과 여전히 겹치면 무엇을 먼저 할지 알려 준다", () => {
    const editing = shift("e1", { pairSupport: true });
    const partner = shift("p1", { workerId: "w2", pairSupport: true });
    const result = validateScheduleSave(input({
      item: { ...input().item, id: "e1" }, previous: editing, schedules: [editing, partner],
    }));
    expect(result).toMatchObject({
      ok: false, code: "schedule-overlap", message: "2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요.",
    });
  });
});

// 시나리오 편집(사용자 결정 2026-11-18) — 배정할 수 없는 인력만 막지 않고 경고로 바꾸며, 뒤 판정은 그대로 받는다.
describe("validateScheduleSave — 시나리오 경고 모드(invalidAssignment: \"warn\")", () => {
  const warn = (request: ScheduleSaveInput) => validateScheduleSave({ ...request, invalidAssignment: "warn" });
  /** 배정 판정만 통과하게 고친 같은 요청 — 인력 문서를 활성 지원인력으로, 모든 대상자의 담당에 그 인력을 넣는다. */
  const assignable = (request: ScheduleSaveInput): ScheduleSaveInput => {
    const ids = [request.item.workerId, ...request.schedules.map((s) => s.workerId)].filter((id) => id !== "vacant");
    const named = new Map(request.workers.map((worker) => [worker.id, worker.name]));
    return {
      ...request,
      clients: request.clients.map((client) => ({ ...client, assignedStaffIds: [...(client.assignedStaffIds ?? []), ...ids] })),
      workers: [...new Set(ids)].map((id) => ({ id, name: named.get(id) ?? "선택한 지원인력", role: "worker", isActive: true, createdAt: "" })),
    };
  };
  const overlapElsewhere = shift("x1", { clientId: "c2", clientName: "대상자 2", workerId: "w3", startTime: "10:00", endTime: "13:00" });
  const notAssigned = { ...input().item, clientId: "c2", workerId: "w3" };
  const cases: Array<[string, ScheduleSaveInput]> = [
    ["통과", input()],
    ["담당 아닌 인력", input({ item: notAssigned })],
    ["사용 중지된 인력(목록에 없음)", input({ item: { ...input().item, workerId: "gone" } })],
    ["지원인력 역할 없음", input({ item: { ...input().item, workerId: "coach" } })],
    ["담당 아님 + 인력 겹침", input({ item: { ...notAssigned, clientId: "c1" }, schedules: [overlapElsewhere], clients: [{ ...c1, assignedStaffIds: ["w1"] }, c2] })],
    ["담당 아님 + 대상자 겹침", input({ item: notAssigned, schedules: [shift("x2", { clientId: "c2", workerId: "w2" })] })],
    ["담당 아님 + 비활성 대상자", input({ item: notAssigned, clients: [c1, { ...c2, isActive: false }] })],
    ["담당 아님 + staff 담당 아님", input({ editor: { uid: "staff-1", role: "staff" }, item: notAssigned })],
    ["담당 아님 + 시니어 하드", input({
      item: { ...notAssigned, service: "시니어", startTime: "13:00", endTime: "15:00" },
      schedules: [shift("am", { service: "시니어", clientId: "c1", workerId: "w3", startTime: "09:00", endTime: "11:00", hours: 2 })],
    })],
    ["담당 아님 + 돌봄코치 연간", input({
      item: { ...notAssigned, service: "돌봄코치", startTime: "09:00", endTime: "13:00" },
      careCoachAnnualSchedules: [shift("used", { clientId: "c2", service: "돌봄코치", date: "2026-03-02", hours: 238 })],
    })],
    ["담당 아님 + 돌봄코치 한도 값 오류", input({
      item: { ...notAssigned, service: "돌봄코치" }, clients: [c1, { ...c2, 돌봄코치AnnualLimit: -1 }],
    })],
    ["담당 아님 + 소프트 일일 한도", input({
      item: { ...notAssigned, startTime: "18:00", endTime: "21:00" },
      schedules: [shift("long", { clientId: "c1", workerId: "w3", startTime: "06:00", endTime: "16:00", hours: 10 })],
    })],
  ];

  it.each(cases)("%s — 배정이 아닌 판정은 막는 모드와 같고, 배정 실패는 '배정을 맞춘 같은 요청'의 판정을 받는다", (_name, request) => {
    const strict = validateScheduleSave(request);
    const result = warn(request);
    if (strict.ok || strict.code !== "invalid-assignment") {
      expect(result).toEqual(strict);
      return;
    }
    const oracle = validateScheduleSave(assignable(request));
    if (!oracle.ok) {
      expect(result).toEqual(oracle);
      return;
    }
    expect(result).toEqual({ ...oracle, assignmentWarnings: [expect.stringMatching(/^시나리오에 넣었습니다\. 다만 /)] });
  });

  it("표가 갈래를 고루 다룬다 — 경고로 넣는 것과 뒤 판정에 막히는 것이 함께 있다", () => {
    const outcomes = new Set(cases.map(([, request]) => {
      const result = warn(request);
      return result.ok ? (result.assignmentWarnings.length > 0 ? "ok+assignment" : "ok") : result.code;
    }));
    expect([...outcomes].sort()).toEqual([
      "annual-limit-exceeded", "daily-limit-exceeded", "inactive-client", "invalid-client-limit", "ok", "ok+assignment",
      "schedule-overlap", "unassigned-client",
    ]);
  });

  it("막는 모드(기본·\"block\")는 배정할 수 없는 인력을 그대로 막는다 — 실제 근무표", () => {
    const request = input({ item: notAssigned });
    expect(validateScheduleSave(request)).toMatchObject({ ok: false, code: "invalid-assignment" });
    expect(validateScheduleSave({ ...request, invalidAssignment: "block" })).toEqual(validateScheduleSave(request));
    expect(validateScheduleSave(input())).toMatchObject({ ok: true, assignmentWarnings: [] });
  });

  it("이유마다 한 문구 — 이름은 목록 → 수정 전 문서 → 넘겨받은 이름 순", () => {
    expect(warn(input({ item: notAssigned }))).toMatchObject({
      ok: true,
      assignmentWarnings: ["시나리오에 넣었습니다. 다만 인력 3 님은 이 대상자의 담당 지원인력이 아니라 반영할 때 막힙니다 — 관리 › 대상자에서 담당을 먼저 추가하세요."],
    });
    expect(warn(input({ item: { ...input().item, workerId: "coach" } }))).toMatchObject({
      ok: true, assignmentWarnings: [scenarioAssignmentWarning("not-worker", "코치")],
    });
    expect(warn(input({
      item: { ...input().item, id: "e1", workerId: "gone" }, previous: shift("e1", { workerId: "gone", workerName: "옛 인력" }),
    }))).toMatchObject({ ok: true, assignmentWarnings: [scenarioAssignmentWarning("worker-missing", "옛 인력")] });
    expect(warn(input({ item: { ...input().item, workerId: "gone" }, workerName: "복사한 인력" })))
      .toMatchObject({ ok: true, assignmentWarnings: [scenarioAssignmentWarning("worker-missing", "복사한 인력")] });
    expect(new Set(["not-assigned", "not-worker", "worker-inactive", "worker-missing"].map((reason) =>
      scenarioAssignmentWarning(reason as Parameters<typeof scenarioAssignmentWarning>[0], "가")))).toHaveProperty("size", 4);
  });

  it("함께 표시할 짝의 인력을 배정할 수 없어도 짝을 먼저 넣고 짝 이름으로 경고한다 — 막는 모드는 짝 때문이라고 막는다", () => {
    const partner = shift("p1", { clientId: "c2", clientName: "대상자 2", workerId: "w3", workerName: "인력 3" });
    const request = input({ item: { ...input().item, clientId: "c2", pairSupport: true }, schedules: [partner] });

    expect(validateScheduleSave(request)).toMatchObject({ ok: false, code: "invalid-assignment" });
    expect(warn(request)).toMatchObject({
      ok: true,
      partners: [partner],
      partnerSaves: [{ id: "p1", data: { workerId: "w3", pairSupport: true } }],
      assignmentWarnings: [scenarioAssignmentWarning("not-assigned", "인력 3")],
    });
  });
});

describe("scheduleWriteEditorOf", () => {
  const user = (roles: AppUser["roles"]) => ({ uid: "u1", role: roles![0], roles } as AppUser);

  it("서버와 같은 정규화 — admin이 staff보다 우선, 편집 권한이 없으면 null", () => {
    expect(scheduleWriteEditorOf(user(["staff", "admin"]))).toEqual({ uid: "u1", role: "admin" });
    expect(scheduleWriteEditorOf(user(["coach", "staff"]))).toEqual({ uid: "u1", role: "staff" });
    expect(scheduleWriteEditorOf(user(["worker"]))).toBeNull();
    expect(scheduleWriteEditorOf(null)).toBeNull();
  });
});
