// src/domain/client/clientEditorForm.ts
// 대상자 한도 편집 폼 → 저장 요청(변경 필드 + 삭제 필드).
//
// 여기서 정하는 값이 바우처 계산 전체의 입력이다(활동지원 한도·이월·명절 추가·장기요양 등급과 데이케어 가산·
// 돌봄코치 연간·시니어 회차). 그런데 규칙이 ClientInlineEditor의 147줄짜리 handleSave 안에만
// 있어 테스트가 없었다.
//
// 핵심 규칙 두 가지:
//  ① **빈 칸은 "0"이 아니라 "삭제"**다. 필드를 지우면 문서에서 그 키를 없애야 하며(deleteFields),
//     남겨두면 예전 한도가 계속 적용된다.
//  ② 활동지원 월 한도는 직접 입력이 아니라 **복지부+서울시+지역구 합계**로 정해진다.
import { DEFAULT_CARRYOVER_START_MONTH } from "@/domain/client/clientLimits";
import { LTC_SERVICES, OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { findWeeklyWindowIssues } from "@/domain/availability/availability";
import { isValidPeriodYear, PERIOD_YEAR_MAX, PERIOD_YEAR_MIN } from "@/domain/shared/inputLimits";
import { ACTIVITY_SUPPORT_FUNDS, type ActivitySupportFund } from "@/domain/client/activitySupportFunds";
import type { ActivitySupportVoucher, Client, WeeklyWindows } from "@/types";
import { countsSessions } from "@/domain/service/serviceRegistry";
import { gradeHasDaycareBonus } from "@/domain/service/ltcMonthlyLimit";

export interface ClientEditorFormValues {
  /** 활동지원 바우처 재원별 시간 (문자열 입력 그대로) */
  voucher: Record<ActivitySupportFund, string>;
  carryoverStartMonth: string;
  /** 초기 이월값을 시드로 쓸 연도. 빈 칸이면 미설정(레거시 동작 — 매년 시드). */
  carryoverStartYear: string;
  initialCarryover: string;
  holidayExtraHours: string;
  splitBonusAtMidnight: boolean;
  dayActivityLimit: string;
  dayActivityExtended: boolean;
  dayActivityExtendedHours: string;
  ltcGrade: string;
  /** 데이케어 월 15회 이상·하루 8시간 이상 이용 — 월 한도액 가산(가산 있는 등급에서만 저장한다) */
  ltcDaycareBonus: boolean;
  /** 요양급여 서비스별 시간 한도 */
  ltcLimits: Record<string, string>;
  /** 그 밖의 서비스별 한도(시니어는 회차) */
  limits: Record<string, string>;
  careCoachAnnual: string;
  /** 이용 가능 시간대. undefined = 미설정(제약 없음)이며, 저장 시 키를 지운다. */
  availableWindows: WeeklyWindows | undefined;
  /** 1회 이용시간(h) 문자열. 빈 칸이면 패턴·이력에서 유추한다. */
  defaultSessionHours: string;
  team: string;
  assigneeIds: string[];
  /** 담당자 배정과 팀은 관리자만 바꿀 수 있다(서버도 같은 기준으로 거부한다). */
  isAdmin: boolean;
}

/** 화면이 들고 있는 입력 — 저장 때 관리자 여부만 더해 `buildClientEditorUpdate`에 넘긴다. */
export type ClientEditorFields = Omit<ClientEditorFormValues, "isAdmin">;

/** 숫자 필드 → 입력 문자열. 없으면 빈 칸(= 미설정). */
function inputOf(value: number | undefined): string {
  return value !== undefined ? String(value) : "";
}

/**
 * 대상자 문서 → 편집 폼 초기값. 빈 칸은 "미설정"이고 그대로 저장하면 그 키를 지운다(빈 칸 = 삭제).
 * 예외 둘: 이월 시작월은 비어 있으면 1월로 보이고(저장도 1), 확장형 체크는 키가 있느냐로 정한다.
 */
export function clientEditorFieldsFromClient(client: Client): ClientEditorFields {
  const limitInputs = (services: readonly string[]) =>
    Object.fromEntries(services.map((service) => [service, inputOf(client.serviceLimits?.[service])]));
  return {
    voucher: {
      national: inputOf(client.activitySupportVoucher?.national),
      metro: inputOf(client.activitySupportVoucher?.metro),
      district: inputOf(client.activitySupportVoucher?.district),
    },
    carryoverStartMonth: String(client.activitySupportCarryoverStartMonth ?? DEFAULT_CARRYOVER_START_MONTH),
    carryoverStartYear: inputOf(client.activitySupportCarryoverStartYear),
    initialCarryover: inputOf(client.activitySupportInitialCarryover),
    holidayExtraHours: inputOf(client.activitySupportLunarHolidayExtraHours),
    splitBonusAtMidnight: client.splitBonusAtMidnight === true,
    dayActivityLimit: inputOf(client.serviceLimits?.["주간활동"]),
    dayActivityExtended: client.dayActivityExtendedHours !== undefined,
    dayActivityExtendedHours: inputOf(client.dayActivityExtendedHours),
    ltcGrade: client.longTermCareGrade ?? "",
    ltcDaycareBonus: client.longTermCareDaycareBonus === true,
    ltcLimits: limitInputs(LTC_SERVICES),
    limits: limitInputs(OTHER_SERVICES),
    careCoachAnnual: inputOf(client.careCoachAnnualLimit),
    availableWindows: client.availableWindows,
    defaultSessionHours: inputOf(client.defaultSessionHours),
    team: client.team ?? "",
    assigneeIds: [...(client.assigneeIds ?? [])],
  };
}

interface ClientEditorFormResult {
  /** 필드 키 → 오류 문구. 비어 있으면 저장 가능. */
  errors: Record<string, string>;
  updates: Partial<Client>;
  deleteFields: string[];
}

/**
 * 빈 문자열은 undefined(=미설정), 그 밖에는 숫자로. 숫자가 아니면 NaN이 그대로 나온다.
 * 키 자체가 없는 경우(해당 서비스 칸이 렌더되지 않은 화면)도 미설정으로 본다.
 */
function parseHours(value: string | undefined): number | undefined {
  return !value || value.trim() === "" ? undefined : Number(value.trim());
}

function isInvalidNumber(value: number | undefined): boolean {
  return value !== undefined && (Number.isNaN(value) || value < 0);
}

export function buildClientEditorUpdate(form: ClientEditorFormValues, previous?: Client): ClientEditorFormResult {
  const errors: Record<string, string> = {};

  // ② 활동지원 월 한도 = 재원 3종 합계
  const voucherParsed: ActivitySupportVoucher = {};
  for (const key of ACTIVITY_SUPPORT_FUNDS) {
    const n = parseHours(form.voucher[key]);
    if (n === undefined) continue;
    if (isInvalidNumber(n)) { errors[`voucher-${key}`] = "올바른 시간을 입력해주세요."; continue; }
    voucherParsed[key] = n;
  }
  const activityTotal = Object.values(voucherParsed).reduce((sum, v) => sum + (v ?? 0), 0);

  const dayN = parseHours(form.dayActivityLimit);
  if (isInvalidNumber(dayN)) errors["dayActivity"] = "올바른 시간을 입력해주세요.";

  // 확장형은 체크했으면 시간이 반드시 있어야 한다 — 체크 상태를 이 필드가 있느냐로 저장하기 때문이다
  // (체크 해제 = 키 삭제). 활동지원에서 빼는 시간은 이 값이 아니라 연도별 값이다(clientLimits, A2-002).
  const dayExtN = form.dayActivityExtended ? parseHours(form.dayActivityExtendedHours) : undefined;
  if (form.dayActivityExtended && (dayExtN === undefined || isInvalidNumber(dayExtN))) {
    errors["dayActivityExtended"] = "확장형 시간을 입력해주세요.";
  }

  const serviceLimits: Record<string, number> = {};
  if (activityTotal > 0) serviceLimits["활동지원"] = activityTotal;
  if (dayN !== undefined && !errors["dayActivity"]) serviceLimits["주간활동"] = dayN;

  for (const service of LTC_SERVICES) {
    const n = parseHours(form.ltcLimits[service]);
    if (n === undefined) continue;
    if (isInvalidNumber(n)) { errors[`limit-${service}`] = "올바른 시간을 입력해주세요."; continue; }
    serviceLimits[service] = n;
  }
  for (const service of OTHER_SERVICES) {
    const n = parseHours(form.limits[service]);
    if (n === undefined) continue;
    if (isInvalidNumber(n)) {
      errors[`limit-${service}`] = countsSessions(service) ? "올바른 회차를 입력해주세요." : "올바른 시간을 입력해주세요.";
      continue;
    }
    // 시니어는 시간이 아니라 회차라 소수점이 있을 수 없다.
    if (countsSessions(service) && !Number.isInteger(n)) {
      errors[`limit-${service}`] = "정수만 입력 가능합니다.";
      continue;
    }
    serviceLimits[service] = n;
  }

  const annualN = parseHours(form.careCoachAnnual);
  if (isInvalidNumber(annualN)) errors["careCoachAnnual"] = "올바른 시간을 입력해주세요.";

  // ⚠️ 예전에는 `parseInt`를 검증 없이 그대로 대입해, 빈 칸이 `NaN`으로 저장 시도되고
  //    서버가 어느 필드인지 알려주지 않는 `invalid-client-input`으로 거부했다.
  //    다른 필드와 같은 경로(검증 → put)를 타게 한다.
  const carryoverStartMonthN = parseHours(form.carryoverStartMonth);
  if (carryoverStartMonthN !== undefined
    && (!Number.isInteger(carryoverStartMonthN) || carryoverStartMonthN < 1 || carryoverStartMonthN > 12)) {
    errors["carryoverStartMonth"] = "1~12 사이의 달을 선택해주세요.";
  }
  const carryoverStartYearN = parseHours(form.carryoverStartYear);
  if (carryoverStartYearN !== undefined
    && !isValidPeriodYear(carryoverStartYearN)) {
    errors["carryoverStartYear"] = `${PERIOD_YEAR_MIN}~${PERIOD_YEAR_MAX} 사이의 연도를 입력해주세요.`;
  }
  const initialCarryoverN = parseHours(form.initialCarryover);
  if (isInvalidNumber(initialCarryoverN)) errors["initialCarryover"] = "올바른 시간을 입력해주세요.";
  if (initialCarryoverN !== undefined && initialCarryoverN > 0
    && carryoverStartYearN === undefined
    && (previous?.activitySupportInitialCarryover !== initialCarryoverN
      || previous?.activitySupportCarryoverStartYear !== undefined)) {
    errors["carryoverStartYear"] = "초기 이월값을 설정하거나 변경할 때 시작 연도를 입력해주세요.";
  }

  const holidayExtraN = parseHours(form.holidayExtraHours);
  if (isInvalidNumber(holidayExtraN)) errors["holidayExtra"] = "올바른 시간을 입력해주세요.";

  const sessionHoursN = parseHours(form.defaultSessionHours);
  if (sessionHoursN !== undefined && (Number.isNaN(sessionHoursN) || sessionHoursN <= 0 || sessionHoursN > 24)) {
    errors["defaultSessionHours"] = "0보다 크고 24 이하인 시간을 입력해주세요.";
  }
  // 시간대 검증은 서버와 같은 함수를 쓴다 — 두 벌로 두면 화면은 통과하고 저장만 실패한다.
  if (findWeeklyWindowIssues(form.availableWindows).length > 0) {
    errors["availableWindows"] = "시간대를 확인해주세요.";
  }

  if (Object.keys(errors).length > 0) return { errors, updates: {}, deleteFields: [] };

  // ① 빈 칸 = 삭제. 값이 있으면 updates, 없으면 deleteFields로 보낸다.
  const updates: Partial<Client> = { serviceLimits };
  const deleteFields: string[] = [];
  const put = <K extends keyof Client>(key: K, value: Client[K] | undefined) => {
    if (value !== undefined) updates[key] = value;
    else deleteFields.push(key as string);
  };

  if (form.isAdmin) {
    updates.assigneeIds = form.assigneeIds;
    put("team", form.team || undefined);
  }
  put("activitySupportVoucher", Object.keys(voucherParsed).length > 0 ? voucherParsed : undefined);
  put("activitySupportCarryoverStartMonth", carryoverStartMonthN);
  put("activitySupportCarryoverStartYear", carryoverStartYearN);
  put("activitySupportInitialCarryover", initialCarryoverN);
  // 0시간은 "명절 추가 없음"과 같으므로 저장하지 않는다.
  put("activitySupportLunarHolidayExtraHours", holidayExtraN !== undefined && holidayExtraN > 0 ? holidayExtraN : undefined);
  put("splitBonusAtMidnight", form.splitBonusAtMidnight ? true : undefined);
  put("dayActivityExtendedHours", form.dayActivityExtended ? dayExtN : undefined);
  put("longTermCareGrade", form.ltcGrade || undefined);
  // 등급을 빼거나 가산 없는 등급(인지지원등급)으로 바꾸면 체크도 지운다 — 남겨 두면 등급을 다시 고를 때 저절로 가산된다.
  put("longTermCareDaycareBonus", form.ltcDaycareBonus && gradeHasDaycareBonus(form.ltcGrade || undefined) ? true : undefined);
  put("careCoachAnnualLimit", annualN);
  // 요일이 하나도 없는 빈 객체는 "전 요일 불가"라 사용자가 의도한 값이 아니다 — 미설정으로 되돌린다.
  put(
    "availableWindows",
    form.availableWindows && Object.keys(form.availableWindows).length > 0
      ? form.availableWindows
      : undefined,
  );
  put("defaultSessionHours", sessionHoursN);

  return { errors, updates, deleteFields };
}
