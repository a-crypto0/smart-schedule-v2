// src/features/calendar/components/CalendarBulkPanels.tsx
// 일괄 작업 패널 묶음 — 가져오기·지난달 복사·바우처 제안·패턴 적용·달력 다중 선택 일괄 작성/수정.
"use client";

import dynamic from "next/dynamic";
import type { BulkMode } from "@/features/calendar/components/BulkSchedulePanel";
import type { BulkDrawerKey, BulkDrawerState } from "@/features/calendar/components/useCalendarPanels";
import type { AppUser, Client, Holiday, Pattern, Schedule, Worker } from "@/types";

const PatternApplyPanel = dynamic(() => import("@/features/calendar/components/PatternApplyPanel").then((module) => module.PatternApplyPanel), { ssr: false });
const MonthCopyPanel = dynamic(() => import("@/features/calendar/components/MonthCopyPanel").then((module) => module.MonthCopyPanel), { ssr: false });
const VoucherAutoFillPanel = dynamic(() => import("@/features/calendar/components/VoucherAutoFillPanel").then((module) => module.VoucherAutoFillPanel), { ssr: false });
const AutoRosterPanel = dynamic(() => import("@/features/calendar/components/AutoRosterPanel").then((module) => module.AutoRosterPanel), { ssr: false });
const ScheduleImportPanel = dynamic(() => import("@/features/calendar/components/ScheduleImportPanel").then((module) => module.ScheduleImportPanel), { ssr: false });
const BulkSchedulePanel = dynamic(() => import("@/features/calendar/components/BulkSchedulePanel").then((module) => module.BulkSchedulePanel), { ssr: false });

interface CalendarBulkPanelsProps {
  userUid?: string;
  // 검증 조회(겹침·연간 한도)를 firestore.rules 읽기 범위 안에서 하기 위한 사용자·대상자 스코프.
  user: AppUser | null;
  validationScope: string[] | null;
  canWrite: boolean;
  canWriteSelectedClient: boolean;
  year: number;
  month: number;
  /** 어느 드로어가 열려 있는가. 다섯 개가 열림 여부와 닫기 방식이 같아 한 묶음으로 받는다. */
  drawers: BulkDrawerState;
  onCloseDrawer: (key: BulkDrawerKey) => void;
  /** 달력에서 날짜를 여러 개 고른 뒤 열리는 일괄 작성/수정 — null이면 닫힘 */
  bulkMode: BulkMode | null;
  /** 고른 날짜(오름차순) */
  selectedDates: string[];
  /** 고른 날짜 안의, 화면 필터를 통과한 근무 — 일괄 수정 대상 */
  bulkEditTargets: Schedule[];
  /** 대상자를 1명만 고른 상태면 일괄 작성 폼에 미리 채운다 */
  presetClientId?: string;
  importClients: Client[];
  clients: Client[];
  workers: Worker[];
  holidaySet: Set<string>;
  holidays: Holiday[];
  selectedClientIds: string[];
  selectedWorkerIds: string[];
  /** 바우처(서비스) 필터 — 지난달 복사가 화면에 보이는 근무만 복사하도록 함께 넘긴다. */
  selectedServices: string[];
  schedules: Schedule[];
  historicalSchedules: Schedule[];
  /** 이월 이력 조회 실패 — 배정(월 한도 + 이월)을 신뢰할 수 없다. */
  historicalLoadFailed: boolean;
  historicalLoading: boolean;
  onOpenAutoRoster: () => void;
  patterns: Pattern[];
  onCloseBulk: () => void;
}

function PanelBackdrop({ onClick, label }: { onClick: () => void; label: string }) {
  return <button type="button" className="no-print fixed inset-0 z-30 cursor-default bg-black/20" aria-label={label} onClick={onClick} />;
}

export function CalendarBulkPanels({
  userUid,
  user,
  validationScope,
  canWrite,
  canWriteSelectedClient,
  year,
  month,
  drawers,
  onCloseDrawer,
  bulkMode,
  selectedDates,
  bulkEditTargets,
  presetClientId,
  importClients,
  clients,
  workers,
  holidaySet,
  holidays,
  selectedClientIds,
  selectedWorkerIds,
  selectedServices,
  schedules,
  historicalSchedules,
  historicalLoadFailed,
  historicalLoading,
  onOpenAutoRoster,
  patterns,
  onCloseBulk,
}: CalendarBulkPanelsProps) {
  if (!userUid) return null;
  return (
    <>
      {drawers.import && canWrite && (
        <>
          <PanelBackdrop label="가져오기 패널 닫기" onClick={() => onCloseDrawer("import")} />
          <ScheduleImportPanel clients={importClients} workers={workers} holidaySet={holidaySet} userUid={userUid} user={user} validationScope={validationScope} onClose={() => onCloseDrawer("import")} />
        </>
      )}
      {drawers.monthCopy && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="지난달 복사 패널 닫기" onClick={() => onCloseDrawer("monthCopy")} />
          <MonthCopyPanel year={year} month={month} holidaySet={holidaySet} clients={clients} selectedClientIds={selectedClientIds} filterWorkers={selectedWorkerIds} filterServices={selectedServices} user={user} validationScope={validationScope} onClose={() => onCloseDrawer("monthCopy")} />
        </>
      )}
      {drawers.voucherFill && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="바우처 조정 제안 패널 닫기" onClick={() => onCloseDrawer("voucherFill")} />
          <VoucherAutoFillPanel year={year} month={month} holidaySet={holidaySet} holidays={holidays} clients={clients} selectedClientIds={selectedClientIds} currentSchedules={schedules} historicalSchedules={historicalSchedules} historicalLoading={historicalLoading} historicalLoadFailed={historicalLoadFailed} patterns={patterns} onOpenAutoRoster={onOpenAutoRoster} onClose={() => onCloseDrawer("voucherFill")} />
        </>
      )}
      {drawers.autoRoster && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="자동 생성 패널 닫기" onClick={() => onCloseDrawer("autoRoster")} />
          <AutoRosterPanel year={year} month={month} holidaySet={holidaySet} holidays={holidays} clients={clients} workers={workers} selectedClientIds={selectedClientIds} currentSchedules={schedules} historicalSchedules={historicalSchedules} historicalLoading={historicalLoading} historicalLoadFailed={historicalLoadFailed} patterns={patterns} onClose={() => onCloseDrawer("autoRoster")} />
        </>
      )}
      {drawers.pattern && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="패턴 패널 닫기" onClick={() => onCloseDrawer("pattern")} />
          <PatternApplyPanel patterns={patterns} holidaySet={holidaySet} year={year} month={month} existingSchedules={schedules} clients={clients} userUid={userUid} user={user} validationScope={validationScope} historicalSchedules={historicalSchedules} historicalLoadFailed={historicalLoadFailed} historicalLoading={historicalLoading} holidays={holidays} onClose={() => onCloseDrawer("pattern")} selectedClientIds={selectedClientIds} />
        </>
      )}
      {bulkMode && canWriteSelectedClient && (
        <>
          <PanelBackdrop label="일괄 작업 패널 닫기" onClick={onCloseBulk} />
          <BulkSchedulePanel
            mode={bulkMode}
            selectedDates={selectedDates}
            editTargets={bulkEditTargets}
            clients={clients}
            workers={workers}
            holidaySet={holidaySet}
            user={user}
            validationScope={validationScope}
            presetClientId={presetClientId}
            onClose={onCloseBulk}
          />
        </>
      )}
    </>
  );
}
