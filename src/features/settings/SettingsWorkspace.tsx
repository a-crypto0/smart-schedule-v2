// src/features/settings/SettingsWorkspace.tsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  resolveSettingsTab,
  SETTINGS_TAB_BY_KEY,
  settingsGroupLabel,
  settingsHref,
  visibleSettingsGroups,
  type SettingsTabKey,
} from "@/features/settings/navigation";
import { SettingsPanel } from "@/features/settings/SettingsPanel";
import { useAuth } from "@/lib/auth-context";

/**
 * 관리 화면 한 장. 어느 화면인지는 주소(`/settings/{화면}`)가 정한다 — 화면 목록은 왼쪽
 * 메뉴(데스크톱)와 아래 선택 상자(모바일)에 있고, 여기에는 두 번째 메뉴를 두지 않는다.
 */
export function SettingsWorkspace({ requestedTab }: { requestedTab?: string }) {
  const { user, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const admin = isAdmin();
  const canAccess = admin || isStaff();
  const tab = resolveSettingsTab(requestedTab, admin);

  useEffect(() => {
    if (!user) return;
    if (!canAccess) {
      router.replace("/calendar");
      return;
    }
    // `/settings`·모르는 화면·권한 밖 화면은 역할의 첫 화면 주소로 바꿔 쓴다.
    if (tab !== requestedTab) router.replace(settingsHref(tab));
  }, [canAccess, requestedTab, router, tab, user]);

  if (!user || !canAccess || tab !== requestedTab) return null;

  const openTab = (next: SettingsTabKey) => router.push(settingsHref(next));

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_right,hsl(var(--accent)/0.45),transparent_30rem)]">
      <div className="mx-auto w-full max-w-[96rem] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <header className="mb-5">
          <p className="text-sm font-semibold text-muted-foreground">{settingsGroupLabel(tab)}</p>
          <h1 id="settings-panel-title" className="mt-1 text-2xl font-bold tracking-[-0.03em] text-foreground sm:text-3xl">
            {SETTINGS_TAB_BY_KEY[tab].label}
          </h1>
        </header>

        {/* 모바일에는 왼쪽 메뉴가 없다 — 관리 화면끼리는 이 선택 상자로 옮겨 다닌다. */}
        <div className="mb-4 md:hidden">
          <label htmlFor="settings-tab-select" className="sr-only">관리 화면</label>
          <select
            id="settings-tab-select"
            value={tab}
            onChange={(event) => openTab(event.target.value as SettingsTabKey)}
            className="settings-select w-full"
          >
            {visibleSettingsGroups(admin).map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.items.map((key) => <option key={key} value={key}>{SETTINGS_TAB_BY_KEY[key].label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>

        <section className="min-w-0 rounded-3xl border border-border/80 bg-card shadow-sm" aria-labelledby="settings-panel-title">
          <div className="settings-card border-0 bg-transparent shadow-none">
            <SettingsPanel tab={tab} onNavigate={openTab} />
          </div>
        </section>
      </div>
    </div>
  );
}
