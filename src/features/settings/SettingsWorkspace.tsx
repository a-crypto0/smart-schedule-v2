"use client";

import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FontSizeControl } from "@/components/ui/FontSizeControl";
import {
  isKnownSettingsTab,
  SETTINGS_GROUPS,
  SETTINGS_TAB_BY_KEY,
  type SettingsTabKey,
} from "@/features/settings/navigation";
import { SettingsIcon } from "@/features/settings/SettingsIcon";
import { SettingsPanel } from "@/features/settings/SettingsPanel";
import { useAuth } from "@/lib/auth-context";

export function SettingsWorkspace() {
  const { user, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<SettingsTabKey>("clients");
  const [tabReady, setTabReady] = useState(false);
  const admin = isAdmin();
  const canAccess = admin || isStaff();
  const isVisible = (key: SettingsTabKey) => !SETTINGS_TAB_BY_KEY[key].adminOnly || admin;

  useEffect(() => {
    if (user && !canAccess) router.replace("/calendar");
  }, [canAccess, router, user]);

  useEffect(() => {
    if (!user || !canAccess || tabReady) return;
    let initial: SettingsTabKey = admin ? "overview" : "clients";
    try {
      const saved = localStorage.getItem("settingsTab");
      if (isKnownSettingsTab(saved) && (!SETTINGS_TAB_BY_KEY[saved].adminOnly || admin)) initial = saved;
    } catch {
      // 저장소를 사용할 수 없는 브라우저에서는 역할별 기본 탭을 사용한다.
    }
    setTab(initial);
    setTabReady(true);
  }, [admin, canAccess, tabReady, user]);

  function selectTab(nextTab: SettingsTabKey) {
    setTab(nextTab);
    try {
      localStorage.setItem("settingsTab", nextTab);
    } catch {
      // 저장 실패는 현재 세션의 탭 전환을 막지 않는다.
    }
  }

  if (!user || !canAccess) return null;

  const visibleGroups = SETTINGS_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(isVisible),
  })).filter((group) => group.items.length > 0);

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_right,hsl(var(--accent)/0.45),transparent_30rem)]">
      <div className="mx-auto w-full max-w-[96rem] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <header className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">운영 콘솔</p>
            <h1 className="text-3xl font-bold tracking-[-0.03em] text-foreground">설정 및 데이터 관리</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              대상자 운영부터 근태, 정산, 시스템 변경 이력까지 한 공간에서 관리합니다.
            </p>
          </div>
          <div className="rounded-2xl border border-border/80 bg-card/90 p-4 shadow-sm">
            <p className="mb-2 text-xs font-semibold text-muted-foreground">화면 글자 크기</p>
            <FontSizeControl />
          </div>
        </header>

        <div className="mb-4 md:hidden">
          <label htmlFor="settings-tab-select" className="sr-only">설정 메뉴</label>
          <select
            id="settings-tab-select"
            value={tab}
            onChange={(event) => selectTab(event.target.value as SettingsTabKey)}
            className="settings-select w-full"
          >
            {isVisible("overview") && <option value="overview">개요</option>}
            {visibleGroups.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.items.map((key) => <option key={key} value={key}>{SETTINGS_TAB_BY_KEY[key].label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>

        <div className="grid gap-5 md:grid-cols-[15rem_minmax(0,1fr)] lg:gap-7">
          <aside className="hidden self-start rounded-3xl border border-border/80 bg-card/90 p-3 shadow-sm md:sticky md:top-6 md:block">
            <nav className="space-y-5" aria-label="설정 메뉴">
              {isVisible("overview") && (
                <SettingsNavButton active={tab === "overview"} tab="overview" onSelect={selectTab} />
              )}
              {visibleGroups.map((group) => (
                <section key={group.label}>
                  <div className="mb-1 px-3">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{group.label}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground/75">{group.description}</p>
                  </div>
                  <div className="mt-2 space-y-1">
                    {group.items.map((key) => (
                      <SettingsNavButton key={key} active={tab === key} tab={key} onSelect={selectTab} />
                    ))}
                  </div>
                </section>
              ))}
            </nav>
          </aside>

          <section className="min-w-0 rounded-3xl border border-border/80 bg-card shadow-sm" aria-labelledby="settings-panel-title">
            <div className="border-b border-border/70 px-5 py-4 sm:px-7">
              <p className="text-xs font-semibold text-muted-foreground">현재 메뉴</p>
              <h2 id="settings-panel-title" className="mt-1 text-xl font-bold text-foreground">{SETTINGS_TAB_BY_KEY[tab].label}</h2>
            </div>
            <div className="settings-card border-0 bg-transparent shadow-none">
              <SettingsPanel tab={tab} onNavigate={selectTab} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function SettingsNavButton({
  active,
  tab,
  onSelect,
}: {
  active: boolean;
  tab: SettingsTabKey;
  onSelect: (tab: SettingsTabKey) => void;
}) {
  const item = SETTINGS_TAB_BY_KEY[tab];
  return (
    <button
      type="button"
      onClick={() => onSelect(tab)}
      aria-pressed={active}
      className={clsx(
        "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <SettingsIcon name={item.icon} className="size-[1.125rem] shrink-0" />
      {item.label}
    </button>
  );
}
