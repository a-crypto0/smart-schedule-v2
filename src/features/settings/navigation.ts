export const SETTINGS_TABS = [
  { key: "overview", label: "개요", icon: "overview", adminOnly: true },
  { key: "clients", label: "대상자", icon: "people", adminOnly: false },
  { key: "accounts", label: "계정", icon: "people", adminOnly: true },
  { key: "patterns", label: "패턴", icon: "calendar", adminOnly: false },
  { key: "coach-roster", label: "주거코치 근무표", icon: "calendar", adminOnly: true },
  { key: "rates", label: "단가표", icon: "finance", adminOnly: true },
  { key: "attendance", label: "근태", icon: "people", adminOnly: true },
  { key: "availability", label: "가용성", icon: "people", adminOnly: false },
  { key: "payroll", label: "급여", icon: "finance", adminOnly: true },
  { key: "selfpay", label: "자부담", icon: "finance", adminOnly: true },
  { key: "holidays", label: "공휴일", icon: "calendar", adminOnly: true },
  { key: "data", label: "데이터", icon: "system", adminOnly: true },
  { key: "audit", label: "감사", icon: "system", adminOnly: true },
] as const;

export type SettingsTabKey = (typeof SETTINGS_TABS)[number]["key"];
export type SettingsIconName = (typeof SETTINGS_TABS)[number]["icon"];

export const SETTINGS_TAB_BY_KEY = Object.fromEntries(
  SETTINGS_TABS.map((tab) => [tab.key, tab]),
) as Record<SettingsTabKey, (typeof SETTINGS_TABS)[number]>;

export const SETTINGS_GROUPS: { label: string; description: string; items: SettingsTabKey[] }[] = [
  { label: "운영", description: "서비스 운영 기준", items: ["clients", "patterns", "coach-roster", "holidays"] },
  { label: "인사", description: "계정과 근태·가용성", items: ["accounts", "attendance", "availability"] },
  { label: "정산", description: "급여와 비용", items: ["payroll", "selfpay", "rates"] },
  { label: "시스템", description: "데이터와 변경 이력", items: ["data", "audit"] },
];

export function isKnownSettingsTab(value: string | null): value is SettingsTabKey {
  return value !== null && SETTINGS_TABS.some((tab) => tab.key === value);
}
