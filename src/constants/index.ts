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
  시니어: "#EC4899",
  돌봄코치: "#F97316",
  일용근로: "#6B7280",
  자부담: "#9CA3AF",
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
  시니어: { badge: "bg-pink-700 text-white", card: "bg-pink-50 border-pink-200", accent: "#EC4899" },
  돌봄코치: { badge: "bg-orange-700 text-white", card: "bg-orange-50 border-orange-200", accent: "#F97316" },
  일용근로: { badge: "bg-gray-700 text-white", card: "bg-gray-50 border-gray-300", accent: "#6B7280" },
  자부담: { badge: "bg-gray-500 text-white", card: "bg-gray-50 border-gray-200", accent: "#9CA3AF" },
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

/**
 * ─── 주거코치 기능 노출 스위치 ──────────────────────────────────────────────
 * 주거코치(= `coach` 역할 + `houseCoachShifts` 야간 근무)를 이 앱에서 관리하지 않기로 하여
 * 관련 UI를 전부 숨겼습니다(달력 레이어/카드/모달, 날짜 액션 메뉴의 "주거코치 근무",
 * 계정 역할 선택/필터의 "주거코치", 데이터 초기화·급여명세서의 안내 문구 등).
 *
 * 데이터/서비스/API/Firestore 규칙/타입/급여 환산 로직은 그대로 보존했으므로
 * 이 값을 `true`로 바꾸면 숨겼던 주거코치 UI가 그대로 복원됩니다(주석을 푸는 것과 동일).
 *
 * 복원 시 함께 확인할 것: 기존 `coach` 계정/`houseCoachShifts` 데이터는 삭제하지 않았으므로
 * 별도 마이그레이션 없이 다시 노출됩니다.
 */
export const HOUSE_COACH_ENABLED: boolean = false;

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
