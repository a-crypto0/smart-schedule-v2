import { describe, expect, it } from "vitest";
import { buildWorkerFilterOptions } from "@/features/calendar/components/helpers/workerFilterOptions";
import type { Client, Schedule, Worker } from "@/types";

const worker = (id: string, name: string, role: "worker" | "coach" = "worker"): Worker => ({
  id, name, role, roles: [role], isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
} as Worker);

const client = (id: string, name: string, assignedStaffIds: string[]): Client => ({
  id, name, assignedStaffIds, isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
});

const schedule = (over: Partial<Schedule>): Schedule => ({
  id: "s1",
  date: "2026-10-05",
  clientId: "c1",
  clientName: "대상자",
  service: "활동지원",
  workerId: "w1",
  workerName: "인력",
  startTime: "09:00",
  endTime: "12:00",
  hours: 3,
  note: "",
  createdBy: "admin",
  updatedBy: "admin",
  createdAt: "",
  updatedAt: "",
  ...over,
});

const base = {
  workers: [worker("w1", "김가순"), worker("w2", "김정우"), worker("w3", "박한나")],
  coaches: [worker("k1", "코치", "coach")],
  clients: [client("c1", "이영호", ["w1", "w2"]), client("c2", "김덕연", ["w3"])],
  selectedClientIds: [] as string[],
  monthSchedules: [] as Schedule[],
  selectedWorkerIds: [] as string[],
};

const names = (list: Worker[]) => list.map((w) => w.name);

describe("buildWorkerFilterOptions", () => {
  it("shows the whole directory when no client is selected", () => {
    // 좁힐 근거가 없다 — 대상자를 안 골랐으면 종전처럼 전부 보여준다.
    expect(names(buildWorkerFilterOptions(base))).toEqual(["김가순", "김정우", "박한나", "코치"]);
  });

  it("narrows to the selected client's assigned workers", () => {
    const options = buildWorkerFilterOptions({ ...base, selectedClientIds: ["c1"] });

    expect(names(options)).toEqual(["김가순", "김정우", "코치"]);
  });

  it("unions the assignments when several clients are selected", () => {
    const options = buildWorkerFilterOptions({ ...base, selectedClientIds: ["c1", "c2"] });

    expect(names(options)).toEqual(["김가순", "김정우", "박한나", "코치"]);
  });

  it("keeps a worker who has this month's shifts even after losing the assignment", () => {
    // 배정이 바뀌어 담당에서 빠졌어도 카드는 달력에 남아 있다 —
    // 목록에서 지우면 그 카드를 필터로 집을 방법이 사라진다.
    const options = buildWorkerFilterOptions({
      ...base,
      selectedClientIds: ["c1"],
      monthSchedules: [schedule({ clientId: "c1", workerId: "w3" })],
    });

    expect(names(options)).toContain("박한나");
  });

  it("ignores shifts that belong to a client outside the selection", () => {
    const options = buildWorkerFilterOptions({
      ...base,
      selectedClientIds: ["c1"],
      monthSchedules: [schedule({ clientId: "c2", workerId: "w3" })],
    });

    expect(names(options)).not.toContain("박한나");
  });

  it("keeps an already-selected worker so the filter can still be cleared", () => {
    // 목록에서 사라지면 해제할 수도 없다 — 아무 근무도 안 보이는 상태에 갇힌다.
    const options = buildWorkerFilterOptions({
      ...base,
      selectedClientIds: ["c1"],
      selectedWorkerIds: ["w3"],
    });

    expect(names(options)).toContain("박한나");
  });

  it("keeps 주거코치 regardless of the client selection", () => {
    // 주거코치 근무는 coachId로만 좁힌다 — 대상자 배정과 무관하다.
    const options = buildWorkerFilterOptions({ ...base, selectedClientIds: ["c2"] });

    expect(names(options)).toEqual(["박한나", "코치"]);
  });

  it("lists a 겸직 account once, not twice", () => {
    // subscribeWorkers는 worker·coach 역할을 모두 돌려주므로 두 디렉터리가 겹친다.
    const both = worker("w1", "김가순");
    const options = buildWorkerFilterOptions({ ...base, workers: [both], coaches: [both] });

    expect(names(options)).toEqual(["김가순"]);
  });

  it("sorts by name in Korean collation", () => {
    const options = buildWorkerFilterOptions({
      ...base,
      workers: [worker("a", "박철수"), worker("b", "김영희"), worker("c", "이한나")],
      coaches: [],
    });

    expect(names(options)).toEqual(["김영희", "박철수", "이한나"]);
  });

  it("returns an empty list when the selected client has nobody attached", () => {
    const options = buildWorkerFilterOptions({
      ...base,
      coaches: [],
      clients: [client("c3", "새 대상자", [])],
      selectedClientIds: ["c3"],
    });

    expect(options).toEqual([]);
  });
});
