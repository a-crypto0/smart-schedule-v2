// src/services/ai-provider-error.ts
// Gemini 제공자 오류 코드(`ai-provider-*`, 서버 `server/ai`가 싣는다)를 사람이 읽을 문구로 — 두 AI 서비스 공용(A4-021).
//
// 예전에는 근무 불가 해석(`ai-parse.service`)과 근무표 조정(`ai-roster.service`)이 같은 8개 코드를 각자 매핑해,
// 서버에 코드가 늘면 한쪽만 고쳐질 수 있었다. 원인 문장은 두 기능이 같고 "대신 무엇을 할 수 있는가"만 다르다:
//  - 근무 불가 해석: 행동은 "…해 주세요."로 끝나고, 호출부가 모든 문구 끝에 " 달력에서 직접 입력할 수 있습니다."를 붙인다.
//  - 근무표 조정: 행동 문장 안에 대안을 넣는다("…하거나 기존 자동 생성을 사용해 주세요.")·설정 위치까지 짚는다.
// 문구는 화면에 보이는 그대로다 — `ai-error-messages.test.ts`가 두 기능의 전체 문장을 고정한다.

export interface AiFeatureWording {
  /** 행동 문장에 넣을 대안("기존 자동 생성을 사용"). 없으면 행동만 "…해 주세요."로 끝낸다. */
  alternative?: string;
  /** 시간 초과 때 나눠 다시 보낼 단위("요청"·"문장"). */
  unit: string;
  /** 권한·모델 오류에서 설정 위치(Google AI Studio·현재 Google 프로젝트)까지 짚는가. */
  pointToConsole: boolean;
}

/** 제공자 오류 코드면 그 문구, 아니면 null(기능별 코드·모르는 코드는 호출부가 고른다). */
export function aiProviderErrorMessage(code: unknown, wording: AiFeatureWording): string | null {
  const act = (verb: string) => (wording.alternative ? `${verb}하거나 ${wording.alternative}해 주세요.` : `${verb}해 주세요.`);
  switch (code) {
    case "ai-provider-quota-exceeded":
      return `Gemini API 사용 한도에 도달했습니다. ${act("잠시 후 다시 시도")}`;
    case "ai-provider-key-invalid":
      return `Gemini API 키 설정을 확인해야 합니다. ${act("관리자에게 문의")}`;
    case "ai-provider-request-invalid":
      return `Gemini가 요청 형식을 거부했습니다. API 키 오류로 확정된 것은 아닙니다. ${act("관리자에게 문의")}`;
    case "ai-provider-permission-denied":
      return `Gemini API 사용 권한이 거부되었습니다. ${wording.pointToConsole ? "Google AI Studio에서 " : ""}키의 API·웹사이트·IP 제한과 프로젝트 권한을 확인해 주세요.`;
    case "ai-provider-precondition-failed":
      return "Google 프로젝트에서 Gemini 사용 조건을 충족하지 못했습니다. 무료 등급 지원 지역과 프로젝트 상태를 확인해 주세요.";
    case "ai-provider-model-unavailable":
      return `${wording.pointToConsole ? "현재 Google 프로젝트에서 " : ""}설정된 Gemini 모델을 사용할 수 없습니다. 관리자에게 모델 접근 상태 확인을 요청해 주세요.`;
    case "ai-provider-unavailable":
      return `Gemini 연결이 원활하지 않습니다. ${act("잠시 후 다시 시도")}`;
    case "ai-provider-timeout":
      return `Gemini 응답 시간이 초과되었습니다. ${act(`${wording.unit}을 나눠 다시 시도`)}`;
    default:
      return null;
  }
}
