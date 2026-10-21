// src/features/settings/navigation.ts
// 관리 화면 목록 — 왼쪽 메뉴(app-shell)와 모바일 선택 상자가 함께 쓰는 정본.
//
// 예전에는 "운영 관리"를 누른 뒤 그 안의 두 번째 메뉴를 또 골라야 했다. 지금은 화면마다
// 주소(`/settings/{key}`)가 있고 왼쪽 메뉴 한 곳에 묶음으로 바로 나온다 — 홈 카드·알림이
// 그 화면으로 곧장 가고 뒤로 가기·즐겨찾기가 된다.
export const SETTINGS_TABS = [
  { key: "clients", label: "대상자", adminOnly: false },
  { key: "accounts", label: "지원인력·계정", adminOnly: true },
  { key: "availability", label: "근무 불가", adminOnly: false },
  { key: "attendance", label: "근태", adminOnly: true },
  { key: "patterns", label: "반복 패턴", adminOnly: false },
  { key: "coach-roster", label: "주거코치 근무표", adminOnly: true },
  { key: "holidays", label: "공휴일", adminOnly: true },
  { key: "payroll", label: "급여", adminOnly: true },
  { key: "selfpay", label: "자부담", adminOnly: true },
  { key: "rates", label: "단가표", adminOnly: true },
  { key: "overview", label: "관리 개요", adminOnly: true },
  { key: "data", label: "데이터", adminOnly: true },
  { key: "audit", label: "변경 이력", adminOnly: true },
] as const;

export type SettingsTabKey = (typeof SETTINGS_TABS)[number]["key"];

export const SETTINGS_TAB_BY_KEY = Object.fromEntries(
  SETTINGS_TABS.map((tab) => [tab.key, tab]),
) as Record<SettingsTabKey, (typeof SETTINGS_TABS)[number]>;

/** 하는 일로 묶는다 — 매일 쓰는 사람·근무 기준이 위, 월말 정산과 시스템이 아래. */
export const SETTINGS_GROUPS: { label: string; items: SettingsTabKey[] }[] = [
  { label: "사람", items: ["clients", "accounts", "availability", "attendance"] },
  { label: "근무 기준", items: ["patterns", "coach-roster", "holidays"] },
  { label: "정산", items: ["payroll", "selfpay", "rates"] },
  { label: "시스템", items: ["overview", "data", "audit"] },
];

export function isKnownSettingsTab(value: string | null | undefined): value is SettingsTabKey {
  return typeof value === "string" && SETTINGS_TABS.some((tab) => tab.key === value);
}

export function settingsHref(key: SettingsTabKey): `/settings/${SettingsTabKey}` {
  return `/settings/${key}`;
}

export function canSeeSettingsTab(key: SettingsTabKey, admin: boolean): boolean {
  return admin || !SETTINGS_TAB_BY_KEY[key].adminOnly;
}

/** 역할이 볼 수 있는 묶음만 — 사회복지사는 대상자·근무 불가·반복 패턴 셋이 남는다. */
export function visibleSettingsGroups(admin: boolean): { label: string; items: SettingsTabKey[] }[] {
  return SETTINGS_GROUPS
    .map((group) => ({ ...group, items: group.items.filter((key) => canSeeSettingsTab(key, admin)) }))
    .filter((group) => group.items.length > 0);
}

export function settingsGroupLabel(key: SettingsTabKey): string {
  return SETTINGS_GROUPS.find((group) => group.items.includes(key))?.label ?? "";
}

/**
 * 주소의 탭을 실제로 보여줄 탭으로 바꾼다. 다르면 호출 쪽이 그 주소로 바꿔 쓴다
 * (`/settings`·모르는 이름·권한 밖 탭 → 역할의 첫 화면).
 */
export function resolveSettingsTab(requested: string | undefined, admin: boolean): SettingsTabKey {
  if (isKnownSettingsTab(requested) && canSeeSettingsTab(requested, admin)) return requested;
  return admin ? "overview" : "clients";
}
