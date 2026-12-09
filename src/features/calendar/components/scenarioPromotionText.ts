// src/features/calendar/components/scenarioPromotionText.ts
// 시나리오 반영 결과(설계 D4-05)를 목록·확인 창 문장으로 — 시각은 이 브라우저의 지역 시각.
import type { ScenarioPromotion } from "@/types";

/** 반영 시각 — 'YY. M. D. 오후 h:mm' 꼴. 읽지 못하면 빈 문자열이 아니라 '알 수 없는 시각'. */
export function formatPromotionAt(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "알 수 없는 시각";
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" }).format(date);
}

/** 목록 한 줄 — '반영됨 · 시각 · 사람 (추가 N · 삭제 N)' / '반영 중단 · 시각 · 사람'. */
export function describePromotion(promotion: ScenarioPromotion): { label: string; detail: string } {
  const who = promotion.byName.trim() || "이름 없음";
  const when = formatPromotionAt(promotion.at);
  if (promotion.status === "interrupted") {
    return { label: "반영 중단", detail: `${when} · ${who} — 실제 근무표가 반만 바뀌었을 수 있습니다` };
  }
  return { label: "반영됨", detail: `${when} · ${who} (추가 ${promotion.added}건 · 삭제 ${promotion.deleted}건)` };
}
