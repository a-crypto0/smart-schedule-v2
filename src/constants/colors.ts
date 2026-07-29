// src/constants/colors.ts
// 서비스별 색상 — 범례/카드 hex와 일정 카드 반전 스타일(Tailwind 클래스).

// 리뉴얼(2026-07-13): 활동지원을 새 브랜드 블루(#0A5FB8)로 재지정 + 나머지 hue는 유지하되
// 채도 ~10~15% 낮춰 "레인보우" 느낌을 줄임(범례 점·강조 바·인력색과 한 시스템으로 읽히게).
// 중립색(시니어·일용근로 회색)은 그대로. accent(colors 배지 옆 hex)와 항상 동일값 유지.
//
// 배지 구분 개선(2026-07-28): 가장 많이 쓰는 활동지원·방문요양·돌봄코치·자부담이 색으로 확실히
// 구분되도록 조정. 주황(돌봄코치)이 빨강(자부담)과 비슷하다는 피드백을 반영해 다시 재배치:
// ① 돌봄코치 → 노랑(yellow, 빨강과 확실히 분리), ② 데이케어 → 마젠타/핑크(pink, 빨강·주황 계열 회피),
// ③ 활동지원 → 연한 파랑(blue-400), ④ 방문요양 → 쨍한 초록(green-500). 활동지원(연한 파랑)과
// 방문요양(쨍한 초록)은 색상+밝기로 동시에 구분. 나머지(주간활동/방문목욕/시니어/일용근로)는
// 구분만 되면 되므로 유지.
export const SERVICE_COLORS: Record<string, string> = {
  활동지원: "#60A5FA",
  방문요양: "#22C55E",
  주간활동: "#8968D6",
  데이케어: "#DB2777",
  방문목욕: "#2AA3B8",
  시니어: "#9CA3AF",
  돌봄코치: "#FACC15",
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
  // 활동지원: 연한 파랑(blue-400)+진한 글자. 방문요양(쨍한 초록)과 색상+밝기로 동시에 구분. 대비 5.8:1(AA).
  활동지원: { badge: "bg-blue-400 text-blue-950", card: "bg-blue-50 border-blue-200", accent: "#60A5FA" },
  // 방문요양: 쨍한 초록(green-500)+진한 글자. 연한 파랑(활동지원)과 확실히 구분. 대비 6.5:1(AA).
  방문요양: { badge: "bg-green-500 text-green-950", card: "bg-green-50 border-green-200", accent: "#22C55E" },
  주간활동: { badge: "bg-violet-600 text-white", card: "bg-violet-50 border-violet-200", accent: "#8968D6" },
  // 데이케어: 주황·빨강 계열과 겹치지 않게 마젠타/핑크(pink-600, 흰글자). 대비 4.6:1(AA).
  데이케어: { badge: "bg-pink-600 text-white", card: "bg-pink-50 border-pink-200", accent: "#DB2777" },
  방문목욕: { badge: "bg-cyan-700 text-white", card: "bg-cyan-50 border-cyan-200", accent: "#2AA3B8" },
  // 자부담은 눈에 잘 띄는 빨강 계열. 빨강과 혼동을 피하려 시니어는 회색을 유지.
  시니어: { badge: "bg-gray-500 text-white", card: "bg-gray-50 border-gray-200", accent: "#9CA3AF" },
  // 돌봄코치: 주황이 자부담(빨강)과 비슷하다는 피드백으로 노랑(yellow-400)+진한 글자로 변경. 빨강과 확실히 분리. 대비 AA.
  돌봄코치: { badge: "bg-yellow-400 text-yellow-950", card: "bg-yellow-50 border-yellow-200", accent: "#FACC15" },
  일용근로: { badge: "bg-gray-700 text-white", card: "bg-gray-50 border-gray-300", accent: "#6B7280" },
  자부담: { badge: "bg-red-600 text-white", card: "bg-red-50 border-red-200", accent: "#DC4B4B" },
};

/** 레거시/미등록 서비스명 폴백 */
export const DEFAULT_SERVICE_COLOR_STYLE: ServiceColorStyle = {
  badge: "bg-gray-600 text-white",
  card: "bg-gray-50 border-gray-200",
  accent: "#6B7280",
};
