import { SummaryPanel } from "@/features/calendar/components/SummaryPanel";
import type { Client, Holiday, Schedule } from "@/types";

export function CalendarSummaryDock({
  open,
  schedules,
  clients,
  year,
  month,
  historicalSchedules,
  holidays,
  onClose,
}: {
  open: boolean;
  schedules: Schedule[];
  clients: Client[];
  year: number;
  month: number;
  historicalSchedules: Schedule[];
  holidays: Holiday[];
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <>
      <button type="button" className="no-print fixed inset-0 z-30 bg-black/20 xl:hidden" aria-label="현황 패널 닫기" onClick={onClose} />
      <SummaryPanel
        schedules={schedules}
        clients={clients}
        year={year}
        month={month}
        historicalSchedules={historicalSchedules}
        holidays={holidays}
        onClose={onClose}
      />
    </>
  );
}
