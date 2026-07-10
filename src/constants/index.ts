// src/constants/index.ts

export const SERVICES = [
  "활동지원",
  "방문요양",
  "주간활동",
  "데이케어",
  "방문목욕",
  "시니어",
  "돌봄코치",
  "일용근로",
  "자부담",
] as const;

export type ServiceName = typeof SERVICES[number];

export const SERVICE_ABBR: Record<string, string> = {
  활동지원: "활",
  방문요양: "요",
  주간활동: "주",
  데이케어: "데",
  방문목욕: "목",
  시니어: "시",
  돌봄코치: "코",
  일용근로: "일",
  자부담: "자",
};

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

export const ROLE_LABELS: Record<string, string> = {
  admin: "관리자",
  staff: "사회복지사",
  coach: "주거코치",
  worker: "지원인력",
};

/** 여러 역할을 한 줄 라벨로 표시 (예: "주거코치·지원인력") */
export function formatRoleLabels(roles: string[] | undefined): string {
  if (!roles || roles.length === 0) return "";
  return roles.map((role) => ROLE_LABELS[role] ?? role).join("·");
}

export const STAFF_ATTENDANCE_TYPE_LABELS: Record<string, string> = {
  annual: "연차",
  halfAnnual: "반차",
  sick: "병가",
  official: "공가",
};

export const HOUSE_COACH_DAY_TYPE_LABELS: Record<string, string> = {
  work: "근무",
  weeklyRest: "주휴",
  annualLeave: "연차",
  education: "교육·회의",
};

export const COLLECTIONS = {
  USERS: "users",
  CLIENTS: "clients",
  SCHEDULES: "schedules",
  TODOS: "todos",
  HOUSE_COACH_SHIFTS: "houseCoachShifts",
  PATTERNS: "patterns",
  HOLIDAYS: "holidays",
  SETTINGS: "settings",
  UNIT_PRICES: "unitPrices",
  STAFF_ATTENDANCE: "staffAttendance",
  MONTHLY_RATES: "monthlyRates",
} as const;

export const LTC_RATE_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;

export const LTC_GRADES = ["공통", "1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;
