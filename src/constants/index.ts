// src/constants/index.ts

export const SERVICES = [
  "활동지원",
  "방문요양",
  "주간활동",
  "주간활동(확장형)",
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
  "주간활동(확장형)": "주확",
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
  "주간활동(확장형)": "#6D28D9",
  데이케어: "#F59E0B",
  방문목욕: "#06B6D4",
  시니어: "#EC4899",
  돌봄코치: "#F97316",
  일용근로: "#6B7280",
  자부담: "#9CA3AF",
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
