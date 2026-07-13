// src/constants/colors.ts
// 서비스별 색상 — 범례/카드 hex와 일정 카드 반전 스타일(Tailwind 클래스).

// 리뉴얼(2026-07-13): 활동지원을 새 브랜드 블루(#0A5FB8)로 재지정 + 나머지 hue는 유지하되
// 채도 ~10~15% 낮춰 "레인보우" 느낌을 줄임(범례 점·강조 바·인력색과 한 시스템으로 읽히게).
// 중립색(시니어·일용근로 회색)은 그대로. accent(colors 배지 옆 hex)와 항상 동일값 유지.
export const SERVICE_COLORS: Record<string, string> = {
  활동지원: "#0A5FB8",
  방문요양: "#1F9E79",
  주간활동: "#8968D6",
  데이케어: "#DE9526",
  방문목욕: "#2AA3B8",
  시니어: "#9CA3AF",
  돌봄코치: "#3F3993",
  일용근로: "#6B7280",
  자부담: "#DC4B4B",
};

/**
 * 일정 카드 반전 스타일 — 연한 틴트 카드 + 진한 글자 + 솔리드 약어 배지.
 * badge/card는 전체 리터럴 Tailwind 클래스(JIT 안전), accent는 SERVICE_COLORS와 동일 hex.
 * 배지 전경/배경 대비는 전 서비스 WCAG AA(≥4.5:1) 충족 — amber/cyan은 흰 글자 금지 조합 회피.
 */
export interface ServiceColorStyle {
  badge: string;
  card: string;
  accent: string;
}

export const SERVICE_COLOR_STYLES: Record<string, ServiceColorStyle> = {
  // 활동지원은 새 브랜드 블루로 재지정(bg-blue-700, 흰글자 AA). 나머지 badge/card는 이미 AA·차분해 유지,
  // accent hex만 SERVICE_COLORS와 동일하게 채도 정돈값 반영.
  활동지원: { badge: "bg-blue-700 text-white", card: "bg-blue-50 border-blue-200", accent: "#0A5FB8" },
  방문요양: { badge: "bg-emerald-700 text-white", card: "bg-emerald-50 border-emerald-200", accent: "#1F9E79" },
  주간활동: { badge: "bg-violet-600 text-white", card: "bg-violet-50 border-violet-200", accent: "#8968D6" },
  데이케어: { badge: "bg-amber-400 text-amber-950", card: "bg-amber-50 border-amber-200", accent: "#DE9526" },
  방문목욕: { badge: "bg-cyan-700 text-white", card: "bg-cyan-50 border-cyan-200", accent: "#2AA3B8" },
  // 자부담은 눈에 잘 띄는 빨강 계열. 빨강과 혼동을 피하려 시니어는 회색, 돌봄코치는 남색(인디고).
  시니어: { badge: "bg-gray-500 text-white", card: "bg-gray-50 border-gray-200", accent: "#9CA3AF" },
  돌봄코치: { badge: "bg-indigo-800 text-white", card: "bg-indigo-50 border-indigo-200", accent: "#3F3993" },
  일용근로: { badge: "bg-gray-700 text-white", card: "bg-gray-50 border-gray-300", accent: "#6B7280" },
  자부담: { badge: "bg-red-600 text-white", card: "bg-red-50 border-red-200", accent: "#DC4B4B" },
};

/** 레거시/미등록 서비스명 폴백 */
export const DEFAULT_SERVICE_COLOR_STYLE: ServiceColorStyle = {
  badge: "bg-gray-600 text-white",
  card: "bg-gray-50 border-gray-200",
  accent: "#6B7280",
};
