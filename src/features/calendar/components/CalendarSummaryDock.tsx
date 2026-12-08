// src/features/calendar/components/CalendarSummaryDock.tsx
import { PanelBackdrop } from "@/components/ui/PanelBackdrop";
import { SummaryPanel } from "@/features/calendar/components/SummaryPanel";
import type { Client, Holiday, Schedule, Worker } from "@/types";

export function CalendarSummaryDock({
  open,
  schedules,
  clients,
  year,
  month,
  historicalSchedules,
  historicalLoadFailed,
  historicalUnavailable,
  historicalLoading,
  holidays,
  workers,
  onClose,
}: {
  open: boolean;
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  historicalLoadFailed: boolean;
  historicalUnavailable: boolean;
  /** 이월 이력을 아직 받는 중 — 현황은 그동안 이월을 빼고 계산한다(A3-004). */
  historicalLoading: boolean;
  holidays: Holiday[];
  workers: Worker[];
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <>
      <PanelBackdrop label="현황 패널 닫기" onClick={onClose} className="xl:hidden" />
      <SummaryPanel
        schedules={schedules}
        clients={clients}
        year={year}
        month={month}
        historicalSchedules={historicalSchedules}
        historicalLoadFailed={historicalLoadFailed}
        historicalUnavailable={historicalUnavailable}
        historicalLoading={historicalLoading}
        holidays={holidays}
        workers={workers}
        onClose={onClose}
      />
    </>
  );
}
