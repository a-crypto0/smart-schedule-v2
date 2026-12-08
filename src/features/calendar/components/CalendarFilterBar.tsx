// src/features/calendar/components/CalendarFilterBar.tsx
"use client";

import type { Dispatch, SetStateAction } from "react";
import { Button } from "@/components/ui/Button";
import { MultiSelectFilter } from "@/features/calendar/components/MultiSelectFilter";
import { clientIdsForTeams, fullySelectedTeamNames, type TeamGroup } from "@/features/calendar/components/helpers/teamGroups";
import type { CalendarColorBy } from "@/features/calendar/components/useCalendarPreferences";
import { CLIENT_SEARCH_MIN_QUERY_LENGTH } from "@/domain/access/clientDirectory";
import type { CalendarLayers } from "@/types";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";

type FilterItem = { id: string; name: string };

/** 서비스 필터 항목 — 서비스명이 곧 id다(근무 문서의 `service` 값과 같은 문자열). */
const SERVICE_FILTER_ITEMS: FilterItem[] = SERVICE_NAMES.map((service) => ({ id: service, name: service }));

interface CalendarFilterBarProps {
  clients: FilterItem[];
  /** 팀 묶음. 4번째 필터 축이 아니라 대상자 선택을 대신 채워 주는 선택기다. */
  teams: TeamGroup[];
  workers: FilterItem[];
  selectedClientIds: string[];
  selectedWorkerIds: string[];
  /** 서비스 필터에 고른 값. 비어 있으면 전체 */
  selectedServices: string[];
  layers: CalendarLayers;
  clientFilterOpenSignal: number;
  /** 모바일 접힘 패널의 열림 상태 — "필터 ▼" 토글과 빈 달력 CTA가 공유한다. */
  mobileOpen: boolean;
  onMobileOpenChange: Dispatch<SetStateAction<boolean>>;
  clientSelectAllIds: string[];
  clientSelectAllLabel: string;
  isWorkerOnly: boolean;
  /**
   * 읽을 수 있는 레이어만 토글을 보인다(E63) — 주거코치 전용은 할 일을, 지원인력 전용은 주거코치 근무를 읽지 못해
   * 켜도 아무것도 나오지 않는다. 판정은 데이터를 받는 쪽과 같은 역할 함수(`useCalendarPermissions`의 `filterBarAccess`).
   */
  showTodoLayer: boolean;
  showCoachLayer: boolean;
  canFilterWorkers: boolean;
  /** 기존 인력 디렉터리에서 1명을 찾아 타 팀 월 근무를 읽기 전용으로 열람. */
  onOpenWorkerSchedule?: () => void;
  /** 주면 대상자 목록을 서버 검색으로 받는다(전체 명단을 가질 수 없는 역할). */
  onSearchClients?: (query: string) => Promise<FilterItem[]>;
  showLegend: boolean;
  colorBy: CalendarColorBy;
  onClientChange: (ids: string[]) => void;
  onWorkerChange: (ids: string[]) => void;
  onServiceChange: (services: string[]) => void;
  setLayers: Dispatch<SetStateAction<CalendarLayers>>;
  onToggleLegend: () => void;
  onToggleColorBy: () => void;
  onOpenHelp: () => void;
}

export function CalendarFilterBar({
  clients,
  teams,
  workers,
  selectedClientIds,
  selectedWorkerIds,
  selectedServices,
  layers,
  clientFilterOpenSignal,
  mobileOpen,
  onMobileOpenChange,
  clientSelectAllIds,
  clientSelectAllLabel,
  isWorkerOnly,
  showTodoLayer,
  showCoachLayer,
  canFilterWorkers,
  onOpenWorkerSchedule,
  onSearchClients,
  showLegend,
  colorBy,
  onClientChange,
  onWorkerChange,
  onServiceChange,
  setLayers,
  onToggleLegend,
  onToggleColorBy,
  onOpenHelp,
}: CalendarFilterBarProps) {
  const fullTeams = fullySelectedTeamNames(teams, selectedClientIds);
  const toggleTeam = (name: string) => {
    const next = fullTeams.includes(name) ? fullTeams.filter((team) => team !== name) : [...fullTeams, name];
    onClientChange(clientIdsForTeams(teams, next));
  };

  return (
    <div className="no-print border-b border-border bg-card">
      <div className="px-4 pt-2 md:hidden">
        <Button variant="ghost" size="sm" onClick={() => onMobileOpenChange((open) => !open)} aria-expanded={mobileOpen} className="text-muted-foreground">
          <svg className="mr-1 size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4h18v2l-7 7v6l-6 3v-9L3 6V4z" />
          </svg>
          필터 {mobileOpen ? "▲" : "▼"}
        </Button>
      </div>
      {/* 왼쪽 = 무엇을 볼지(대상자·지원인력·서비스), 오른쪽 = 어떻게 볼지(레이어·색·범례).
          예전에는 둘이 한 줄에 섞여 있었고 팀이 대상자와 별개의 필터처럼 보였다. */}
      <div className={`${mobileOpen ? "flex" : "hidden"} flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pb-2 pt-1 md:flex md:py-2`}>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="보는 대상">
          <span className="hidden text-xs font-semibold text-muted-foreground md:inline">보는 대상</span>
          {!isWorkerOnly && (
            <MultiSelectFilter
              label="대상자"
              items={clients}
              selectedIds={selectedClientIds}
              onChange={onClientChange}
              placeholder="이름·초성 (예: ㄱㄱㅅ)"
              searchLabel="대상자 검색"
              className="w-40"
              openSignal={clientFilterOpenSignal}
              selectAllIds={clientSelectAllIds}
              selectAllLabel={clientSelectAllLabel}
              onSearch={onSearchClients}
              searchMinLength={CLIENT_SEARCH_MIN_QUERY_LENGTH}
              // 팀은 대상자 선택을 채우는 지름길이다 — 규칙: helpers/teamGroups.ts `fullySelectedTeamNames`.
              quickGroups={teams.map((team) => ({ id: team.name, label: `${team.name} (${team.clientIds.length})`, active: fullTeams.includes(team.name) }))}
              onQuickGroup={toggleTeam}
              quickGroupsLabel="팀으로 한 번에"
            />
          )}
          {canFilterWorkers && (
            <MultiSelectFilter label="지원인력" items={workers} selectedIds={selectedWorkerIds} onChange={onWorkerChange} placeholder="이름·초성 (예: ㄱㄱㅅ)" searchLabel={selectedClientIds.length > 0 ? "담당 지원인력 검색" : "지원인력 검색"} className="w-40" />
          )}
          {/* 서비스 — 대상자·인력과 달리 목록이 9종으로 고정이라 좁히지 않고 전부 낸다.
              같은 대상자의 활동지원만/자부담만 떼어 보는 데 쓴다. 할 일·주거코치 근무에는 서비스
              축이 없으므로 여기서 걸러지지 않는다 — 그 둘은 오른쪽 표시 토글이 맡는다. */}
          <MultiSelectFilter label="서비스" items={SERVICE_FILTER_ITEMS} selectedIds={selectedServices} onChange={onServiceChange} placeholder="서비스 검색" searchLabel="서비스 검색" className="w-40" selectAllLabel="서비스 전체 선택" />
          {canFilterWorkers && onOpenWorkerSchedule && (
            <Button type="button" variant="ghost" size="sm" onClick={onOpenWorkerSchedule} title="다른 팀 지원인력 1명의 한 달 근무를 읽기 전용으로 봅니다">
              <svg className="mr-1 size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 4h6v6m0-6L10 14M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5" />
              </svg>
              다른 팀 근무표
            </Button>
          )}
        </div>

        {/* 글씨를 키우면 390px에 안 들어간다 — 잘리지 않게 줄바꿈을 허용한다. */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="표시">
          <span className="hidden text-xs font-semibold text-muted-foreground md:inline">표시</span>
          <LayerToggle label="근무" colorClass="bg-primary" checked={layers.schedule} onChange={(checked) => setLayers((current) => ({ ...current, schedule: checked }))} />
          {showTodoLayer && (
            <LayerToggle label="할 일" colorClass="bg-amber-500" checked={layers.todo} onChange={(checked) => setLayers((current) => ({ ...current, todo: checked }))} />
          )}
          {showCoachLayer && (
            <LayerToggle label="주거코치" colorClass="bg-purple-500" checked={layers.coach} onChange={(checked) => setLayers((current) => ({ ...current, coach: checked }))} />
          )}
          {!isWorkerOnly && (
            <div className="flex items-center gap-1.5 border-border md:border-l md:pl-2" role="group" aria-label="카드 색 기준">
              <span className="text-xs font-semibold text-muted-foreground">색</span>
              <div className="flex items-center rounded-xl bg-secondary p-0.5">
                <ColorByButton active={colorBy === "service"} onClick={() => { if (colorBy !== "service") onToggleColorBy(); }}>서비스별</ColorByButton>
                <ColorByButton active={colorBy === "worker"} onClick={() => { if (colorBy !== "worker") onToggleColorBy(); }}>인력별</ColorByButton>
              </div>
            </div>
          )}
          <Button variant="ghost" size="sm" onClick={onToggleLegend} aria-pressed={showLegend} className={showLegend ? "text-primary" : "text-muted-foreground"}>범례</Button>
          <Button variant="ghost" size="sm" onClick={onOpenHelp} className="text-muted-foreground">
            <svg className="mr-1 size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 9a4 3 0 014-2c2 0 4 1 4 3 0 1.4-1.3 2.6-3 2.9-.5.1-1 .5-1 1.1m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            도움말
          </Button>
        </div>
      </div>
    </div>
  );
}

function ColorByButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-7 rounded-lg px-2.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
    >
      {children}
    </button>
  );
}

function LayerToggle({ label, colorClass, checked, onChange }: { label: string; colorClass: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${checked ? "border-primary/40 bg-accent text-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
    >
      <span className={`size-2 rounded-full ${colorClass} ${checked ? "" : "opacity-40"}`} />
      {label}
    </button>
  );
}
