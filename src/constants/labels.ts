// src/constants/labels.ts
// 역할·근태·주거코치 하루유형·요일의 한국어 표시 라벨.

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

/** 요일 한 글자 — `Date#getDay()` 순서(일=0 … 토=6). 화면·CSV·인쇄가 13곳에 따로 적어 두던 것(A6-075). */
export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;
