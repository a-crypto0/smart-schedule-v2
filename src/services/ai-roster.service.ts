// src/services/ai-roster.service.ts
import { validateRosterInstructionResult, type RosterInstructionInput, type RosterInstructionResult } from "@/domain/roster/rosterInstruction";
import { authedFetch, readErrorCode } from "./api-client";
import { aiProviderErrorMessage } from "./ai-provider-error";

const ENDPOINT = "/api/ai/parse-roster";

export async function fetchRosterAiConfigured(): Promise<boolean> {
  try {
    const response = await authedFetch(ENDPOINT);
    return response.ok && (await response.json()).configured === true;
  } catch {
    return false;
  }
}

export async function parseRosterInstruction(input: RosterInstructionInput): Promise<RosterInstructionResult> {
  const response = await authedFetch(ENDPOINT, {
    method: "POST",
    // 호출자가 다른 필드를 붙여도 전체 근무 원본은 모델에 보내지 않는다.
    json: { text: input.text, year: input.year, month: input.month, clients: input.clients.map(({ id, name }) => ({ id, name })), workers: input.workers.map(({ id, name }) => ({ id, name })) },
  });
  if (!response.ok) throw new Error(errorMessage(await readErrorCode(response)));
  try {
    return validateRosterInstructionResult(await response.json(), new Set(input.clients.map(({ id }) => id)), new Set(input.workers.map(({ id }) => id)));
  } catch {
    throw new Error(errorMessage("ai-roster-invalid-output"));
  }
}

/** 근무표 조정의 대안은 "기존 자동 생성" — 행동 문장 안에 넣는다. */
const ROSTER_WORDING = { alternative: "기존 자동 생성을 사용", unit: "요청", pointToConsole: true } as const;

function errorMessage(code: unknown): string {
  const provider = aiProviderErrorMessage(code, ROSTER_WORDING);
  if (provider) return provider;
  switch (code) {
    case "ai-not-configured": return "AI 근무표 조정이 설정돼 있지 않습니다. 기존 자동 생성을 사용할 수 있습니다.";
    case "invalid-ai-roster-input": return "요청을 2,000자 이내로 입력하고 대상자와 지원인력 선택을 확인해 주세요.";
    case "ai-roster-invalid-output": return "AI 해석 결과를 검증하지 못했습니다. 날짜와 시간 또는 연장량을 명확히 적어 다시 요청해 주세요.";
    case "ai-roster-refused": return "이 요청은 AI가 해석할 수 없습니다. 근무표 조정 내용을 다시 적어 주세요.";
    case "rate-limit-exceeded": return "AI 요청이 잦습니다. 1분 뒤 다시 시도해 주세요.";
    case "missing-token": case "invalid-token": return "로그인이 만료되었습니다. 다시 로그인해 주세요.";
    case "editor-required": case "active-user-required": return "근무표를 수정할 권한이 없습니다.";
    default: return "AI 근무표 조정에 실패했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요.";
  }
}
