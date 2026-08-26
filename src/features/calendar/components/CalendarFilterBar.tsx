"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Button } from "@/components/ui/Button";
import { MultiSelectFilter } from "@/features/calendar/components/MultiSelectFilter";
import type { CalendarColorBy } from "@/features/calendar/components/useCalendarPreferences";
import type { CalendarLayers } from "@/types";

type FilterItem = { id: string; name: string };

interface CalendarFilterBarProps {
  clients: FilterItem[];
  workers: FilterItem[];
  selectedClientIds: string[];
  selectedWorkerIds: string[];
  layers: CalendarLayers;
  clientFilterOpenSignal: number;
  clientSelectAllIds: string[];
  clientSelectAllLabel: string;
  isWorkerOnly: boolean;
  canFilterWorkers: boolean;
  /** 주면 대상자 목록을 서버 검색으로 받는다(전체 명단을 가질 수 없는 역할). */
  onSearchClients?: (query: string) => Promise<FilterItem[]>;
  showLegend: boolean;
  colorBy: CalendarColorBy;
  onClientChange: (ids: string[]) => void;
  onWorkerChange: (ids: string[]) => void;
  setLayers: Dispatch<SetStateAction<CalendarLayers>>;
  onToggleLegend: () => void;
  onToggleColorBy: () => void;
  onOpenHelp: () => void;
}

export function CalendarFilterBar({
  clients,
  workers,
  selectedClientIds,
  selectedWorkerIds,
  layers,
  clientFilterOpenSignal,
  clientSelectAllIds,
  clientSelectAllLabel,
  isWorkerOnly,
  canFilterWorkers,
  onSearchClients,
  showLegend,
  colorBy,
  onClientChange,
  onWorkerChange,
  setLayers,
  onToggleLegend,
  onToggleColorBy,
  onOpenHelp,
}: CalendarFilterBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="no-print border-b border-border bg-card">
      <div className="px-4 pt-2 md:hidden">
        <Button variant="ghost" size="sm" onClick={() => setMobileOpen((open) => !open)} aria-expanded={mobileOpen} className="text-muted-foreground">
          <svg className="mr-1 size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 4h18v2l-7 7v6l-6 3v-9L3 6V4z" />
          </svg>
          필터 {mobileOpen ? "▲" : "▼"}
        </Button>
      </div>
      <div className={`${mobileOpen ? "flex" : "hidden"} flex-wrap items-center gap-2 px-4 pb-2 pt-1 md:flex md:py-2`}>
        {!isWorkerOnly && (
          <MultiSelectFilter
            label="대상자"
            items={clients}
            selectedIds={selectedClientIds}
            onChange={onClientChange}
            placeholder="대상자 검색"
            className="w-40"
            openSignal={clientFilterOpenSignal}
            selectAllIds={clientSelectAllIds}
            selectAllLabel={clientSelectAllLabel}
            onSearch={onSearchClients}
          />
        )}
        {canFilterWorkers && (
          <MultiSelectFilter label="지원인력" items={workers} selectedIds={selectedWorkerIds} onChange={onWorkerChange} placeholder={selectedClientIds.length > 0 ? "담당 지원인력 검색" : "지원인력 검색"} className="w-40" />
        )}
        <div className="flex items-center gap-2 border-border md:border-l md:pl-2">
          <LayerToggle label="근무" colorClass="bg-primary" checked={layers.schedule} onChange={(checked) => setLayers((current) => ({ ...current, schedule: checked }))} />
          <LayerToggle label="할 일" colorClass="bg-amber-500" checked={layers.todo} onChange={(checked) => setLayers((current) => ({ ...current, todo: checked }))} />
          <LayerToggle label="주거코치" colorClass="bg-purple-500" checked={layers.coach} onChange={(checked) => setLayers((current) => ({ ...current, coach: checked }))} />
        </div>
        <Button variant="ghost" size="sm" onClick={onToggleLegend} className={showLegend ? "text-primary" : "text-muted-foreground"}>범례</Button>
        {!isWorkerOnly && (
          <Button variant="ghost" size="sm" onClick={onToggleColorBy} aria-pressed={colorBy === "worker"} title="근무 카드를 지원인력별 색으로 표시" className={colorBy === "worker" ? "text-primary" : "text-muted-foreground"}>인력색</Button>
        )}
        <Button variant="ghost" size="sm" onClick={onOpenHelp} className="text-muted-foreground">
          <svg className="mr-1 size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 9a4 3 0 014-2c2 0 4 1 4 3 0 1.4-1.3 2.6-3 2.9-.5.1-1 .5-1 1.1m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          도움말
        </Button>
      </div>
    </div>
  );
}

function LayerToggle({ label, colorClass, checked, onChange }: { label: string; colorClass: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-3.5 rounded accent-primary" />
      <span className={`size-2 rounded-full ${colorClass}`} />
      {label}
    </label>
  );
}
