// src/constants/collections.ts
// Firestore 컬렉션 이름 상수 (문자열 오타 방지 단일 원천).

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
  PUSH_TOKENS: "pushTokens",
  NOTIFICATION_DISPATCH_LOG: "notificationDispatchLog",
  ANNOUNCEMENTS: "announcements",
} as const;
