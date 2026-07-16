"use client";

import dynamic from "next/dynamic";
import type { Client, Holiday, Pattern, Schedule, Worker } from "@/types";

const PatternApplyPanel = dynamic(() => import("@/features/calendar/components/PatternApplyPanel").then((module) => module.PatternApplyPanel), { ssr: false });
const MonthCopyPanel = dynamic(() => import("@/features/calendar/components/MonthCopyPanel").then((module) => module.MonthCopyPanel), { ssr: false });
const VoucherAutoFillPanel = dynamic(() => import("@/features/calendar/components/VoucherAutoFillPanel").then((module) => module.VoucherAutoFillPanel), { ssr: false });
const ScheduleImportPanel = dynamic(() => import("@/features/calendar/components/ScheduleImportPanel").then((module) => module.ScheduleImportPanel), { ssr: false });

interface CalendarBulkPanelsProps {
  userUid?: string;
  canWrite: boolean;
  canWriteSelectedClient: boolean;
  year: number;
  month: number;
  showImport: boolean;
  showMonthCopy: boolean;
  showVoucherFill: boolean;
  showPattern: boolean;
  importClients: Client[];
  clients: Client[];
  workers: Worker[];
  holidaySet: Set<string>;
  holidays: Holiday[];
  selectedClientIds: string[];
  selectedWorkerIds: string[];
  schedules: Schedule[];
  historicalSchedules: Schedule[];
  patterns: Pattern[];
  onCloseImport: () => void;
  onCloseMonthCopy: () => void;
  onCloseVoucherFill: () => void;
  onClosePattern: () => void;
}

function PanelBackdrop({ onClick, label }: { onClick: () => void; label: string }) {
  return <button type="button" className="no-print fixed inset-0 z-30 cursor-default bg-black/20" aria-label={label} onClick={onClick} />;
}

export function CalendarBulkPanels({
  userUid,
  canWrite,
  canWriteSelectedClient,
  year,
  month,
  showImport,
  showMonthCopy,
  showVoucherFill,
  showPattern,
  importClients,
  clients,
  workers,
  holidaySet,
  holidays,
  selectedClientIds,
  selectedWorkerIds,
  schedules,
  historicalSchedules,
  patterns,
  onCloseImport,
  onCloseMonthCopy,
  onCloseVoucherFill,
  onClosePattern,
}: CalendarBulkPanelsProps) {
  if (!userUid) return null;
  return (
    <>
      {showImport && canWrite && (
        <>
          <PanelBackdrop label="가져오기 패널 닫기" onClick={onCloseImport} />
          <ScheduleImportPanel clients={importClients} workers={workers} holidaySet={holidaySet} userUid={userUid} onClose={onCloseImport} />
        </>
      )}
      {showMonthCopy && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="지난달 복사 패널 닫기" onClick={onCloseMonthCopy} />
          <MonthCopyPanel year={year} month={month} holidaySet={holidaySet} clients={clients} selectedClientIds={selectedClientIds} filterWorkers={selectedWorkerIds} onClose={onCloseMonthCopy} />
        </>
      )}
      {showVoucherFill && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="바우처 제안 패널 닫기" onClick={onCloseVoucherFill} />
          <VoucherAutoFillPanel year={year} month={month} holidaySet={holidaySet} holidays={holidays} clients={clients} selectedClientIds={selectedClientIds} currentSchedules={schedules} historicalSchedules={historicalSchedules} patterns={patterns} onClose={onCloseVoucherFill} />
        </>
      )}
      {showPattern && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="패턴 패널 닫기" onClick={onClosePattern} />
          <PatternApplyPanel patterns={patterns} holidaySet={holidaySet} year={year} month={month} existingSchedules={schedules} clients={clients} userUid={userUid} onClose={onClosePattern} selectedClientIds={selectedClientIds} />
        </>
      )}
    </>
  );
}
