// src/domain/schedule/scheduleErrorMessage.ts
// 근무/주거코치 저장·삭제 API의 오류 코드를 사용자 한국어 안내로 변환한다 — 문구는 오류 코드표(`domain/shared/apiErrorCodes.ts`).
// 클라이언트 사전검증을 통과했더라도 서버가 전체 데이터 기준으로 거부한 사유
// (겹침·한도·레이트리밋·동시성)를 뭉개지 않고 그대로 표면화한다.
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

/** 서버 오류 코드 → 사용자 안내. 표에 없는 코드는 fallback 문구에 코드를 병기해 진단을 돕는다. */
export function scheduleErrorMessage(raw: unknown, fallback: string): string {
  return apiErrorText(raw, fallback);
}
