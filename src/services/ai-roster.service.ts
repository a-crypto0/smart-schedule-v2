import { validateRosterInstructionResult, type RosterInstructionInput, type RosterInstructionResult } from "@/domain/schedule/rosterInstruction";
import { getRequiredIdToken } from "./api-client";

const ENDPOINT = "/api/ai/parse-roster";

export async function fetchRosterAiConfigured(): Promise<boolean> {
  try {
    const token = await getRequiredIdToken();
    const response = await fetch(ENDPOINT, { headers: { Authorization: `Bearer ${token}` } });
    return response.ok && (await response.json()).configured === true;
  } catch {
    return false;
  }
}

export async function parseRosterInstruction(input: RosterInstructionInput): Promise<RosterInstructionResult> {
  const token = await getRequiredIdToken();
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    // 호출자가 다른 필드를 붙여도 전체 근무 원본은 모델에 보내지 않는다.
    body: JSON.stringify({ text: input.text, year: input.year, month: input.month, clients: input.clients.map(({ id, name }) => ({ id, name })), workers: input.workers.map(({ id, name }) => ({ id, name })) }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(errorMessage(error.error));
  }
  try {
    return validateRosterInstructionResult(await response.json(), new Set(input.clients.map(({ id }) => id)), new Set(input.workers.map(({ id }) => id)));
  } catch {
    throw new Error(errorMessage("ai-roster-invalid-output"));
  }
}

function errorMessage(code: unknown): string {
  switch (code) {
    case "ai-not-configured": return "AI 근무표 조정이 설정돼 있지 않습니다. 기존 자동 생성을 사용할 수 있습니다.";
    case "ai-provider-quota-exceeded": return "Gemini API 사용 한도에 도달했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요.";
    case "ai-provider-key-invalid": return "Gemini API 키 설정을 확인해야 합니다. 관리자에게 문의하거나 기존 자동 생성을 사용해 주세요.";
    case "ai-provider-request-invalid": return "Gemini가 요청 형식을 거부했습니다. API 키 오류로 확정된 것은 아닙니다. 관리자에게 문의하거나 기존 자동 생성을 사용해 주세요.";
    case "ai-provider-permission-denied": return "Gemini API 사용 권한이 거부되었습니다. Google AI Studio에서 키의 API·웹사이트·IP 제한과 프로젝트 권한을 확인해 주세요.";
    case "ai-provider-precondition-failed": return "Google 프로젝트에서 Gemini 사용 조건을 충족하지 못했습니다. 무료 등급 지원 지역과 프로젝트 상태를 확인해 주세요.";
    case "ai-provider-model-unavailable": return "현재 Google 프로젝트에서 설정된 Gemini 모델을 사용할 수 없습니다. 관리자에게 모델 접근 상태 확인을 요청해 주세요.";
    case "ai-provider-unavailable": return "Gemini 연결이 원활하지 않습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요.";
    case "ai-provider-timeout": return "Gemini 응답 시간이 초과되었습니다. 요청을 나눠 다시 시도하거나 기존 자동 생성을 사용해 주세요.";
    case "invalid-ai-roster-input": return "요청을 2,000자 이내로 입력하고 대상자와 지원인력 선택을 확인해 주세요.";
    case "ai-roster-invalid-output": return "AI 해석 결과를 검증하지 못했습니다. 날짜와 시간 또는 연장량을 명확히 적어 다시 요청해 주세요.";
    case "ai-roster-refused": return "이 요청은 AI가 해석할 수 없습니다. 근무표 조정 내용을 다시 적어 주세요.";
    case "rate-limit-exceeded": return "AI 요청이 잦습니다. 1분 뒤 다시 시도해 주세요.";
    case "missing-token": case "invalid-token": return "로그인이 만료되었습니다. 다시 로그인해 주세요.";
    case "editor-required": case "active-user-required": return "근무표를 수정할 권한이 없습니다.";
    default: return "AI 근무표 조정에 실패했습니다. 잠시 후 다시 시도하거나 기존 자동 생성을 사용해 주세요.";
  }
}
