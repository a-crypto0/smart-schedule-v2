// src/services/api-contract.test.ts
// 서비스가 서버 API를 부르는 **모양**을 고정한다 — 주소·메서드·헤더·본문 직렬화·성공 결과·오류 문구.
//
// 서비스 21개 파일이 인증 fetch·오류 본문 해석·청크 루프를 각자 손으로 쓰던 것을 `api-client` 한 곳으로
// 모을 때(A4-012), 같은 입력에 같은 요청이 나가고 같은 결과·같은 오류가 돌아오는지 이 표 하나로 확인한다.
// 표에 없는 fetch가 서비스에 생기면 구조 테스트("services의 fetch는 api-client에서만")가 막는다.
//
// 오류 문구 규칙(종전 그대로):
//  - code: 서버가 `{ error: 코드 }`를 실으면 그 코드, 없으면 서비스마다 정한 문구(`fallback`).
//  - status: 본문을 보지 않고 상태 코드로 만든 진단 코드(`client-search-429` 같은).
//  - mapped: AI 서비스 — 코드를 한국어 문구로 바꾼다(코드가 없으면 기본 문구).
// ⚠️ 본문이 JSON이 아닐 때(Vercel 413·502·504 HTML)도 `fallback`이어야 한다 — 예전에는 20곳이
// 본문을 보호 없이 읽어 SyntaxError 문구가 사용자에게 갔다(A4-011, 맨 아래 블록).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ getIdToken: vi.fn(async () => "tok") }));
const history = vi.hoisted(() => ({ invalidated: [] as Array<string[] | undefined> }));

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: auth.getIdToken } } }));
vi.mock("@/lib/firestore", () => ({ db: {} }));
vi.mock("firebase/firestore", () => {
  const noop = vi.fn();
  return {
    collection: noop, doc: noop, documentId: noop, getCountFromServer: noop, getDoc: noop, getDocs: noop,
    getDocsFromServer: noop, limit: noop, onSnapshot: vi.fn(() => () => {}), orderBy: noop, query: noop, where: noop,
  };
});
vi.mock("@/utils/subscriptionError", () => ({ notifySubscriptionError: () => {} }));
vi.mock("@/utils/scheduleHistoryCache", () => ({
  invalidateHistoricalScheduleCache: (months?: string[]) => { history.invalidated.push(months); },
}));

import { fetchMonthlyUsage } from "./monthly-usage.service";
import { deleteHouseCoachShift, saveHouseCoachConfig, saveHouseCoachShift, saveHouseCoachShiftsBatch } from "./house-coach.service";
import { saveMonthlyRate } from "./monthly-rate.service";
import { saveTeamConfig } from "./team-config.service";
import { searchClients } from "./client-search.service";
import { fetchPayrollSummary, fetchSelfPaySummary } from "./report.service";
import { requestSignup } from "./signup.service";
import { deleteTodo, deleteTodosBatch, saveTodo, saveTodosBatch, toggleTodoDone } from "./todo.service";
import { addHoliday, deleteHoliday, isHolidayApiKeyConfigured, saveApiKey } from "./holiday.service";
import { deletePattern, savePattern, togglePatternActive } from "./pattern.service";
import { fetchAiConfigured, parseAvailabilityText } from "./ai-parse.service";
import { fetchRosterAiConfigured } from "./ai-roster.service";
import { deleteClient, hardDeleteClient, saveClient, saveClientsBatch } from "./client.service";
import {
  changeOwnPassword, checkAccountConsistency, createAccount, fetchDataResetState, resetAccountPassword, resetApplicationData, resolveSignupRequest,
  toggleUserActive, updateAccount,
} from "./account.service";
import { deleteUnitPrice, saveUnitPrice, saveUnitPricesBatch } from "./unit-price.service";
import {
  deleteSchedulesBatch, fetchSchedulesByWorkers, fetchWorkerMonthSummary, saveSchedule, saveSchedulesBatch,
} from "./schedule.service";
import { deleteStaffAttendance, saveStaffAttendance, saveStaffLeaveEntitlement } from "./staff-attendance.service";
import { fetchFirestoreUsageToday } from "./firestore-usage.service";
import {
  clearMonthUnavailability, fetchWorkerAvailability, saveMonthUnavailability, saveWeeklyAvailability,
  unsetWeeklyAvailability,
} from "./worker-availability.service";
import { deleteScenario, saveScenario } from "./scenario.service";

const AUTH = { Authorization: "Bearer tok" };
const JSON_AUTH = { "Content-Type": "application/json", Authorization: "Bearer tok" };

interface ExpectedRequest {
  url: string;
  method?: string;
  headers: Record<string, string>;
  /** JSON 본문(파싱해서 비교). 없으면 본문 키가 없어야 한다. */
  json?: unknown;
  cache?: string;
}

type Failure =
  | { kind: "code"; fallback: string }
  | { kind: "status"; message: (status: number) => string }
  | { kind: "mapped"; code: string; message: string; fallback: string };

interface Case {
  name: string;
  run: () => Promise<unknown>;
  requests: ExpectedRequest[];
  /** 성공 응답 본문(모든 요청에 같은 본문)과 기대 결과 */
  okReply?: unknown;
  result?: unknown;
  failure: Failure;
}

type Reply = { status: number; json?: unknown; text?: string };
const net = { calls: [] as Array<{ url: string; init?: RequestInit }>, reply: { status: 200, json: {} } as Reply };

function respond(reply: Reply): Response {
  return new Response(reply.text ?? JSON.stringify(reply.json ?? {}), { status: reply.status });
}

/** 비교용으로 요청을 펼친다. init의 키 목록도 남겨 엉뚱한 옵션(signal 등)이 붙지 않았는지 본다. */
function described(call: { url: string; init?: RequestInit }) {
  const init = call.init ?? {};
  const body = init.body;
  return {
    url: call.url,
    keys: Object.keys(init).sort(),
    method: init.method,
    headers: init.headers,
    json: typeof body === "string" ? JSON.parse(body) : body,
    cache: init.cache,
  };
}

function expectedOf(request: ExpectedRequest) {
  const keys = ["headers", ...(request.method ? ["method"] : []), ...("json" in request ? ["body"] : []), ...(request.cache ? ["cache"] : [])];
  return {
    url: request.url,
    keys: keys.sort(),
    method: request.method,
    headers: request.headers,
    json: request.json,
    cache: request.cache,
  };
}

const items200 = Array.from({ length: 201 }, (_, index) => `id-${index}`);
const SHIFT = { coachId: "h1", date: "2026-03-02", startTime: "09:00", endTime: "18:00" } as never;
const TODO = { date: "2026-03-02", title: "할 일", clientId: "c1", isDone: false } as never;
const PATTERN = { clientId: "c1", workerId: "w1", service: "활동지원", isActive: true } as never;
const PRICE = { year: 2026, service: "방문요양", minMinutes: 30, price: 1000 } as never;
const ATTENDANCE = { staffId: "s1", staffName: "가", date: "2026-03-02", type: "연차", note: "" } as never;
const SCHEDULE = { clientId: "c1", workerId: "w1", date: "2026-03-02", startTime: "09:00", endTime: "12:00", service: "활동지원" } as never;

const cases: Case[] = [
  { name: "fetchMonthlyUsage",
    run: () => fetchMonthlyUsage(2026, { refresh: true, throughMonth: 3 }),
    requests: [{ url: "/api/reports/monthly-usage?year=2026&refresh=1&through=3", headers: AUTH }],
    okReply: { entries: [{ month: "2026-01" }], pendingMonths: ["2026-02"] },
    result: { entries: [{ month: "2026-01" }], pendingMonths: ["2026-02"] },
    failure: { kind: "code", fallback: "Failed to load monthly usage" },
  },
  { name: "saveHouseCoachConfig",
    run: () => saveHouseCoachConfig({ presets: [] } as never),
    requests: [{ url: "/api/house-coach-config", method: "PUT", headers: JSON_AUTH, json: { presets: [] } }],
    failure: { kind: "code", fallback: "Failed to save house coach config" },
  },
  { name: "saveHouseCoachShift",
    run: () => saveHouseCoachShift(SHIFT, "h-1"),
    requests: [{ url: "/api/house-coach-shifts", method: "POST", headers: JSON_AUTH, json: { items: [{ ...(SHIFT as object), id: "h-1" }] } }],
    failure: { kind: "code", fallback: "Failed to save house coach shifts" },
  },
  { name: "saveHouseCoachShiftsBatch + deleteIds",
    run: () => saveHouseCoachShiftsBatch([SHIFT], { deleteIds: ["old"] }),
    requests: [{ url: "/api/house-coach-shifts", method: "POST", headers: JSON_AUTH, json: { items: [SHIFT], deleteIds: ["old"] } }],
    failure: { kind: "code", fallback: "Failed to save house coach shifts" },
  },
  { name: "deleteHouseCoachShift",
    run: () => deleteHouseCoachShift("h-1"),
    requests: [{ url: "/api/house-coach-shifts", method: "DELETE", headers: JSON_AUTH, json: { ids: ["h-1"] } }],
    failure: { kind: "code", fallback: "Failed to delete house coach shifts" },
  },
  { name: "saveMonthlyRate",
    run: () => saveMonthlyRate({ scope: "coach", year: 2026, month: 3, defaultRate: 10000, rates: { h1: 11000 } } as never),
    requests: [{ url: "/api/monthly-rates", method: "POST", headers: JSON_AUTH, json: { scope: "coach", year: 2026, month: 3, defaultRate: 10000, rates: { h1: 11000 } } }],
    failure: { kind: "code", fallback: "Failed to save monthly rates" },
  },
  { name: "saveTeamConfig",
    run: () => saveTeamConfig(["1팀"]),
    requests: [{ url: "/api/team-config", method: "PUT", headers: JSON_AUTH, json: { teams: ["1팀"] } }],
    failure: { kind: "code", fallback: "Failed to save team config" },
  },
  { name: "searchClients",
    run: () => searchClients(" 홍길 "),
    requests: [{ url: `/api/clients/search?q=${encodeURIComponent("홍길")}`, headers: AUTH }],
    okReply: { clients: [{ id: "c1", name: "홍길동" }] },
    result: [{ id: "c1", name: "홍길동" }],
    failure: { kind: "status", message: (status) => `client-search-${status}` },
  },
  { name: "fetchPayrollSummary",
    run: () => fetchPayrollSummary(2026, 3, { refresh: true }),
    requests: [{ url: "/api/reports/payroll?year=2026&month=3&refresh=1", headers: AUTH }],
    okReply: { summary: { rows: [] } },
    result: { rows: [] },
    failure: { kind: "code", fallback: "Failed to load report" },
  },
  { name: "fetchSelfPaySummary",
    run: () => fetchSelfPaySummary(2026, 3),
    requests: [{ url: "/api/reports/self-pay?year=2026&month=3", headers: AUTH }],
    okReply: { summary: { rows: [1] } },
    result: { rows: [1] },
    failure: { kind: "code", fallback: "Failed to load report" },
  },
  { name: "requestSignup (인증 없음)",
    run: () => requestSignup({ loginId: "a", password: "pw", name: "가" }),
    requests: [{ url: "/api/signup", method: "POST", headers: { "Content-Type": "application/json" }, json: { loginId: "a", password: "pw", name: "가" } }],
    failure: { kind: "code", fallback: "signup-failed" },
  },
  { name: "saveTodo",
    run: () => saveTodo(TODO, "t-1"),
    requests: [{ url: "/api/todos", method: "POST", headers: JSON_AUTH, json: { items: [{ ...(TODO as object), id: "t-1" }] } }],
    failure: { kind: "code", fallback: "Failed to save todos" },
  },
  { name: "saveTodosBatch (청크 없음)",
    run: () => saveTodosBatch([TODO, TODO]),
    requests: [{ url: "/api/todos", method: "POST", headers: JSON_AUTH, json: { items: [TODO, TODO] } }],
    failure: { kind: "code", fallback: "Failed to save todos" },
  },
  { name: "deleteTodo",
    run: () => deleteTodo("t-1"),
    requests: [{ url: "/api/todos", method: "DELETE", headers: JSON_AUTH, json: { ids: ["t-1"] } }],
    failure: { kind: "code", fallback: "Failed to delete todos" },
  },
  { name: "deleteTodosBatch (200건씩)",
    run: () => deleteTodosBatch(items200),
    requests: [
      { url: "/api/todos", method: "DELETE", headers: JSON_AUTH, json: { ids: items200.slice(0, 200) } },
      { url: "/api/todos", method: "DELETE", headers: JSON_AUTH, json: { ids: items200.slice(200) } },
    ],
    failure: { kind: "code", fallback: "Failed to delete todos" },
  },
  { name: "toggleTodoDone",
    run: () => toggleTodoDone("t-1", true),
    requests: [{ url: "/api/todos/t-1/done", method: "PATCH", headers: JSON_AUTH, json: { isDone: true } }],
    failure: { kind: "code", fallback: "Failed to update todo" },
  },
  // B5-027: 키 원문 대신 "저장됨" 여부만 받는다 — 브라우저는 settings/apiConfig를 읽지 않는다.
  { name: "isHolidayApiKeyConfigured",
    run: () => isHolidayApiKeyConfigured(),
    requests: [{ url: "/api/holidays/api-key", headers: AUTH }],
    okReply: { configured: true },
    result: true,
    failure: { kind: "code", fallback: "Failed to read holiday API key status" },
  },
  { name: "saveApiKey",
    run: () => saveApiKey("key"),
    requests: [{ url: "/api/holidays", method: "PUT", headers: JSON_AUTH, json: { holidayApiKey: "key" } }],
    failure: { kind: "code", fallback: "Failed to save holiday API key" },
  },
  { name: "addHoliday",
    run: () => addHoliday("2026-03-01", "삼일절"),
    requests: [{ url: "/api/holidays", method: "POST", headers: JSON_AUTH, json: { items: [{ date: "2026-03-01", name: "삼일절", isManual: true }] } }],
    okReply: { changedDates: ["2026-03-01"] },
    result: ["2026-03-01"],
    failure: { kind: "code", fallback: "Failed to save holidays" },
  },
  { name: "deleteHoliday",
    run: () => deleteHoliday("2026-03-01"),
    requests: [{ url: "/api/holidays", method: "DELETE", headers: JSON_AUTH, json: { ids: ["2026-03-01"] } }],
    failure: { kind: "code", fallback: "Failed to delete holiday" },
  },
  { name: "togglePatternActive",
    run: () => togglePatternActive("p-1", false),
    requests: [{ url: "/api/patterns/p-1/active", method: "PATCH", headers: JSON_AUTH, json: { isActive: false } }],
    failure: { kind: "code", fallback: "Failed to update pattern" },
  },
  { name: "savePattern",
    run: () => savePattern(PATTERN, "p-1"),
    requests: [{ url: "/api/patterns", method: "POST", headers: JSON_AUTH, json: { items: [{ ...(PATTERN as object), id: "p-1" }] } }],
    failure: { kind: "code", fallback: "Failed to save patterns" },
  },
  { name: "deletePattern",
    run: () => deletePattern("p-1"),
    requests: [{ url: "/api/patterns", method: "DELETE", headers: JSON_AUTH, json: { ids: ["p-1"] } }],
    failure: { kind: "code", fallback: "Failed to delete patterns" },
  },
  { name: "parseAvailabilityText",
    run: () => parseAvailabilityText({ text: "15일 불가", year: 2026, month: 3, candidates: [{ id: "w1", name: "가" }] }),
    requests: [{ url: "/api/ai/parse-availability", method: "POST", headers: JSON_AUTH, json: { text: "15일 불가", year: 2026, month: 3, candidates: [{ id: "w1", name: "가" }] } }],
    okReply: { entries: [] },
    result: { entries: [] },
    failure: {
      kind: "mapped",
      code: "ai-provider-timeout",
      message: "Gemini 응답 시간이 초과되었습니다. 문장을 나눠 다시 시도해 주세요. 달력에서 직접 입력할 수 있습니다.",
      fallback: "자연어 해석에 실패했습니다. 달력에서 직접 입력할 수 있습니다.",
    },
  },
  { name: "saveClient",
    run: () => saveClient({ name: "가" }, "c-1", { deleteFields: ["memo"] }),
    requests: [{ url: "/api/clients", method: "POST", headers: JSON_AUTH, json: { items: [{ id: "c-1", data: { name: "가" }, deleteFields: ["memo"] }] } }],
    failure: { kind: "code", fallback: "Failed to save client" },
  },
  { name: "saveClientsBatch",
    run: () => saveClientsBatch([{ data: { name: "가" } }, { data: { name: "나" }, id: "c-2" }]),
    requests: [{ url: "/api/clients", method: "POST", headers: JSON_AUTH, json: { items: [{ data: { name: "가" } }, { data: { name: "나" }, id: "c-2" }] } }],
    failure: { kind: "code", fallback: "Failed to save clients" },
  },
  { name: "deleteClient",
    run: () => deleteClient("c-1"),
    requests: [{ url: "/api/clients", method: "DELETE", headers: JSON_AUTH, json: { ids: ["c-1"] } }],
    failure: { kind: "code", fallback: "Failed to delete client" },
  },
  { name: "hardDeleteClient",
    run: () => hardDeleteClient("c-1"),
    requests: [{ url: "/api/clients", method: "DELETE", headers: JSON_AUTH, json: { ids: ["c-1"], mode: "hard" } }],
    failure: { kind: "code", fallback: "Failed to delete client" },
  },
  { name: "createAccount",
    run: () => createAccount("kim", "pw123456", "김", ["worker"], { organizations: ["센터"], memo: "메모" }),
    requests: [{ url: "/api/admin/accounts", method: "POST", headers: JSON_AUTH, json: { loginId: "kim", password: "pw123456", name: "김", roles: ["worker"], organizations: ["센터"], memo: "메모" } }],
    failure: { kind: "code", fallback: "Failed to create account" },
  },
  { name: "updateAccount",
    run: () => updateAccount("u-1", { name: "김", teams: ["1팀"] }),
    requests: [{ url: "/api/admin/users/u-1", method: "PATCH", headers: JSON_AUTH, json: { name: "김", teams: ["1팀"] } }],
    failure: { kind: "code", fallback: "Failed to update account" },
  },
  { name: "changeOwnPassword",
    run: () => changeOwnPassword("new-password"),
    requests: [{ url: "/api/account/password", method: "POST", headers: JSON_AUTH, json: { newPassword: "new-password" } }],
    failure: { kind: "code", fallback: "Failed to change password" },
  },
  { name: "resolveSignupRequest",
    run: () => resolveSignupRequest("u-1", "approve", ["staff"]),
    requests: [{ url: "/api/admin/users/u-1/approval", method: "POST", headers: JSON_AUTH, json: { action: "approve", roles: ["staff"] } }],
    failure: { kind: "code", fallback: "Failed to resolve signup request" },
  },
  { name: "toggleUserActive",
    run: () => toggleUserActive("u-1", false),
    requests: [{ url: "/api/admin/users/u-1/active", method: "PATCH", headers: JSON_AUTH, json: { isActive: false } }],
    failure: { kind: "code", fallback: "Failed to update account" },
  },
  { name: "resetAccountPassword",
    run: () => resetAccountPassword("u-1"),
    requests: [{ url: "/api/admin/reset-password", method: "POST", headers: JSON_AUTH, json: { uid: "u-1" } }],
    okReply: { newPassword: "temp-1234" },
    result: "temp-1234",
    failure: { kind: "code", fallback: "Failed to reset password" },
  },
  { name: "resetApplicationData",
    run: () => resetApplicationData("초기화"),
    requests: [{ url: "/api/admin/data-reset", method: "POST", headers: JSON_AUTH, json: { confirmText: "초기화" } }],
    failure: { kind: "code", fallback: "data-reset-failed" },
  },
  { name: "fetchDataResetState",
    run: () => fetchDataResetState(),
    requests: [{ url: "/api/admin/data-reset", headers: AUTH }],
    okReply: { state: { status: "running", currentCollectionIndex: 2 } },
    result: { status: "running", currentCollectionIndex: 2 },
    failure: { kind: "code", fallback: "data-reset-state-failed" },
  },
  { name: "checkAccountConsistency", run: () => checkAccountConsistency(), requests: [{ url: "/api/admin/accounts", headers: AUTH }],
    okReply: { consistent: true, issues: [] }, result: { consistent: true, issues: [] },
    failure: { kind: "code", fallback: "account-check-failed" } },
  { name: "saveUnitPrice",
    run: () => saveUnitPrice(PRICE, "u-1"),
    requests: [{ url: "/api/unit-prices", method: "POST", headers: JSON_AUTH, json: { items: [{ ...(PRICE as object), id: "u-1" }] } }],
    failure: { kind: "code", fallback: "Failed to save unit prices" },
  },
  { name: "saveUnitPricesBatch (200건씩)",
    run: () => saveUnitPricesBatch(items200.map(() => PRICE)),
    requests: [
      { url: "/api/unit-prices", method: "POST", headers: JSON_AUTH, json: { items: items200.slice(0, 200).map(() => PRICE) } },
      { url: "/api/unit-prices", method: "POST", headers: JSON_AUTH, json: { items: [PRICE] } },
    ],
    failure: { kind: "code", fallback: "Failed to save unit prices" },
  },
  { name: "deleteUnitPrice",
    run: () => deleteUnitPrice("u-1"),
    requests: [{ url: "/api/unit-prices", method: "DELETE", headers: JSON_AUTH, json: { ids: ["u-1"] } }],
    failure: { kind: "code", fallback: "Failed to delete unit prices" },
  },
  { name: "saveSchedule",
    run: () => saveSchedule(SCHEDULE, "s-1"),
    requests: [{ url: "/api/schedules", method: "POST", headers: JSON_AUTH, json: { items: [{ ...(SCHEDULE as object), id: "s-1" }] } }],
    okReply: { affectedMonths: ["2026-03"] },
    failure: { kind: "code", fallback: "Failed to save schedules" },
  },
  { name: "deleteSchedulesBatch (150건씩)",
    run: () => deleteSchedulesBatch(items200),
    requests: [
      { url: "/api/schedules", method: "DELETE", headers: JSON_AUTH, json: { ids: items200.slice(0, 150) } },
      { url: "/api/schedules", method: "DELETE", headers: JSON_AUTH, json: { ids: items200.slice(150) } },
    ],
    okReply: { affectedMonths: ["2026-03"] },
    failure: { kind: "code", fallback: "Failed to delete schedules" },
  },
  { name: "fetchSchedulesByWorkers (30명씩)",
    run: () => fetchSchedulesByWorkers(items200.slice(0, 31), 2026, 3),
    requests: [
      { url: `/api/schedules/by-workers?${new URLSearchParams({ year: "2026", month: "3", workerIds: items200.slice(0, 30).join(",") })}`, headers: AUTH },
      { url: "/api/schedules/by-workers?year=2026&month=3&workerIds=id-30", headers: AUTH },
    ],
    okReply: { shifts: [{ date: "2026-03-02" }] },
    result: [{ date: "2026-03-02" }, { date: "2026-03-02" }],
    failure: { kind: "status", message: () => "인력 근무 조회에 실패했습니다." },
  },
  { name: "fetchWorkerMonthSummary",
    run: () => fetchWorkerMonthSummary("w-1", 2026, 3),
    requests: [{ url: "/api/schedules/worker-summary?workerId=w-1&year=2026&month=3", headers: AUTH }],
    okReply: { rows: [] },
    result: { rows: [] },
    failure: { kind: "status", message: () => "대상자별 현황 조회에 실패했습니다." },
  },
  { name: "saveStaffAttendance",
    run: () => saveStaffAttendance(ATTENDANCE, "a-1"),
    requests: [{ url: "/api/staff-attendance", method: "POST", headers: JSON_AUTH, json: { items: [{ ...(ATTENDANCE as object), id: "a-1" }] } }],
    failure: { kind: "code", fallback: "Failed to save staff attendance" },
  },
  { name: "saveStaffLeaveEntitlement",
    run: () => saveStaffLeaveEntitlement("s-1", 15),
    requests: [{ url: "/api/staff-attendance", method: "PUT", headers: JSON_AUTH, json: { staffId: "s-1", days: 15 } }],
    failure: { kind: "code", fallback: "Failed to save leave entitlement" },
  },
  { name: "deleteStaffAttendance",
    run: () => deleteStaffAttendance("a-1"),
    requests: [{ url: "/api/staff-attendance", method: "DELETE", headers: JSON_AUTH, json: { ids: ["a-1"] } }],
    failure: { kind: "code", fallback: "Failed to delete staff attendance" },
  },
  { name: "fetchFirestoreUsageToday (no-store)",
    run: () => fetchFirestoreUsageToday(),
    requests: [{ url: "/api/admin/read-usage", headers: AUTH, cache: "no-store" }],
    okReply: { reads: 10 },
    result: { reads: 10 },
    failure: { kind: "status", message: (status) => `read-usage-${status}` },
  },
  { name: "fetchWorkerAvailability",
    run: () => fetchWorkerAvailability("2026-03"),
    requests: [{ url: "/api/worker-availability?month=2026-03", headers: AUTH }],
    okReply: { weekly: { byWorker: { w1: { mon: [] } } }, month: { blocks: {} } },
    result: { weeklyByWorker: { w1: { mon: [] } }, month: { blocks: {} } },
    failure: { kind: "code", fallback: "가용성을 불러오지 못했습니다." },
  },
  { name: "saveMonthUnavailability",
    run: () => saveMonthUnavailability("w-1", "2026-03", []),
    requests: [{ url: "/api/worker-availability", method: "PUT", headers: JSON_AUTH, json: { workerId: "w-1", monthKey: "2026-03", blocks: [] } }],
    failure: { kind: "code", fallback: "가용성을 저장하지 못했습니다." },
  },
  { name: "saveWeeklyAvailability",
    run: () => saveWeeklyAvailability("w-1", {}),
    requests: [{ url: "/api/worker-availability", method: "PUT", headers: JSON_AUTH, json: { workerId: "w-1", weekly: {} } }],
    failure: { kind: "code", fallback: "가용성을 저장하지 못했습니다." },
  },
  { name: "unsetWeeklyAvailability",
    run: () => unsetWeeklyAvailability("w-1"),
    requests: [{ url: "/api/worker-availability", method: "PUT", headers: JSON_AUTH, json: { workerId: "w-1", weekly: null } }],
    failure: { kind: "code", fallback: "가용성을 저장하지 못했습니다." },
  },
  { name: "clearMonthUnavailability",
    run: () => clearMonthUnavailability("w-1", "2026-03"),
    requests: [{ url: "/api/worker-availability", method: "DELETE", headers: JSON_AUTH, json: { workerId: "w-1", monthKey: "2026-03" } }],
    failure: { kind: "code", fallback: "가용성을 저장하지 못했습니다." },
  },
  { name: "saveScenario",
    run: () => saveScenario({ year: 2026, month: 3, name: "안" } as never),
    requests: [{ url: "/api/schedule-scenarios", method: "POST", headers: JSON_AUTH, json: { year: 2026, month: 3, name: "안" } }],
    okReply: { id: "sc-1" },
    result: "sc-1",
    failure: { kind: "code", fallback: "Failed to save scenario" },
  },
  { name: "deleteScenario",
    run: () => deleteScenario("sc-1"),
    requests: [{ url: "/api/schedule-scenarios", method: "DELETE", headers: JSON_AUTH, json: { id: "sc-1" } }],
    failure: { kind: "code", fallback: "Failed to delete scenario" },
  },
];

beforeEach(() => {
  net.calls = [];
  net.reply = { status: 200, json: {} };
  history.invalidated = [];
  auth.getIdToken.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    net.calls.push({ url: String(url), init });
    return respond(net.reply);
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("서비스 API 호출 모양 — 성공", () => {
  it.each(cases.map((testCase) => [testCase.name, testCase] as const))("%s", async (_name, testCase) => {
    net.reply = { status: 200, json: testCase.okReply ?? {} };
    const result = await testCase.run();
    expect(net.calls.map(described)).toEqual(testCase.requests.map(expectedOf));
    if ("result" in testCase) expect(result).toEqual(testCase.result);
    // 인증이 필요한 요청은 토큰을 작업당 **한 번** 받는다(청크 루프도 같은 토큰).
    expect(auth.getIdToken).toHaveBeenCalledTimes(testCase.requests[0].headers.Authorization ? 1 : 0);
  });
});

describe("서비스 API 호출 모양 — 실패", () => {
  it.each(cases.map((testCase) => [testCase.name, testCase] as const))("%s: 서버 코드", async (_name, testCase) => {
    net.reply = { status: 409, json: { error: testCase.failure.kind === "mapped" ? testCase.failure.code : "server-code" } };
    const expected = testCase.failure.kind === "code" ? "server-code"
      : testCase.failure.kind === "status" ? testCase.failure.message(409)
        : testCase.failure.message;
    await expect(testCase.run()).rejects.toThrow(expected);
    // 첫 청크에서 멈춘다 — 뒤 청크를 보내지 않는다.
    expect(net.calls).toHaveLength(1);
  });

  it.each(cases.map((testCase) => [testCase.name, testCase] as const))("%s: 코드 없는 JSON 오류", async (_name, testCase) => {
    net.reply = { status: 500, json: {} };
    const expected = testCase.failure.kind === "status" ? testCase.failure.message(500) : testCase.failure.fallback;
    await expect(testCase.run()).rejects.toThrow(expected);
  });
});

describe("성공 응답의 부수 효과", () => {
  it("근무 저장·삭제는 응답의 영향 월을 모아 끝에 한 번만 이력 캐시를 지운다", async () => {
    net.reply = { status: 200, json: { affectedMonths: ["2026-03"] } };
    const progress: Array<[number, number]> = [];
    await saveSchedulesBatch(items200.map(() => SCHEDULE), (done, total) => progress.push([done, total]));
    expect(progress).toEqual([[150, 201], [201, 201]]);
    expect(history.invalidated).toEqual([["2026-03"]]);
  });

  it("영향 월이 없는(본문이 JSON이 아닌) 성공 응답은 빈 목록 → 전량 무효화로 넘긴다", async () => {
    net.reply = { status: 200, text: "OK" };
    await deleteSchedulesBatch(["s-1"]);
    expect(history.invalidated).toEqual([[]]);
  });

  it("근무 삭제가 뒤 청크에서 실패해도 지운 청크의 영향 월은 무효화하고 지운 건수를 알린다(E68)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      net.calls.push({ url: String(url), init });
      return respond(net.calls.length === 1
        ? { status: 200, json: { affectedMonths: ["2026-03"] } }
        : { status: 409, json: { error: "schedule-busy" } });
    }));
    const progress: Array<[number, number]> = [];
    await expect(deleteSchedulesBatch(items200, (done, total) => progress.push([done, total])))
      .rejects.toThrow(/^schedule-busy$/);
    expect(progress).toEqual([[150, 201]]);
    expect(history.invalidated).toEqual([["2026-03"]]);
  });

  it("근무 삭제가 첫 청크부터 실패하면 이력 캐시를 건드리지 않는다", async () => {
    net.reply = { status: 409, json: { error: "schedule-busy" } };
    await expect(deleteSchedulesBatch(["s-1"])).rejects.toThrow(/^schedule-busy$/);
    expect(history.invalidated).toEqual([]);
  });

  it("할 일 삭제는 청크마다 지운 건수를 알린다(E68)", async () => {
    const progress: Array<[number, number]> = [];
    await deleteTodosBatch(items200, (done, total) => progress.push([done, total]));
    expect(progress).toEqual([[200, 201], [201, 201]]);
  });

  it("빈 목록 저장도 토큰을 받고 요청 없이 전량 무효화한다(종전 그대로)", async () => {
    await saveSchedulesBatch([]);
    expect(net.calls).toEqual([]);
    expect(auth.getIdToken).toHaveBeenCalledTimes(1);
    expect(history.invalidated).toEqual([[]]);
  });

  it("빈 삭제 목록은 토큰도 요청도 없다", async () => {
    await Promise.all([deleteSchedulesBatch([]), deleteTodosBatch([])]);
    expect(net.calls).toEqual([]);
    expect(auth.getIdToken).not.toHaveBeenCalled();
  });

  it("공휴일 저장 응답에 바뀐 날짜가 없으면(옛 서버·본문 없음) 보낸 날짜 전부를 바뀐 것으로 본다", async () => {
    net.reply = { status: 200, text: "" };
    expect(await addHoliday("2026-03-01", "삼일절")).toEqual(["2026-03-01"]);
  });

  it("짧은 검색어는 묻지 않는다", async () => {
    expect(await searchClients("홍")).toEqual([]);
    expect(net.calls).toEqual([]);
  });

  it("AI 설정 조회: 성공·실패·본문 오류", async () => {
    net.reply = { status: 200, json: { configured: true } };
    expect(await fetchAiConfigured()).toBe(true);
    expect(await fetchRosterAiConfigured()).toBe(true);
    expect(net.calls.map(described)).toEqual([
      expectedOf({ url: "/api/ai/parse-availability", headers: AUTH }),
      expectedOf({ url: "/api/ai/parse-roster", headers: AUTH }),
    ]);
    net.reply = { status: 503, json: { configured: true } };
    expect(await fetchAiConfigured()).toBe(false);
    expect(await fetchRosterAiConfigured()).toBe(false);
    net.reply = { status: 200, text: "<html>" };
    expect(await fetchAiConfigured()).toBe(false);
    expect(await fetchRosterAiConfigured()).toBe(false);
  });

  it("로그인하지 않았으면 요청하지 않고 종전 오류를 던진다", async () => {
    auth.getIdToken.mockClear();
    const firebase = await import("@/lib/firebase");
    const saved = firebase.auth.currentUser;
    (firebase.auth as { currentUser: unknown }).currentUser = null;
    try {
      await expect(saveTeamConfig(["1팀"])).rejects.toThrow("User not authenticated");
      expect(net.calls).toEqual([]);
    } finally {
      (firebase.auth as { currentUser: unknown }).currentUser = saved;
    }
  });
});

describe("본문이 JSON이 아닌 오류 응답(A4-011)", () => {
  // Vercel 413·502·504는 HTML을 돌려준다. 예전에는 20곳이 `await response.json()`을 보호 없이 불러
  // "Unexpected token '<'…" 같은 SyntaxError 문구가 토스트에 그대로 떴다.
  it.each(cases.map((testCase) => [testCase.name, testCase] as const))("%s", async (_name, testCase) => {
    net.reply = { status: 502, text: "<html><body>Bad Gateway</body></html>" };
    const expected = testCase.failure.kind === "status" ? testCase.failure.message(502) : testCase.failure.fallback;
    await expect(testCase.run()).rejects.toThrow(expected);
  });
});
