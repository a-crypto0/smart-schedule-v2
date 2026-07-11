// src/constants/colors.ts
// 서비스별 색상 — 범례/카드 hex와 일정 카드 반전 스타일(Tailwind 클래스).

export const SERVICE_COLORS: Record<string, string> = {
  활동지원: "#3B82F6",
  방문요양: "#10B981",
  주간활동: "#8B5CF6",
  데이케어: "#F59E0B",
  방문목욕: "#06B6D4",
  시니어: "#9CA3AF",
  돌봄코치: "#3730A3",
  일용근로: "#6B7280",
  자부담: "#EF4444",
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
  활동지원: { badge: "bg-blue-600 text-white", card: "bg-blue-50 border-blue-200", accent: "#3B82F6" },
  방문요양: { badge: "bg-emerald-700 text-white", card: "bg-emerald-50 border-emerald-200", accent: "#10B981" },
  주간활동: { badge: "bg-violet-600 text-white", card: "bg-violet-50 border-violet-200", accent: "#8B5CF6" },
  데이케어: { badge: "bg-amber-400 text-amber-950", card: "bg-amber-50 border-amber-200", accent: "#F59E0B" },
  방문목욕: { badge: "bg-cyan-700 text-white", card: "bg-cyan-50 border-cyan-200", accent: "#06B6D4" },
  // 자부담은 눈에 잘 띄는 빨강 계열. 빨강과 혼동을 피하려 시니어는 회색, 돌봄코치는 남색(인디고).
  시니어: { badge: "bg-gray-500 text-white", card: "bg-gray-50 border-gray-200", accent: "#9CA3AF" },
  돌봄코치: { badge: "bg-indigo-800 text-white", card: "bg-indigo-50 border-indigo-200", accent: "#3730A3" },
  일용근로: { badge: "bg-gray-700 text-white", card: "bg-gray-50 border-gray-300", accent: "#6B7280" },
  자부담: { badge: "bg-red-600 text-white", card: "bg-red-50 border-red-200", accent: "#EF4444" },
};

/** 레거시/미등록 서비스명 폴백 */
export const DEFAULT_SERVICE_COLOR_STYLE: ServiceColorStyle = {
  badge: "bg-gray-600 text-white",
  card: "bg-gray-50 border-gray-200",
  accent: "#6B7280",
};
