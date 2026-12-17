// src/features/settings/components/client/editorSectionSummary.ts
// 대상자 편집의 '요약 먼저, 고칠 묶음만 펼치기'(사용자 결정 2026-12-17 — 한 번 정하면 자주 바꾸지 않는다) — 묶음마다 한 줄 요약,
// 검증 오류가 어느 묶음에 붙는지(저장 때 그 묶음을 펼친다), 마지막 저장 뒤 고친 묶음이 어디인지를 정한다. 화면 없는 순수 함수다.
import { WEEKDAY_LABELS } from "@/constants";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { LTC_SERVICES } from "@/domain/client/clientLimitFields";
import { ACTIVITY_SUPPORT_FUNDS, activitySupportFundLabel } from "@/domain/client/activitySupportFunds";
import { gradeHasDaycareBonus } from "@/domain/service/ltcMonthlyLimit";
import { hasAnnualLimit, serviceUnitLabel } from "@/domain/service/serviceRegistry";
import { ACTIVITY_GROUP, DAY_ACTIVITY_GROUP, EDITOR_SERVICE_GROUPS, LTC_GROUP } from "@/features/settings/components/client/editorServiceGroups";

export const TEAM_SECTION = "팀";
export const ASSIGNEE_SECTION = "담당자";
export const AVAILABILITY_SECTION = "이용 시간대";

const text = (value: string | undefined) => (value ?? "").trim();

/** 활동지원 — 월 합계(재원별), 이월 시작, 명절 추가, 자정 분할. */
function activitySummary(form: ClientEditorFields): string[] {
  const funds = ACTIVITY_SUPPORT_FUNDS.filter((fund) => text(form.voucher[fund]) !== "");
  const total = funds.reduce((sum, fund) => sum + (Number(form.voucher[fund]) || 0), 0);
  const parts = [
    funds.length === 0
      ? "바우처 시간 없음"
      : `월 ${total}h (${funds.map((fund) => `${activitySupportFundLabel(fund)} ${text(form.voucher[fund])}`).join(" + ")})`,
  ];
  const year = text(form.carryoverStartYear);
  const initial = text(form.initialCarryover);
  if (year !== "") parts.push(`이월 ${year}년 ${form.carryoverStartMonth}월부터${initial !== "" && Number(initial) !== 0 ? ` ${initial}h` : ""}`);
  else if (initial !== "" && Number(initial) !== 0) parts.push(`이월 매년 ${form.carryoverStartMonth}월 ${initial}h로 다시 시작`);
  if (text(form.holidayExtraHours) !== "") parts.push(`명절 추가 ${text(form.holidayExtraHours)}h`);
  if (form.splitBonusAtMidnight) parts.push("자정 분할");
  return parts;
}

function ltcSummary(form: ClientEditorFields): string[] {
  const parts = [text(form.ltcGrade) || "등급 없음"];
  if (form.ltcDaycareBonus && gradeHasDaycareBonus(form.ltcGrade || undefined)) parts.push("데이케어 가산");
  for (const service of LTC_SERVICES) {
    if (text(form.ltcLimits[service]) !== "") parts.push(`${service} ${text(form.ltcLimits[service])}h`);
  }
  return parts;
}

function serviceSummary(group: string, form: ClientEditorFields): string[] {
  if (group === DAY_ACTIVITY_GROUP) {
    const parts = [text(form.dayActivityLimit) ? `${text(form.dayActivityLimit)}h` : "한도 없음"];
    if (form.dayActivityExtended) parts.push(text(form.dayActivityExtendedHours) ? `확장형 ${text(form.dayActivityExtendedHours)}h` : "확장형");
    return parts;
  }
  const limit = text(form.limits[group]);
  const parts = [limit ? `${limit}${serviceUnitLabel(group)}` : "한도 없음"];
  if (hasAnnualLimit(group) && text(form.careCoachAnnual)) parts.push(`연간 ${text(form.careCoachAnnual)}h`);
  return parts;
}

/** 이용 시간대 — 미설정(키 없음)은 '언제든', `{}`는 '모든 요일 불가'(의미가 다르다 — `domain/availability/availability.ts`). */
function availabilitySummary(form: ClientEditorFields): string[] {
  const windows = form.availableWindows;
  const parts: string[] = [];
  if (windows === undefined) parts.push("언제든 가능 (지정 안 함)");
  else {
    const days = WEEKDAY_LABELS.flatMap((label, dow) => {
      const list = windows[dow];
      return list && list.length > 0 ? [`${label} ${list.map((w) => `${w.startTime}–${w.endTime}`).join(", ")}`] : [];
    });
    parts.push(...(days.length > 0 ? days : ["모든 요일 불가"]));
  }
  if (text(form.defaultSessionHours)) parts.push(`1회 ${text(form.defaultSessionHours)}h`);
  return parts;
}

/** 서비스 묶음·이용 시간대의 한 줄 요약 조각 — 화면이 ' · '로 잇고 첫 조각을 굵게 보인다. 팀·담당자는 화면이 이름으로 만든다. */
export function sectionSummary(section: string, form: ClientEditorFields): string[] {
  if (section === ACTIVITY_GROUP) return activitySummary(form);
  if (section === LTC_GROUP) return ltcSummary(form);
  if (section === AVAILABILITY_SECTION) return availabilitySummary(form);
  return serviceSummary(section, form);
}

/** 검증 오류 키(`buildClientEditorUpdate`) → 그 칸이 있는 묶음. 저장이 막히면 이 묶음들을 펼쳐 오류를 보인다. */
export function sectionOfErrorKey(key: string): string | undefined {
  if (key.startsWith("voucher-") || ["carryoverStartYear", "carryoverStartMonth", "initialCarryover", "holidayExtra"].includes(key)) return ACTIVITY_GROUP;
  if (key === "dayActivity" || key === "dayActivityExtended") return DAY_ACTIVITY_GROUP;
  if (key === "careCoachAnnual") return EDITOR_SERVICE_GROUPS.find(hasAnnualLimit);
  if (key === "defaultSessionHours" || key === "availableWindows") return AVAILABILITY_SECTION;
  if (key.startsWith("limit-")) {
    const service = key.slice("limit-".length);
    return (LTC_SERVICES as readonly string[]).includes(service) ? LTC_GROUP : service;
  }
  return undefined;
}

export function sectionsWithErrors(errors: Record<string, string>): string[] {
  return [...new Set(Object.keys(errors).map(sectionOfErrorKey).filter((section): section is string => !!section))];
}

/** 묶음이 다루는 입력만 — 마지막 저장 값과 견줘 '고친 곳'을 찾는다. */
function sectionValues(section: string, form: ClientEditorFields): unknown {
  switch (section) {
    case TEAM_SECTION: return form.team;
    case ASSIGNEE_SECTION: return form.assigneeIds;
    case AVAILABILITY_SECTION: return [form.availableWindows ?? null, form.defaultSessionHours];
    case ACTIVITY_GROUP:
      return [form.voucher, form.carryoverStartMonth, form.carryoverStartYear, form.initialCarryover, form.holidayExtraHours, form.splitBonusAtMidnight];
    case LTC_GROUP: return [form.ltcGrade, form.ltcDaycareBonus, form.ltcLimits];
    case DAY_ACTIVITY_GROUP: return [form.dayActivityLimit, form.dayActivityExtended, form.dayActivityExtendedHours];
    default: return [form.limits[section] ?? "", hasAnnualLimit(section) ? form.careCoachAnnual : null];
  }
}

/** 마지막 저장(처음에는 문서) 뒤 값이 바뀐 묶음 — 화면 순서(팀 → 담당자 → 서비스 → 이용 시간대). */
export function changedSections(form: ClientEditorFields, saved: ClientEditorFields): string[] {
  return [TEAM_SECTION, ASSIGNEE_SECTION, ...EDITOR_SERVICE_GROUPS, AVAILABILITY_SECTION].filter(
    (section) => JSON.stringify(sectionValues(section, form)) !== JSON.stringify(sectionValues(section, saved)),
  );
}
