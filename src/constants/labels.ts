// src/constants/labels.ts
// 주거코치 하루 유형 코드표와 요일 라벨. 역할은 `src/domain/access/roles.ts`, 근태 유형은 `src/domain/payroll/staffAttendance.ts`.
import type { HouseCoachDayType } from "@/types";

/**
 * 주거코치 하루 유형 코드표(설계 D5-01) — 표 선언 순서 = 근무 창 선택지 순서. `work`는 저장하지 않는다(키 없음 = 근무).
 * 검사(`src/domain/coach/houseCoachValidation.ts`)·급여 CSV·근무표 칸·달력 카드가 이 표 하나를 읽는다. 급여(domain/payroll)와
 * 코치(domain/coach)가 함께 읽어야 해 두 층보다 아래인 여기에 둔다.
 * `short`는 근무표 칸처럼 좁은 곳의 글자, `tone`은 칸·카드 바탕(Tailwind 리터럴), `border`는 달력 카드 테두리.
 */
export const HOUSE_COACH_DAY_TYPE_TABLE = {
  work: { label: "근무", short: "근무", tone: "bg-purple-100 text-purple-700", border: "border-purple-200/60" },
  weeklyRest: { label: "주휴", short: "주휴", tone: "bg-sky-100 text-sky-700", border: "border-sky-200/60" },
  annualLeave: { label: "연차", short: "연차", tone: "bg-emerald-100 text-emerald-700", border: "border-emerald-200/60" },
  education: { label: "교육·회의", short: "교육", tone: "bg-amber-100 text-amber-800", border: "border-amber-200/60" },
} as const satisfies Record<HouseCoachDayType, { label: string; short: string; tone: string; border: string }>;

/**
 * 주거코치 근무를 근무(서비스)와 한 표에 놓을 때의 이름 — 급여 항목·근무표 엑셀 저장의 '서비스'·'구분' 칸, 홈 카드.
 * ⚠️ 서비스 코드가 아니다(서비스 능력표에 없다 — 코치 근무는 `houseCoachShifts`에 따로 저장한다, 설계 D5-06).
 */
export const HOUSE_COACH_SHIFT_LABEL = "주거코치 근무";

export const HOUSE_COACH_DAY_TYPES = Object.keys(HOUSE_COACH_DAY_TYPE_TABLE) as readonly HouseCoachDayType[];

export function isHouseCoachDayType(value: unknown): value is HouseCoachDayType {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(HOUSE_COACH_DAY_TYPE_TABLE, value);
}

/** 하루 유형 라벨 — 모르는 값은 그대로(옛 문서). */
export function houseCoachDayTypeLabel(dayType: string): string {
  return isHouseCoachDayType(dayType) ? HOUSE_COACH_DAY_TYPE_TABLE[dayType].label : dayType;
}

/** 요일 한 글자 — `Date#getDay()` 순서(일=0 … 토=6). 화면·CSV·인쇄가 13곳에 따로 적어 두던 것(A6-075). */
export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;
