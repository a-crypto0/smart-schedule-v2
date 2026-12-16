// src/features/settings/components/client/editorServiceGroups.ts
// 대상자 편집의 '쓰는 서비스만 보이기'(사용자 요청 2026-12-16) — 값이 하나라도 든 묶음만 펼치고, 나머지는 '서비스 추가'로 연다.
// 숨기는 것은 입력이 모두 빈 묶음뿐이고 폼 값은 그대로 둔다 — 숨겨도 저장 요청(`buildClientEditorUpdate`)은 바뀌지 않는다.
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { hasAnnualLimit } from "@/domain/service/serviceRegistry";

export const ACTIVITY_GROUP = "활동지원";
export const LTC_GROUP = "장기요양";
export const DAY_ACTIVITY_GROUP = "주간활동";

/** 편집기의 묶음 순서 — 카드 순서와 '서비스 추가' 단추 순서가 같다. 장기요양은 방문 3종을 한 묶음으로 연다. */
export const EDITOR_SERVICE_GROUPS: readonly string[] = [ACTIVITY_GROUP, LTC_GROUP, DAY_ACTIVITY_GROUP, ...OTHER_SERVICES];

/** 서비스 색 점에 쓸 서비스 이름 — 장기요양 묶음은 방문요양 색이다. */
export function serviceGroupDot(group: string): string {
  return group === LTC_GROUP ? "방문요양" : group;
}

const filled = (value: string | undefined) => (value ?? "").trim() !== "";

/**
 * 그 묶음에 값이 하나라도 들었는가. 이월 시작월은 늘 값(기본 1월)이 있어 세지 않는다.
 * 자정 분할은 활동지원·자부담 공용이지만 칸이 활동지원 카드에 있어, 켜져 있으면 활동지원을 연다 — 숨기면 켜진 설정을 볼 길이 없다.
 */
export function isServiceGroupInUse(group: string, form: ClientEditorFields): boolean {
  switch (group) {
    case ACTIVITY_GROUP:
      return Object.values(form.voucher).some(filled)
        || filled(form.carryoverStartYear) || filled(form.initialCarryover) || filled(form.holidayExtraHours)
        || form.splitBonusAtMidnight;
    case LTC_GROUP:
      return filled(form.ltcGrade) || form.ltcDaycareBonus || Object.values(form.ltcLimits).some(filled);
    case DAY_ACTIVITY_GROUP:
      return filled(form.dayActivityLimit) || form.dayActivityExtended;
    default:
      return filled(form.limits[group]) || (hasAnnualLimit(group) && filled(form.careCoachAnnual));
  }
}

export function usedServiceGroups(form: ClientEditorFields): string[] {
  return EDITOR_SERVICE_GROUPS.filter((group) => isServiceGroupInUse(group, form));
}
