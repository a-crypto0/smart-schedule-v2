// src/services/ai-error-messages.test.ts
// 두 AI 서비스(근무 불가 해석·근무표 조정)가 서버 오류 코드마다 보이는 **문구 전체**를 고정한다.
// Gemini 제공자 오류 9개의 문구를 한 곳(`ai-provider-error.ts`)에서 만들도록 합칠 때(A4-021) 한 글자도 바뀌지 않았는지
// 이 표로 확인한다 — 원인 문장은 같고, 뒤에 붙는 대안("달력에서 직접 입력"·"기존 자동 생성")은 기능마다 다르다.
// 제공자 오류·설정 안 됨 밖의 코드는 오류 코드표(`domain/shared/apiErrorCodes.ts`)의 문구다 — 두 기능이 같은 말을 한다(설계 D5-05).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase", () => ({ auth: { currentUser: { getIdToken: async () => "token" } } }));

import { parseAvailabilityText } from "./ai-parse.service";
import { parseRosterInstruction } from "./ai-roster.service";

/** [서버 코드(null = 코드 없음), 근무 불가 해석 문구, 근무표 조정 문구] */
const MESSAGES: Array<[string | null, string, string]> = [
  ["ai-not-configured",
    "자연어 해석이 설정돼 있지 않습니다. 달력에서 직접 입력할 수 있습니다.",
    "AI 근무표 조정이 설정돼 있지 않습니다. 기존 자동 생성을 사용할 수 있습니다."],
  ["ai-provider-quota-exceeded",
    "Gemini API 사용 한도에 도달했습니다. 잠시 후 다시 시도해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Gemini API 사용 한도에 도달했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요."],
  ["ai-provider-key-invalid",
    "Gemini API 키 설정을 확인해야 합니다. 관리자에게 문의해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Gemini API 키 설정을 확인해야 합니다. 관리자에게 문의하거나 기존 자동 생성을 사용해 주세요."],
  ["ai-provider-request-invalid",
    "Gemini가 요청 형식을 거부했습니다. API 키 오류로 확정된 것은 아닙니다. 관리자에게 문의해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Gemini가 요청 형식을 거부했습니다. API 키 오류로 확정된 것은 아닙니다. 관리자에게 문의하거나 기존 자동 생성을 사용해 주세요."],
  ["ai-provider-permission-denied",
    "Gemini API 사용 권한이 거부되었습니다. 키의 API·웹사이트·IP 제한과 프로젝트 권한을 확인해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Gemini API 사용 권한이 거부되었습니다. Google AI Studio에서 키의 API·웹사이트·IP 제한과 프로젝트 권한을 확인해 주세요."],
  ["ai-provider-precondition-failed",
    "Google 프로젝트에서 Gemini 사용 조건을 충족하지 못했습니다. 무료 등급 지원 지역과 프로젝트 상태를 확인해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Google 프로젝트에서 Gemini 사용 조건을 충족하지 못했습니다. 무료 등급 지원 지역과 프로젝트 상태를 확인해 주세요."],
  ["ai-provider-model-unavailable",
    "설정된 Gemini 모델을 사용할 수 없습니다. 관리자에게 모델 접근 상태 확인을 요청해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "현재 Google 프로젝트에서 설정된 Gemini 모델을 사용할 수 없습니다. 관리자에게 모델 접근 상태 확인을 요청해 주세요."],
  ["ai-provider-unavailable",
    "Gemini 연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Gemini 연결이 원활하지 않습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요."],
  ["ai-provider-timeout",
    "Gemini 응답 시간이 초과되었습니다. 문장을 나눠 다시 시도해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "Gemini 응답 시간이 초과되었습니다. 요청을 나눠 다시 시도하거나 기존 자동 생성을 사용해 주세요."],
  ["invalid-ai-roster-input",
    "요청을 2,000자 이내로 입력하고 대상자와 지원인력 선택을 확인해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "요청을 2,000자 이내로 입력하고 대상자와 지원인력 선택을 확인해 주세요."],
  ["ai-roster-invalid-output",
    "AI 해석 결과를 검증하지 못했습니다. 날짜와 시간 또는 연장량을 명확히 적어 다시 요청해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "AI 해석 결과를 검증하지 못했습니다. 날짜와 시간 또는 연장량을 명확히 적어 다시 요청해 주세요."],
  ["ai-roster-refused",
    "이 요청은 AI가 해석할 수 없습니다. 근무표 조정 내용을 다시 적어 주세요. 달력에서 직접 입력할 수 있습니다.",
    "이 요청은 AI가 해석할 수 없습니다. 근무표 조정 내용을 다시 적어 주세요."],
  ["rate-limit-exceeded",
    "요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요."],
  ["missing-token",
    "로그인이 만료되었습니다. 다시 로그인해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "로그인이 만료되었습니다. 다시 로그인해 주세요."],
  ["invalid-token",
    "로그인이 만료되었습니다. 다시 로그인해 주세요. 달력에서 직접 입력할 수 있습니다.",
    "로그인이 만료되었습니다. 다시 로그인해 주세요."],
  ["editor-required",
    "근무표를 편집할 권한이 없습니다. 달력에서 직접 입력할 수 있습니다.",
    "근무표를 편집할 권한이 없습니다."],
  ["active-user-required",
    "계정이 사용 중지되었습니다. 관리자에게 문의하세요. 달력에서 직접 입력할 수 있습니다.",
    "계정이 사용 중지되었습니다. 관리자에게 문의하세요."],
  ["ai-parse-refused",
    "이 내용은 해석할 수 없습니다. 달력에서 직접 입력할 수 있습니다.",
    "이 내용은 해석할 수 없습니다."],
  ["ai-parse-invalid-output",
    "해석 결과를 읽지 못했습니다. 문장을 나눠 다시 시도해 보세요. 달력에서 직접 입력할 수 있습니다.",
    "해석 결과를 읽지 못했습니다. 문장을 나눠 다시 시도해 보세요."],
  ["invalid-ai-parse-input",
    "입력이 너무 길거나 비어 있습니다. 달력에서 직접 입력할 수 있습니다.",
    "입력이 너무 길거나 비어 있습니다."],
  ["unknown-code",
    "자연어 해석에 실패했습니다. (unknown-code) 달력에서 직접 입력할 수 있습니다.",
    "AI 근무표 조정에 실패했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요. (unknown-code)"],
  [null,
    "자연어 해석에 실패했습니다. 달력에서 직접 입력할 수 있습니다.",
    "AI 근무표 조정에 실패했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요."],
];

let code: string | null = null;

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(code === null ? {} : { error: code }), { status: 400 })));
});
afterEach(() => vi.unstubAllGlobals());

describe("AI 서비스 오류 문구(전체 문장)", () => {
  it.each(MESSAGES)("%s", async (serverCode, availabilityMessage, rosterMessage) => {
    code = serverCode;
    await expect(parseAvailabilityText({ text: "x", year: 2026, month: 1, candidates: [] }))
      .rejects.toThrow(new Error(availabilityMessage));
    await expect(parseRosterInstruction({ text: "x", year: 2026, month: 1, clients: [], workers: [] }))
      .rejects.toThrow(new Error(rosterMessage));
  });
});
