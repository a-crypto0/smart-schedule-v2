// src/services/ai-roster.service.ts
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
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
  return apiErrorText(code, "AI 근무표 조정에 실패했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요.", {
    "ai-not-configured": "AI 근무표 조정이 설정돼 있지 않습니다. 기존 자동 생성을 사용할 수 있습니다.",
  });
}
