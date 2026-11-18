// src/server/schedules/scheduleCheckMessages.test.ts
// 근무 창·끌기의 **사전 검증 문구 표**(3-4 3-b · 계획 5.3). 같은 상황이면 같은 문구여야 한다.
//
// 사회복지사의 사전 검증을 서버 사전 판정(dry-run)으로 옮기기 **전에** 화면 판정(`validateScheduleSave` — 검증 조회 결과로 돌린다)의
// 문구를 상황마다 고정했다. 세계는 가짜 DB(`scheduleRouteFakeDb.ts`의 `seedWorld`)이고, 화면이 들고 있을 데이터를 같은 세계에서 만든다:
//  - 대상자 목록: c1~c5(사회복지사는 c3을 팀으로 본다 — 담당은 아니다) · 인력 목록: 디렉터리처럼 활성 지원인력·주거코치(w4·w9 없음)
//  - 검증 조회: 저장할 날 ±1일의 근무 — 관리자는 대상자·근무자 축, 사회복지사는 볼 수 있는 대상자 전원(여기서는 c1~c5라 같은 근무다)
//  - 돌봄코치 연간: 근무 창이 판정을 통과한 뒤 읽는 그 해 그 대상자의 돌봄코치(전년 12/31부터)
// 화면이 모르는 것(겸직 주거코치 근무, 볼 수 없는 대상자에 잡힌 근무)은 이 표에 넣지 않는다 — 그 차이는 따로 고정한다.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());

import { routeFake, seedSchedule, seedWorld, type Shift } from "@/server/schedules/scheduleRouteFakeDb";
import { validateScheduleSave, type ScheduleSaveInput, type ScheduleSaveValidation } from "@/domain/schedule/scheduleSaveValidation";
import { shiftDate } from "@/domain/shared/dateHelpers";
import type { Client, Schedule, ScheduleWriteInput, Worker } from "@/types";

type Editor = "admin" | "staff";

interface MessageCase {
  name: string;
  /** 저장돼 있는 근무(id → 모양) */
  existing?: Record<string, Shift>;
  editor: Editor;
  /** 보낼 근무 — 수정이면 id(수정 전 문서는 `existing`에 있어야 한다) */
  item: Shift & { id?: string };
  /** 근무 창(true — 2인 짝에 표시를 붙인다)·끌기(false) */
  modal: boolean;
}

const dayRange = (date: string) => ({ from: shiftDate(date, -1), to: shiftDate(date, 1) });

function docsOf(prefix: string): Array<[string, Record<string, unknown>]> {
  return [...routeFake.docs.entries()]
    .filter(([path]) => path.startsWith(prefix))
    .map(([path, data]) => [path.slice(prefix.length), data]);
}

/** 화면의 대상자 목록 — 문서 있는 대상자 전부(사회복지사는 c3을 팀으로 본다고 둔다). */
function screenClients(): Client[] {
  return docsOf("clients/").map(([id, data]) => ({ id, ...data }) as Client);
}

/** 화면의 인력 목록 — 디렉터리(`directories/workers`)처럼 활성 지원인력·주거코치만. */
function screenWorkers(): Worker[] {
  return docsOf("users/")
    .filter(([, data]) => data.isActive === true)
    .map(([id, data]) => ({ id, ...data }) as Worker);
}

const storedSchedules = (): Schedule[] => docsOf("schedules/").map(([id, data]) => ({ id, ...data }) as Schedule);

/** 화면 검증 조회 — 저장할 날 ±1일. 사회복지사는 볼 수 있는 대상자 전원(c1~c5), 관리자는 대상자·근무자 축. */
function screenValidation(item: ScheduleWriteInput, editor: Editor): Schedule[] {
  const { from, to } = dayRange(item.date);
  return storedSchedules().filter((schedule) => schedule.date >= from && schedule.date <= to
    && (editor === "staff" || schedule.clientId === item.clientId || schedule.workerId === item.workerId));
}

/** 근무 창이 판정을 통과한 뒤 읽는 연간 돌봄코치 — 시작일의 해 기준(전년 12/31 ~ 그 해 12/31). 돌봄코치가 아니면 읽지 않는다. */
function screenAnnual(item: ScheduleWriteInput): Schedule[] | null {
  if (item.service !== "돌봄코치") return null;
  const year = Number(item.date.slice(0, 4));
  return storedSchedules().filter((schedule) => schedule.clientId === item.clientId && schedule.service === "돌봄코치"
    && schedule.date >= `${year - 1}-12-31` && schedule.date <= `${year}-12-31`);
}

function holidaySet(): Set<string> {
  const dates = docsOf("holidayIndex/").flatMap(([, data]) => Object.keys((data.dates ?? {}) as Record<string, string>));
  return new Set(dates);
}

function seedCase(testCase: MessageCase): void {
  seedWorld();
  for (const [id, shift] of Object.entries(testCase.existing ?? {})) seedSchedule(id, shift);
}

function writeInputOf(testCase: MessageCase): ScheduleWriteInput {
  return { note: "", ...testCase.item };
}

/** 화면이 판정에 넘기는 입력 — 검증 조회 결과를 `schedules`로. */
function screenSaveInput(testCase: MessageCase): ScheduleSaveInput {
  const item = writeInputOf(testCase);
  const previous = item.id ? storedSchedules().find((schedule) => schedule.id === item.id) : undefined;
  return {
    item,
    ...(previous && { previous }),
    editor: testCase.editor === "staff" ? { uid: "staff-1", role: "staff" } : { uid: "admin-1", role: "admin" },
    clients: screenClients(),
    workers: screenWorkers(),
    schedules: screenValidation(item, testCase.editor),
    holidaySet: holidaySet(),
    careCoachAnnualSchedules: screenAnnual(item),
    flagPairPartners: testCase.modal,
  };
}

/** 표에 남길 모양 — 막히면 코드·문구, 통과면 경고·함께 표시할 짝. */
function shown(result: ScheduleSaveValidation) {
  return result.ok
    ? { ok: true, hasWarning: result.hasWarning, warnings: result.warnings, partners: result.partnerSaves.map((save) => save.id) }
    : { ok: false, code: result.code, message: result.message };
}

const at = (date: string, startTime: string, endTime: string, extra: Partial<Shift> = {}) => ({ date, startTime, endTime, ...extra });
const 활동 = (clientId: string, workerId: string, time: ReturnType<typeof at>): Shift => ({ clientId, workerId, service: "활동지원", ...time });
const D = "2026-12-30";

const MESSAGE_CASES: MessageCase[] = [
  { name: "통과", editor: "staff", modal: true, item: 활동("c1", "w1", at(D, "09:00", "11:00")) },
  {
    name: "인력 축 겹침(다른 대상자)", editor: "staff", modal: true,
    existing: { e1: 활동("c2", "w1", at(D, "10:00", "12:00")) }, item: 활동("c1", "w1", at(D, "09:00", "11:00")),
  },
  {
    name: "인력 축 겹침 — 전날 밤 자정 넘김", editor: "staff", modal: false,
    existing: { e1: 활동("c2", "w1", at("2026-12-29", "22:00", "02:00", { isOvernightEnd: true })) },
    item: 활동("c1", "w1", at(D, "01:00", "03:00")),
  },
  {
    name: "대상자 축 겹침(2인 지원 안내)", editor: "staff", modal: true,
    existing: { e1: 활동("c1", "w2", at(D, "10:00", "12:00")) }, item: 활동("c1", "w1", at(D, "09:00", "11:00")),
  },
  {
    name: "대상자 축 겹침 — 2인 지원이 안 되는 서비스", editor: "staff", modal: true,
    existing: { e1: { clientId: "c1", workerId: "w2", service: "방문요양", ...at(D, "10:00", "12:00") } },
    item: { clientId: "c1", workerId: "w1", service: "방문요양", ...at(D, "09:00", "11:00") },
  },
  {
    name: "2인 동시 지원 — 짝에 표시를 함께 붙인다", editor: "staff", modal: true,
    existing: { e1: 활동("c1", "w2", at(D, "09:00", "11:00")) }, item: 활동("c1", "w1", at(D, "09:00", "11:00", { pairSupport: true })),
  },
  {
    name: "2인 동시 지원 — 짝 쪽에서 막힘(짝 인력이 다른 근무와 겹침)", editor: "staff", modal: true,
    existing: {
      e1: 활동("c1", "w2", at(D, "09:00", "11:00")),
      e2: 활동("c2", "w2", at(D, "09:00", "10:00")),
    },
    item: 활동("c1", "w1", at(D, "09:00", "11:00", { pairSupport: true })),
  },
  {
    name: "2인 정원 초과", editor: "staff", modal: true,
    existing: {
      e1: 활동("c1", "w2", at(D, "09:00", "11:00", { pairSupport: true })),
      e2: 활동("c1", "w3", at(D, "09:00", "11:00", { pairSupport: true })),
    },
    item: 활동("c1", "w1", at(D, "10:00", "11:00", { pairSupport: true })),
  },
  {
    name: "2인 표시를 풀려는데 표시된 짝과 겹침", editor: "staff", modal: true,
    existing: {
      e1: 활동("c1", "w1", at(D, "09:00", "11:00", { pairSupport: true })),
      e2: 활동("c1", "w2", at(D, "09:00", "11:00", { pairSupport: true })),
    },
    item: { ...활동("c1", "w1", at(D, "09:00", "11:00")), id: "e1" },
  },
  {
    name: "일일 한도 하드(시니어)", editor: "staff", modal: true,
    existing: { e1: { clientId: "c2", workerId: "w1", service: "시니어", ...at(D, "09:00", "11:00") } },
    item: { clientId: "c1", workerId: "w1", service: "시니어", ...at(D, "13:00", "15:00") },
  },
  {
    name: "일일 한도 소프트(활동지원 12h — 경고만)", editor: "staff", modal: true,
    existing: { e1: 활동("c2", "w1", at(D, "00:00", "10:00")) },
    item: 활동("c1", "w1", at(D, "10:00", "14:00")),
  },
  {
    name: "일일 한도 소프트 — 기관형 대상자 축(데이케어 8h)", editor: "admin", modal: false,
    existing: { e1: { clientId: "c1", workerId: "w2", service: "데이케어", ...at(D, "06:00", "13:00") } },
    item: { clientId: "c1", workerId: "w1", service: "데이케어", ...at(D, "14:00", "17:00") },
  },
  {
    name: "돌봄코치 연간 한도 초과(c1 10h)", editor: "staff", modal: true,
    existing: { e1: { clientId: "c1", workerId: "w2", service: "돌봄코치", ...at("2026-06-01", "08:00", "16:00") } },
    item: { clientId: "c1", workerId: "w1", service: "돌봄코치", ...at(D, "09:00", "12:00") },
  },
  {
    name: "돌봄코치 연간 한도 값 형식 오류(c4)", editor: "staff", modal: true,
    item: { clientId: "c4", workerId: "w1", service: "돌봄코치", ...at(D, "09:00", "10:00") },
  },
  { name: "비활성 대상자(c5)", editor: "staff", modal: true, item: 활동("c5", "w1", at(D, "09:00", "10:00")) },
  { name: "담당이 아닌 인력(w3 → c4)", editor: "staff", modal: true, item: 활동("c4", "w3", at(D, "09:00", "10:00")) },
  { name: "사용 중지된 인력(w4)", editor: "admin", modal: true, item: 활동("c1", "w4", at(D, "09:00", "10:00")) },
  { name: "지원인력 역할이 없는 인력(w5)", editor: "admin", modal: false, item: 활동("c1", "w5", at(D, "09:00", "10:00")) },
  { name: "담당하지 않는 대상자(사회복지사 → c3)", editor: "staff", modal: true, item: 활동("c3", "w1", at(D, "09:00", "10:00")) },
  {
    name: "담당하지 않는 대상자에서 옮겨 옴(수정 전 c3)", editor: "staff", modal: false,
    existing: { e1: 활동("c3", "w1", at(D, "09:00", "10:00")) },
    item: { ...활동("c1", "w1", at(D, "09:00", "10:00")), id: "e1" },
  },
  {
    name: "공백끼리는 다른 대상자와 같은 시간이어도 통과", editor: "staff", modal: true,
    existing: { e1: 활동("c2", "vacant", at(D, "09:00", "11:00")) }, item: 활동("c1", "vacant", at(D, "09:00", "11:00")),
  },
  {
    name: "자기 자신을 옮기면 옛 자리와 겹치지 않는다", editor: "staff", modal: false,
    existing: { e1: 활동("c1", "w1", at(D, "09:00", "11:00")) },
    item: { ...활동("c1", "w1", at(D, "10:00", "12:00")), id: "e1" },
  },
];

describe("사전 검증 문구 표 — 화면 판정(검증 조회 결과로)", () => {
  it("상황마다 코드·문구·경고·함께 표시할 짝", () => {
    const table = Object.fromEntries(MESSAGE_CASES.map((testCase) => {
      seedCase(testCase);
      return [testCase.name, shown(validateScheduleSave(screenSaveInput(testCase)))];
    }));
    expect(table).toMatchInlineSnapshot(`
      {
        "2인 동시 지원 — 짝 쪽에서 막힘(짝 인력이 다른 근무와 겹침)": {
          "code": "schedule-overlap",
          "message": "함께 지원하는 인력-w2 근무(09:00~11:00)를 2인 동시 지원으로 표시하지 못했습니다. 지원인력이 09:00~10:00에 이미 배정되어 있습니다.",
          "ok": false,
        },
        "2인 동시 지원 — 짝에 표시를 함께 붙인다": {
          "hasWarning": false,
          "ok": true,
          "partners": [
            "e1",
          ],
          "warnings": [],
        },
        "2인 정원 초과": {
          "code": "pair-support-capacity-exceeded",
          "message": "대상자가 09:00~11:00에 이미 2명이 함께 지원하고 있습니다. 2인 동시 지원은 2명까지입니다.",
          "ok": false,
        },
        "2인 표시를 풀려는데 표시된 짝과 겹침": {
          "code": "schedule-overlap",
          "message": "2인 동시 지원을 풀려면 함께 지원하는 근무의 시간을 먼저 바꾸거나 삭제하세요.",
          "ok": false,
        },
        "공백끼리는 다른 대상자와 같은 시간이어도 통과": {
          "hasWarning": false,
          "ok": true,
          "partners": [],
          "warnings": [],
        },
        "담당이 아닌 인력(w3 → c4)": {
          "code": "invalid-assignment",
          "message": "인력-w3 님은 이 대상자의 담당 지원인력이 아닙니다. 관리 › 대상자에서 담당을 확인해 주세요.",
          "ok": false,
        },
        "담당하지 않는 대상자(사회복지사 → c3)": {
          "code": "unassigned-client",
          "message": "담당하지 않는 대상자의 일정을 수정할 수 없습니다.",
          "ok": false,
        },
        "담당하지 않는 대상자에서 옮겨 옴(수정 전 c3)": {
          "code": "unassigned-client",
          "message": "담당하지 않는 대상자의 일정을 수정할 수 없습니다.",
          "ok": false,
        },
        "대상자 축 겹침 — 2인 지원이 안 되는 서비스": {
          "code": "schedule-overlap",
          "message": "대상자가 10:00~12:00에 이미 다른 근무가 있습니다. (방문요양)",
          "ok": false,
        },
        "대상자 축 겹침(2인 지원 안내)": {
          "code": "schedule-overlap",
          "message": "대상자가 10:00~12:00에 이미 다른 근무가 있습니다. (활동지원) 두 명이 함께 지원해야 하는 경우에만 근무 창에서 '2인 동시 지원'을 체크하세요.",
          "ok": false,
        },
        "돌봄코치 연간 한도 값 형식 오류(c4)": {
          "code": "invalid-client-limit",
          "message": "대상자의 돌봄코치 연간 한도 값이 올바르지 않습니다. 관리 › 대상자에서 고쳐 주세요.",
          "ok": false,
        },
        "돌봄코치 연간 한도 초과(c1 10h)": {
          "code": "annual-limit-exceeded",
          "message": "연간 한도 10시간을 초과합니다. (남은 시간 2.5시간)",
          "ok": false,
        },
        "비활성 대상자(c5)": {
          "code": "inactive-client",
          "message": "비활성화된 대상자입니다. 대상자 목록을 새로고침해 주세요.",
          "ok": false,
        },
        "사용 중지된 인력(w4)": {
          "code": "invalid-assignment",
          "message": "선택한 지원인력 님은 사용 중지됐거나 지원인력 목록에 없어 배정할 수 없습니다.",
          "ok": false,
        },
        "인력 축 겹침 — 전날 밤 자정 넘김": {
          "code": "schedule-overlap",
          "message": "지원인력이 22:00~02:00에 이미 배정되어 있습니다.",
          "ok": false,
        },
        "인력 축 겹침(다른 대상자)": {
          "code": "schedule-overlap",
          "message": "지원인력이 10:00~12:00에 이미 배정되어 있습니다.",
          "ok": false,
        },
        "일일 한도 소프트 — 기관형 대상자 축(데이케어 8h)": {
          "hasWarning": true,
          "ok": true,
          "partners": [],
          "warnings": [
            "일일 8시간을 초과합니다. (현재 7시간 + 신규 3.0시간)",
          ],
        },
        "일일 한도 소프트(활동지원 12h — 경고만)": {
          "hasWarning": true,
          "ok": true,
          "partners": [],
          "warnings": [
            "일일 12시간을 초과합니다. (현재 10시간 + 신규 4.0시간)",
          ],
        },
        "일일 한도 하드(시니어)": {
          "code": "daily-limit-exceeded",
          "message": "일일 3시간을 초과합니다. (현재 2시간 + 신규 2.0시간)",
          "ok": false,
        },
        "자기 자신을 옮기면 옛 자리와 겹치지 않는다": {
          "hasWarning": false,
          "ok": true,
          "partners": [],
          "warnings": [],
        },
        "지원인력 역할이 없는 인력(w5)": {
          "code": "invalid-assignment",
          "message": "인력-w5 님은 지원인력 역할이 없어 배정할 수 없습니다.",
          "ok": false,
        },
        "통과": {
          "hasWarning": false,
          "ok": true,
          "partners": [],
          "warnings": [],
        },
      }
    `);
  });
});
