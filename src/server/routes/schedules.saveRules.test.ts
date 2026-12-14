// src/server/routes/schedules.saveRules.test.ts
// 근무 저장(POST /api/schedules)이 항목마다 하는 판정의 특성 테스트 — 실제 라우트로 돌려 오류 코드·순서와 저장 결과를 고정한다.
//
// 판정: staff 범위(저장할 → 수정 전 대상자 담당 — 설계 D3-05) → 대상자 활성 → 인력(존재·역할·활성·담당) → staff 수정 전 대상자 지움
// → 인력 축 겹침(겸직 주거코치 근무 포함) → 대상자 축 겹침(2인 동시 지원·정원) → 일일 한도(방문형 근무자 축·기관형 대상자 축,
// 시니어만 하드) → 돌봄코치 연간 한도.
// 3-2(B1 3-A)에서 이 판정을 domain 함수 하나(`domain/schedule/scheduleWriteCheck.ts`)로 옮기기 **전에** 썼다 — 옮긴 뒤에도
// 표와 지문이 그대로다. 규칙을 의도해서 바꾸면 표에 읽을 수 있는 줄을 먼저 더하고, 실패 메시지의 새 지문으로 바꾼다.
// DB는 메모리 가짜(`server/schedules/scheduleRouteFakeDb.ts` — 트랜잭션 함수가 끝까지 돌았을 때만 커밋)이고, 계산·판정·재배분·캐시 계획은 전부 실제 코드다.
// 에뮬레이터로 도는 같은 라우트 테스트는 `tests/integration/schedules.route.test.ts`.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {} }));

import { POST } from "./schedules";
import {
  digestOutcome,
  fingerprint,
  randomSaveRequest,
  routeFake as mocks,
  seedSchedule,
  seedWorld,
  seeded,
  type Shift,
} from "@/server/schedules/scheduleRouteFakeDb";

// 세계(대상자·인력·공휴일·겸직 주거코치 근무)는 가짜 DB 파일의 `seedWorld`다 —
// c1: 자정 분할·연간 10h · c2: 기본(240h) · c3: staff-1 담당 아님·연간 3h · c4: 연간 한도 형식 오류 · c5: 비활성 · c9: 문서 없음.
// w1~w3: 지원인력 · w4: 비활성 · w5: 주거코치만 · w6: 주거코치+지원인력(겸직) · w9: 문서 없음 · vacant: 공백.

function item(shift: Shift & { id?: string }) {
  return { note: "", ...shift };
}

async function post(items: unknown[], editor: "admin" | "staff" = "admin") {
  const response = await POST(new NextRequest("https://example.test/api/schedules", {
    method: "POST",
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  }));
  return { status: response.status, body: await response.json() as { success?: boolean; error?: string; affectedMonths?: string[] } };
}

function savedSchedules(): Array<Record<string, unknown>> {
  return mocks.committed
    .filter((write) => write.kind === "set" && write.path.startsWith("schedules/"))
    .map((write) => write.data ?? {});
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => seedWorld());

// ── 읽을 수 있는 표 ─────────────────────────────────────────────────────────

const base = { clientId: "c1", workerId: "w1", service: "활동지원", date: "2026-12-30", startTime: "09:00", endTime: "11:00" };

interface Case {
  name: string;
  existing?: Array<[string, Shift]>;
  items: Array<Shift & { id?: string }>;
  editor?: "admin" | "staff";
  status: number;
  error?: string;
  /** 성공일 때 저장 문서에서 볼 필드(항목 순서) */
  saved?: Array<Record<string, unknown>>;
}

const CASES: Case[] = [
  { name: "정상 저장", items: [base], status: 200, saved: [{ workerName: "인력-w1", hours: 2 }] },
  // 대상자
  { name: "비활성 대상자", items: [{ ...base, clientId: "c5" }], status: 409, error: "inactive-client" },
  { name: "대상자 문서 없음", items: [{ ...base, clientId: "c9" }], status: 409, error: "inactive-client" },
  { name: "대상자가 겹침보다 먼저", existing: [["e1", base]], items: [{ ...base, clientId: "c5", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "inactive-client" },
  // 인력
  { name: "인력 문서 없음", items: [{ ...base, workerId: "w9" }], status: 400, error: "invalid-assignment" },
  { name: "지원인력 역할이 없음(주거코치만)", items: [{ ...base, workerId: "w5" }], status: 400, error: "invalid-assignment" },
  { name: "비활성 인력", items: [{ ...base, workerId: "w4" }], status: 400, error: "invalid-assignment" },
  { name: "대상자의 담당 인력이 아님", items: [{ ...base, clientId: "c4", workerId: "w3" }], status: 400, error: "invalid-assignment" },
  { name: "공백은 인력 검사를 건너뛴다", items: [{ ...base, workerId: "vacant" }], status: 200, saved: [{ workerName: "공백" }] },
  // staff 담당
  { name: "staff — 담당 아닌 대상자", editor: "staff", items: [{ ...base, clientId: "c3" }], status: 403, error: "unassigned-client" },
  { name: "staff — 담당 대상자로 옮겨도 원래 대상자가 담당 밖", editor: "staff",
    existing: [["e3", { ...base, clientId: "c3" }]], items: [{ ...base, id: "e3" }], status: 403, error: "unassigned-client" },
  // 범위를 대상자 상태·인력 배정보다 먼저 본다(설계 D3-05) — 범위 밖 id로 그 대상자가 활성인지·인력이 담당인지 알 수 없다.
  { name: "staff — 담당 검사가 인력 검사보다 먼저", editor: "staff", items: [{ ...base, clientId: "c3", workerId: "w4" }], status: 403, error: "unassigned-client" },
  { name: "staff — 문서 없는 대상자에게 저장도 범위 밖", editor: "staff", items: [{ ...base, clientId: "c9" }], status: 403, error: "unassigned-client" },
  { name: "staff — 원래 대상자가 담당 밖이면 인력 검사보다 먼저", editor: "staff",
    existing: [["e3", { ...base, clientId: "c3" }]], items: [{ ...base, id: "e3", workerId: "w4" }], status: 403, error: "unassigned-client" },
  { name: "staff — 담당 대상자는 저장", editor: "staff", items: [base], status: 200 },
  // 지운(비활성) 대상자는 사회복지사에게 없는 대상자다(사용자 결정 2026-11-25) — 그 근무를 담당 대상자로 옮겨도 없는 대상자와 같은 답.
  // 이 경로는 `*-not-found`를 400으로 낸다(scheduleMutationErrorStatus). 관리자는 옮긴다. 그 대상자 그대로 고치면 누구나 inactive-client.
  { name: "staff — 지운 대상자의 근무를 담당 대상자로 옮기기", editor: "staff",
    existing: [["e5", { ...base, clientId: "c5" }]], items: [{ ...base, id: "e5" }], status: 400, error: "client-not-found" },
  { name: "staff — 문서 없는 대상자의 근무는 범위 밖", editor: "staff",
    existing: [["e9", { ...base, clientId: "c9" }]], items: [{ ...base, id: "e9" }], status: 403, error: "unassigned-client" },
  { name: "staff — 지운 대상자의 근무를 배정할 수 없는 인력으로 옮기면 인력 검사가 먼저", editor: "staff",
    existing: [["e5", { ...base, clientId: "c5" }]], items: [{ ...base, id: "e5", workerId: "w4" }], status: 400, error: "invalid-assignment" },
  { name: "staff — 지운 대상자의 근무를 그 대상자 그대로 고치면 inactive-client", editor: "staff",
    existing: [["e5", { ...base, clientId: "c5" }]], items: [{ ...base, id: "e5", clientId: "c5", endTime: "12:00" }], status: 409, error: "inactive-client" },
  { name: "관리자는 지운 대상자의 근무를 담당 대상자로 옮긴다", existing: [["e5", { ...base, clientId: "c5" }]], items: [{ ...base, id: "e5" }],
    status: 200, saved: [{ clientId: "c1", clientName: "대상자-c1" }] },
  // 인력 축 겹침
  { name: "같은 인력 겹침", existing: [["e1", base]], items: [{ ...base, clientId: "c2", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "schedule-overlap" },
  { name: "겸직 — 주거코치 근무와 겹침", items: [{ ...base, workerId: "w6", date: "2026-12-31", startTime: "11:00", endTime: "13:00" }], status: 409, error: "schedule-overlap" },
  { name: "겸직 — 연차 표시는 겹침이 아니다", items: [{ ...base, workerId: "w6", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }],
    status: 200 },
  { name: "자정 넘김 — 전날 야간과 다음날 새벽", existing: [["e1", { ...base, startTime: "22:00", endTime: "02:00", isOvernightEnd: true }]],
    items: [{ ...base, clientId: "c2", date: "2026-12-31", startTime: "01:00", endTime: "03:00" }], status: 409, error: "schedule-overlap" },
  { name: "공백끼리는 인력 축에서 겹쳐도 된다", existing: [["e1", { ...base, workerId: "vacant" }]], items: [{ ...base, workerId: "vacant", clientId: "c2" }],
    status: 200 },
  // 대상자 축 겹침 · 2인 동시 지원
  { name: "같은 대상자 — 다른 인력도 겹침", existing: [["e1", base]], items: [{ ...base, workerId: "w2", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "schedule-overlap" },
  { name: "공백도 대상자 축은 본다", existing: [["e1", { ...base, workerId: "vacant" }]],
    items: [{ ...base, workerId: "vacant", startTime: "10:00", endTime: "12:00" }], status: 409, error: "schedule-overlap" },
  { name: "2인 지원 — 짝 둘 다 표시", existing: [["e1", { ...base, pairSupport: true }]], items: [{ ...base, workerId: "w2", pairSupport: true }],
    status: 200, saved: [{ pairSupport: true }] },
  { name: "2인 지원 — 한쪽만 표시면 겹침", existing: [["e1", base]], items: [{ ...base, workerId: "w2", pairSupport: true }],
    status: 409, error: "schedule-overlap" },
  { name: "2인 지원 — 같은 순간 3명째는 정원 초과", existing: [["e1", { ...base, pairSupport: true }], ["e2", { ...base, workerId: "w2", pairSupport: true }]],
    items: [{ ...base, workerId: "w3", startTime: "10:00", endTime: "12:00", pairSupport: true }],
    status: 409, error: "pair-support-capacity-exceeded" },
  { name: "2인 지원 — 교대(10–12 · 10–11 · 11–12)는 2명", existing: [["e1", { ...base, startTime: "10:00", endTime: "12:00", pairSupport: true }],
    ["e2", { ...base, workerId: "w2", startTime: "10:00", endTime: "11:00", pairSupport: true }]],
    items: [{ ...base, workerId: "w3", startTime: "11:00", endTime: "12:00", pairSupport: true }], status: 200 },
  { name: "2인 지원 — 인력 축이 정원보다 먼저", existing: [["e1", { ...base, pairSupport: true }], ["e2", { ...base, workerId: "w2", pairSupport: true }],
    ["e3", { ...base, workerId: "w3", clientId: "c2" }]], items: [{ ...base, workerId: "w3", pairSupport: true }],
    status: 409, error: "schedule-overlap" },
  // 같은 요청의 앞 항목
  { name: "같은 요청 — 짝 표시를 먼저 보내면 허용", existing: [["e1", base]],
    items: [{ ...base, id: "e1", pairSupport: true }, { ...base, workerId: "w2", pairSupport: true }],
    status: 200, saved: [{ pairSupport: true }, { pairSupport: true }] },
  { name: "같은 요청 — 새 근무를 먼저 보내면 겹침", existing: [["e1", base]],
    items: [{ ...base, workerId: "w2", pairSupport: true }, { ...base, id: "e1", pairSupport: true }], status: 409, error: "schedule-overlap" },
  { name: "같은 요청 — 앞 항목과 겹침", items: [base, { ...base, clientId: "c2", startTime: "10:00", endTime: "12:00" }],
    status: 409, error: "schedule-overlap" },
  { name: "같은 요청 — 옮기는 근무보다 먼저 보낸 새 근무는 옛 자리와 겹친다", existing: [["e1", base]],
    items: [{ ...base, clientId: "c2" }, { ...base, id: "e1", startTime: "13:00", endTime: "15:00" }], status: 409, error: "schedule-overlap" },
  { name: "같은 요청 — 옮기는 근무를 먼저 보내면 허용", existing: [["e1", base]],
    items: [{ ...base, id: "e1", startTime: "13:00", endTime: "15:00" }, { ...base, clientId: "c2" }], status: 200 },
  { name: "수정 — 자기 자신과는 겹치지 않는다", existing: [["e1", base]], items: [{ ...base, id: "e1", startTime: "10:00", endTime: "12:00" }], status: 200 },
  // 기관 서비스
  { name: "기관 서비스 — 한 인력이 여러 대상자를 동시에", existing: [["e1", { ...base, service: "데이케어", startTime: "09:00", endTime: "15:00" }]],
    items: [{ ...base, clientId: "c2", service: "데이케어", startTime: "09:00", endTime: "15:00" }], status: 200, saved: [{ hasWarning: undefined }] },
  { name: "기관 서비스 — 서비스가 다르면 겹침", existing: [["e1", { ...base, service: "데이케어", startTime: "09:00", endTime: "15:00" }]],
    items: [{ ...base, clientId: "c2", startTime: "10:00", endTime: "12:00" }], status: 409, error: "schedule-overlap" },
  { name: "기관 서비스 — 일일 한도는 대상자 축(경고)", existing: [["e1", { ...base, service: "데이케어", startTime: "08:00", endTime: "14:00" }]],
    items: [{ ...base, workerId: "w2", service: "데이케어", startTime: "14:00", endTime: "17:00" }], status: 200, saved: [{ hasWarning: true }] },
  // 일일 한도
  { name: "방문형 — 일일 한도는 근무자 축(경고)", existing: [["e1", { ...base, startTime: "00:00", endTime: "10:00" }]],
    items: [{ ...base, clientId: "c2", startTime: "13:00", endTime: "16:00" }], status: 200, saved: [{ hasWarning: true }] },
  { name: "방문형 — 다른 근무자는 합산하지 않는다", existing: [["e1", { ...base, startTime: "00:00", endTime: "10:00" }]],
    items: [{ ...base, workerId: "w2", startTime: "13:00", endTime: "16:00" }], status: 200, saved: [{ hasWarning: undefined }] },
  { name: "시니어 — 일일 3시간은 저장을 막는다", existing: [["e1", { ...base, service: "시니어" }]],
    items: [{ ...base, clientId: "c2", service: "시니어", startTime: "13:00", endTime: "15:00" }], status: 409, error: "daily-limit-exceeded" },
  { name: "시니어 — 겹침이 일일 한도보다 먼저", existing: [["e1", { ...base, service: "시니어" }]],
    items: [{ ...base, service: "시니어", startTime: "10:00", endTime: "12:00" }], status: 409, error: "schedule-overlap" },
  { name: "공백은 일일 한도를 건너뛴다", existing: [["e1", { ...base, workerId: "vacant", service: "시니어" }]],
    items: [{ ...base, workerId: "vacant", clientId: "c2", service: "시니어", startTime: "13:00", endTime: "15:00" }], status: 200 },
  // 돌봄코치 연간 한도
  { name: "돌봄코치 — 연간 한도 초과", existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" }]],
    items: [{ ...base, clientId: "c3", workerId: "w2", service: "돌봄코치" }], status: 409, error: "annual-limit-exceeded" },
  { name: "돌봄코치 — 연말 야간은 해마다 귀속분으로(익년이 넘친다)", existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2027-01-02" }]],
    items: [{ ...base, clientId: "c3", workerId: "w2", service: "돌봄코치", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }],
    status: 409, error: "annual-limit-exceeded" },
  { name: "돌봄코치 — 연말 야간, 두 해 모두 남으면 저장",
    existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2027-01-02", startTime: "09:00", endTime: "10:00" }]],
    items: [{ ...base, clientId: "c3", workerId: "w2", service: "돌봄코치", date: "2026-12-31", startTime: "22:00", endTime: "02:00", isOvernightEnd: true }],
    status: 200 },
  { name: "돌봄코치 — 연간 한도 형식 오류", items: [{ ...base, clientId: "c4", service: "돌봄코치" }], status: 400, error: "invalid-client-limit" },
  { name: "돌봄코치 아닌 서비스는 연간 한도 형식을 보지 않는다", items: [{ ...base, clientId: "c4" }], status: 200 },
  { name: "돌봄코치 — 같은 요청의 앞 항목까지 센다", items: [{ ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" },
    { ...base, clientId: "c3", workerId: "w2", service: "돌봄코치" }], status: 409, error: "annual-limit-exceeded" },
  { name: "돌봄코치 — 고치는 근무는 풀에서 뺀다", existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" }]],
    items: [{ ...base, id: "e1", clientId: "c3", service: "돌봄코치", date: "2026-12-29", endTime: "12:00" }], status: 200 },
  { name: "돌봄코치 — 고치는 근무는 요청 순서와 상관없이 처음부터 풀에서 빠진다",
    existing: [["e1", { ...base, clientId: "c3", service: "돌봄코치", date: "2026-12-29" }]],
    items: [
      { ...base, clientId: "c3", workerId: "w2", service: "돌봄코치" },
      { ...base, id: "e1", clientId: "c3", service: "돌봄코치", date: "2026-12-29", endTime: "10:00" },
    ],
    status: 200 },
];

describe("POST /api/schedules — 항목 판정의 오류 코드와 순서", () => {
  it.each(CASES.map((testCase) => [testCase.name, testCase] as const))("%s", async (_name, testCase) => {
    for (const [id, shift] of testCase.existing ?? []) seedSchedule(id, shift);

    const { status, body } = await post(testCase.items.map(item), testCase.editor);

    expect({ status, error: body.error }).toEqual({ status: testCase.status, error: testCase.error });
    if (status !== 200) {
      expect(mocks.committed).toEqual([]);
      return;
    }
    const saved = savedSchedules();
    expect(saved).toHaveLength(testCase.items.length);
    testCase.saved?.forEach((fields, index) => {
      for (const [key, value] of Object.entries(fields)) expect(saved[index][key], `${index}.${key}`).toEqual(value);
    });
  });
});

// ── 시드 고정 무작위 요청의 지문 ─────────────────────────────────────────────

// 요청 모양(주제별 근무 모양 — mixed·pair·daily·annual)·지문 함수는 가짜 DB 파일에 있다(`randomSaveRequest`·`digestOutcome`).

describe("POST /api/schedules — 시드 고정 무작위 요청의 결과 지문", () => {
  it("400개 요청의 상태·오류 코드·커밋된 쓰기 전체", async () => {
    const random = seeded(20261118);
    const digests: string[] = [];
    const codes = new Map<string, number>();
    for (let round = 0; round < 400; round += 1) {
      const { items, editor } = randomSaveRequest(random);

      const { status, body } = await post(items, editor);

      const code = status === 200 ? (savedSchedules().some((saved) => saved.hasWarning) ? "ok+warning" : "ok") : String(body.error);
      codes.set(code, (codes.get(code) ?? 0) + 1);
      digests.push(digestOutcome(status, body));
    }

    // 무작위가 판정의 모든 갈래를 지나는지(표본이 한쪽으로 쏠리면 지문이 아무것도 지키지 못한다).
    for (const code of [
      "ok", "ok+warning", "inactive-client", "invalid-assignment", "unassigned-client", "schedule-overlap",
      "pair-support-capacity-exceeded", "daily-limit-exceeded", "annual-limit-exceeded", "invalid-client-limit",
    ]) {
      expect(codes.get(code) ?? 0, code).toBeGreaterThanOrEqual(3);
    }
    expect(Object.fromEntries([...codes].sort())).toMatchInlineSnapshot(`
      {
        "annual-limit-exceeded": 29,
        "daily-limit-exceeded": 12,
        "inactive-client": 42,
        "invalid-assignment": 79,
        "invalid-client-limit": 10,
        "ok": 71,
        "ok+warning": 5,
        "pair-support-capacity-exceeded": 14,
        "schedule-overlap": 96,
        "unassigned-client": 42,
      }
    `);
    // 응답에 저장한 근무의 id(`ids`)가 실린 값이다(설계 D9-02) — 결과·쓰기는 그 전과 같다.
    expect(fingerprint(digests.join("\n"))).toBe("269328:5aaa11ff");
  });
});

// 시나리오(what-if) 편집만 배정할 수 없는 인력을 경고로 바꾼다(`invalidAssignment: "warn"` — 사용자 결정 2026-11-18).
// 그 값은 화면이 판정 함수에 넘기는 인자일 뿐이라 요청 본문으로는 바꿀 수 없어야 한다 — 서버는 늘 막는다.
describe("POST /api/schedules — 시나리오의 배정 경고 모드는 API로 닿지 않는다", () => {
  it("본문·항목에 경고 모드를 실어도 배정할 수 없는 인력은 막고 아무것도 쓰지 않는다", async () => {
    const response = await POST(new NextRequest("https://example.test/api/schedules", {
      method: "POST",
      headers: { Authorization: "Bearer admin-1", "Content-Type": "application/json" },
      body: JSON.stringify({
        invalidAssignment: "warn",
        target: "scenario",
        items: [item({ ...base, clientId: "c4", workerId: "w3", invalidAssignment: "warn", target: "scenario" } as Shift)],
      }),
    }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid-assignment" });
    expect(savedSchedules()).toEqual([]);
  });

  it("server/ 아래 어떤 코드도 판정에 경고 모드를 넘기지 않는다", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const root = path.join(process.cwd(), "src", "server");
    const files = (readdirSync(root, { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((file) => /invalidAssignment/.test(readFileSync(path.join(root, file), "utf8")));
    expect(offenders).toEqual([]);
  });
});

// 되돌림 표시(설계 D4-04) — 판정은 같고, 변경 이력에만 남고 근무 문서에는 쓰지 않는다.
describe("POST /api/schedules — 되돌림 표시", () => {
  it("되돌림 저장은 변경 이력에 표시를 싣고 근무 문서에는 싣지 않는다", async () => {
    expect((await post([item({ ...base, undo: true } as Shift)])).status).toBe(200);
    const [saved] = savedSchedules();
    expect(saved).toMatchObject({ clientId: "c1", workerId: "w1" });
    expect(saved).not.toHaveProperty("undo");
    const audits = mocks.committed.filter((write) => write.kind === "set" && write.path.startsWith("auditLogs/"));
    expect(audits.map((write) => write.data)).toEqual([
      expect.objectContaining({ action: "schedule.create", summary: expect.objectContaining({ undo: true }) }),
    ]);
  });
});
