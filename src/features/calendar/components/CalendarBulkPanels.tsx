// src/features/calendar/components/CalendarBulkPanels.tsx
// 일괄 작업 패널 묶음 — 가져오기·지난달 복사·바우처 제안·패턴 적용·달력 다중 선택 일괄 작성/수정.
"use client";

import { useMemo } from "react";
import dynamic from "next/dynamic";
import { buildPersonNameMap, withCurrentWorkerNames } from "@/domain/shared/personName";
import { PanelBackdrop } from "@/components/ui/PanelBackdrop";
import type { BulkMode } from "@/features/calendar/components/BulkSchedulePanel";
import type { CalendarData } from "@/features/calendar/components/useCalendarData";
import type { BulkDrawerKey, BulkDrawerState } from "@/features/calendar/components/useCalendarPanels";
import type { AppUser, Client, Schedule } from "@/types";

const PatternApplyPanel = dynamic(() => import("@/features/calendar/components/PatternApplyPanel").then((module) => module.PatternApplyPanel), { ssr: false });
const MonthCopyPanel = dynamic(() => import("@/features/calendar/components/MonthCopyPanel").then((module) => module.MonthCopyPanel), { ssr: false });
const VoucherAutoFillPanel = dynamic(() => import("@/features/calendar/components/VoucherAutoFillPanel").then((module) => module.VoucherAutoFillPanel), { ssr: false });
const AutoRosterPanel = dynamic(() => import("@/features/calendar/components/AutoRosterPanel").then((module) => module.AutoRosterPanel), { ssr: false });
const ScheduleImportPanel = dynamic(() => import("@/features/calendar/components/ScheduleImportPanel").then((module) => module.ScheduleImportPanel), { ssr: false });
const BulkSchedulePanel = dynamic(() => import("@/features/calendar/components/BulkSchedulePanel").then((module) => module.BulkSchedulePanel), { ssr: false });

/** 달력이 받아 둔 데이터 — 대상자·인력·공휴일·이달 실제 근무·활성 패턴·이월 이력(실패·받는 중 포함). */
type BulkPanelData = Pick<CalendarData,
  | "clients" | "workers" | "holidaySet" | "holidays" | "schedules" | "activePatterns"
  | "historicalSchedules" | "historicalLoadFailed" | "historicalLoading">;

interface CalendarBulkPanelsProps {
  /** 로그인한 사용자 — 없으면 패널을 열지 않는다. 검증 조회(겹침·연간 한도)를 firestore.rules 읽기 범위
   *  안에서 하기 위한 대상자 스코프(validationScope)와 함께 넘긴다. */
  user: AppUser | null;
  validationScope: string[] | null;
  canWrite: boolean;
  canWriteSelectedClient: boolean;
  year: number;
  month: number;
  data: BulkPanelData;
  /** 파일에서 가져오기(CSV)로 근무를 넣을 수 있는 대상자 */
  importClients: Client[];
  /** 화면 필터 3축 — 지난달 복사가 화면에 보이는 근무만 복사하도록 함께 넘긴다. */
  filters: { clientIds: string[]; workerIds: string[]; services: string[] };
  /** 어느 드로어가 열려 있는가. 다섯 개가 열림 여부와 닫기 방식이 같아 한 묶음으로 받는다. */
  drawers: BulkDrawerState;
  onCloseDrawer: (key: BulkDrawerKey) => void;
  onOpenAutoRoster: () => void;
  /** 달력에서 날짜·근무를 고른 뒤 여는 일괄 작성/수정 — mode가 null이면 닫힘.
   *  editTargets는 고른 날짜(또는 고른 근무) 안의, 화면 필터를 통과한 근무다. 대상자를 1명만 고른 상태면
   *  presetClientId로 일괄 작성 폼에 미리 채운다. */
  bulk: { mode: BulkMode | null; selectedDates: string[]; editTargets: Schedule[]; presetClientId?: string; onClose: () => void };
}

export function CalendarBulkPanels({
  user, validationScope, canWrite, canWriteSelectedClient, year, month, data, importClients, filters,
  drawers, onCloseDrawer, onOpenAutoRoster, bulk,
}: CalendarBulkPanelsProps) {
  const {
    clients, workers, holidaySet, holidays, schedules, activePatterns,
    historicalSchedules, historicalLoadFailed, historicalLoading,
  } = data;
  // 패턴의 인력 이름도 사본이다 — 패턴 적용·바우처 제안·자동 생성의 목록과 미리 보기는 현재 이름으로(설계 D3-04).
  // 만들어지는 근무의 이름은 서버가 저장할 때 인력 문서에서 다시 쓴다.
  const patterns = useMemo(
    () => withCurrentWorkerNames(activePatterns, buildPersonNameMap(workers)),
    [activePatterns, workers],
  );
  const { clientIds: selectedClientIds, workerIds: selectedWorkerIds, services: selectedServices } = filters;
  const { mode: bulkMode, selectedDates, editTargets: bulkEditTargets, presetClientId, onClose: onCloseBulk } = bulk;
  if (!user?.uid) return null;
  return (
    <>
      {drawers.import && canWrite && (
        <>
          <PanelBackdrop label="가져오기 패널 닫기" onClick={() => onCloseDrawer("import")} />
          <ScheduleImportPanel clients={importClients} workers={workers} holidaySet={holidaySet} user={user} validationScope={validationScope} onClose={() => onCloseDrawer("import")} />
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
          <PatternApplyPanel patterns={patterns} holidaySet={holidaySet} year={year} month={month} existingSchedules={schedules} clients={clients} user={user} validationScope={validationScope} historicalSchedules={historicalSchedules} historicalLoadFailed={historicalLoadFailed} historicalLoading={historicalLoading} holidays={holidays} onClose={() => onCloseDrawer("pattern")} selectedClientIds={selectedClientIds} />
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
