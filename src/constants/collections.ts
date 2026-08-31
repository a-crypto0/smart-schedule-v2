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
  SCHEDULE_SCENARIOS: "scheduleScenarios",
  SCHEDULE_VERSIONS: "scheduleVersions",
  WORKER_AVAILABILITY: "workerAvailability",
} as const;

/** workerAvailability 안의 상시 요일 문서 id (월별 문서는 "YYYY-MM"). */
export const WEEKLY_AVAILABILITY_DOC_ID = "weekly";

/** `/api/schedules/by-workers`가 한 번에 받는 인력 수. by-clients의 30명과 같은 이유(읽기 예산). */
export const MAX_WORKERS_PER_REQUEST = 30;
