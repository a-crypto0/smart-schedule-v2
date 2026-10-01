// src/services/ai-parse.service.ts
// 자연어 근무 불가 해석 호출.
//
// ⚠️ 이 서비스는 **저장하지 않는다.** 해석 결과만 받아 오고, 저장은 사람이 검토 화면에서
// 확인한 뒤 worker-availability.service가 한다. 모델이 잘못 읽은 날짜가 조용히 저장되면
// 근무표를 다 짠 뒤에야 발견한다.

import type { ParseResult } from "@/domain/availability/parseSchema";
import { getRequiredIdToken } from "./api-client";

const ENDPOINT = "/api/ai/parse-availability";

/**
 * 서버에 API 키가 설정돼 있는가. 화면이 붙여넣기 입력을 보여줄지 정한다.
 * 키 값 자체는 절대 내려오지 않는다 — 설정 여부만이다.
 * 실패는 "설정 안 됨"으로 본다(기능 숨김). 이 조회 때문에 화면이 깨지면 안 된다.
 */
export async function fetchAiConfigured(): Promise<boolean> {
  try {
    const token = await getRequiredIdToken();
    const response = await fetch(ENDPOINT, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return false;
    const body = await response.json();
    return body.configured === true;
  } catch {
    return false;
  }
}

/** 붙여넣은 텍스트를 구조화한다. 후보 명단을 함께 보내야 이름을 id로 좁힐 수 있다. */
export async function parseAvailabilityText(args: {
  text: string;
  year: number;
  month: number;
  candidates: Array<{ id: string; name: string }>;
}): Promise<ParseResult> {
  const token = await getRequiredIdToken();
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(aiParseErrorMessage(error.error));
  }
  return (await response.json()) as ParseResult;
}

/**
 * 서버 오류 코드를 사람이 읽을 문구로.
 * ⚠️ 어떤 실패든 "직접 입력하세요"로 끝나야 한다 — 해석은 편의 기능이고, 달력 클릭 입력이
 * 언제나 대안이다. 여기서 막히면 사용자가 할 수 있는 게 없어진다.
 */
function aiParseErrorMessage(code: unknown): string {
  const suffix = " 달력에서 직접 입력할 수 있습니다.";
  switch (code) {
    case "ai-not-configured":
      return "자연어 해석이 설정돼 있지 않습니다." + suffix;
    case "ai-provider-quota-exceeded":
      return "Gemini API 사용 한도에 도달했습니다. 잠시 후 다시 시도해 주세요." + suffix;
    case "ai-provider-key-invalid":
      return "Gemini API 키 설정을 확인해야 합니다. 관리자에게 문의해 주세요." + suffix;
    case "ai-provider-request-invalid":
      return "Gemini가 요청 형식을 거부했습니다. API 키 오류로 확정된 것은 아닙니다. 관리자에게 문의해 주세요." + suffix;
    case "ai-provider-permission-denied":
      return "Gemini API 사용 권한이 거부되었습니다. 키의 API·웹사이트·IP 제한과 프로젝트 권한을 확인해 주세요." + suffix;
    case "ai-provider-precondition-failed":
      return "Google 프로젝트에서 Gemini 사용 조건을 충족하지 못했습니다. 무료 등급 지원 지역과 프로젝트 상태를 확인해 주세요." + suffix;
    case "ai-provider-model-unavailable":
      return "설정된 Gemini 모델을 사용할 수 없습니다. 관리자에게 모델 접근 상태 확인을 요청해 주세요." + suffix;
    case "ai-provider-unavailable":
      return "Gemini 연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요." + suffix;
    case "ai-provider-timeout":
      return "Gemini 응답 시간이 초과되었습니다. 문장을 나눠 다시 시도해 주세요." + suffix;
    case "ai-parse-refused":
      return "이 내용은 해석할 수 없습니다." + suffix;
    case "ai-parse-invalid-output":
      return "해석 결과를 읽지 못했습니다. 문장을 나눠 다시 시도해 보세요." + suffix;
    case "rate-limit-exceeded":
      return "요청이 잦습니다. 잠시 후 다시 시도해주세요." + suffix;
    case "invalid-ai-parse-input":
      return "입력이 너무 길거나 비어 있습니다." + suffix;
    default:
      return "자연어 해석에 실패했습니다." + suffix;
  }
}
