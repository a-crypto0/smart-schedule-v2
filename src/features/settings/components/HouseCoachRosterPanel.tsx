// src/features/settings/components/HouseCoachRosterPanel.tsx
"use client";
// 주거코치 월간 근무표 — 엑셀 근무표와 같은 "행=코치, 열=날짜" 그리드.
// 셀 클릭 → 근무 코드/주휴/연차를 즉시 지정하고, 교육·회의·상세 편집은 모달로 연다.
// 근무 코드 프리셋과 코치별 급여 파라미터(1일 소정근로·주휴 대상)도 여기서 관리한다(admin).
// 데이터·저장은 useHouseCoachRoster, 표는 RosterGrid, 칸 메뉴는 RosterCellMenu — 이 파일은 엮기만 한다(B1 3-E).
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { PanelBackdrop } from "@/components/ui/PanelBackdrop";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { MonthNav } from "@/features/settings/components/MonthNav";
import { HouseCoachModal } from "@/features/coach/HouseCoachModal";
import { HouseCoachRosterImportPanel } from "@/features/settings/components/HouseCoachRosterImportPanel";
import { CoachAutoRosterPanel } from "@/features/settings/components/CoachAutoRosterPanel";
import { ConfigEditor } from "./coach/ConfigEditor";
import { RosterCellMenu } from "./coach/RosterCellMenu";
import { RosterGrid } from "./coach/RosterGrid";
import { useHouseCoachRoster } from "./coach/useHouseCoachRoster";
import { generateHouseCoachRosterTemplate } from "@/domain/shared/csv/houseCoachRoster";
import type { CoachModalState } from "@/types";
import { pad2 } from "@/domain/shared/dateHelpers";
import { downloadTextFile } from "@/utils/downloadTextFile";

export function HouseCoachRosterPanel() {
  const roster = useHouseCoachRoster();
  const { user, isAdmin, year, month, coaches, config, presets, shifts, holidaySet, cellMenu } = roster;
  const [modal, setModal] = useState<CoachModalState>({ isOpen: false, mode: "create", date: null, data: null });
  const [showImport, setShowImport] = useState(false);
  const [showAutoRoster, setShowAutoRoster] = useState(false);

  function downloadTemplate() {
    downloadTextFile(generateHouseCoachRosterTemplate(coaches, year, month), `house_coach_roster_${year}-${pad2(month)}.csv`);
  }

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="주거코치 근무표"
        description="셀을 눌러 근무 코드·주휴·연차를 지정합니다. 공휴일 시작 근무는 자동으로 휴일근로(공)로 계산됩니다"
        actions={
          <>
            {/* 양식·가져오기·연차 자동배치는 쓰기 동작이므로 관리자에게만 노출한다. */}
            {isAdmin && (
              <>
                <Button type="button" variant="outline" size="sm" onClick={downloadTemplate} title="이 달의 코치·날짜가 채워진 엑셀 그리드 양식을 내려받습니다">
                  양식
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowImport(true)} title="엑셀 그리드 CSV를 올려 한 번에 등록합니다">
                  가져오기
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowAutoRoster(true)} title="연차 낸 코치의 근무를 같은 조 안에서 주 52시간 이내로 자동 배정합니다">
                  연차 자동배치
                </Button>
              </>
            )}
            <MonthNav year={year} month={month} onMove={roster.moveMonth} />
          </>
        }
      />

      {presets.length === 0 && (
        <div className="rounded-lg border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-800">
          아직 근무 코드가 없습니다. 아래 &quot;근무 코드 관리&quot;에서 코드(예: N10 = 20:00~익9:00, 휴게 3시간)를 먼저 등록하면
          셀 클릭 한 번으로 근무를 배정할 수 있습니다.
        </div>
      )}

      <RosterGrid
        coaches={coaches}
        days={roster.days}
        shifts={shifts}
        shiftsByCell={roster.shiftsByCell}
        holidaySet={holidaySet}
        isAdmin={isAdmin}
        onCellClick={(e, coach, date) => roster.openCellMenu(coach, date, e.clientX, e.clientY)}
      />

      {isAdmin && (
        <ConfigEditor coaches={coaches} config={config} />
      )}

      {cellMenu && (
        <RosterCellMenu
          menu={cellMenu}
          shifts={roster.menuShifts}
          presets={presets}
          saving={roster.saving}
          onClose={roster.closeCellMenu}
          onEdit={(shift) => {
            setModal({ isOpen: true, mode: "edit", date: shift.date, data: shift });
            roster.closeCellMenu();
          }}
          onRemove={roster.removeShift}
          onAssign={(preset) => roster.quickAssign(cellMenu.coach, cellMenu.date, preset)}
          onMarker={(dayType) => roster.quickMarker(cellMenu.coach, cellMenu.date, dayType)}
          onCreate={() => {
            setModal({ isOpen: true, mode: "create", date: cellMenu.date, data: null });
            roster.closeCellMenu();
          }}
        />
      )}

      <HouseCoachModal
        state={modal}
        coaches={coaches}
        config={config}
        onClose={() => setModal((s) => ({ ...s, isOpen: false }))}
      />

      {showImport && user && (
        <>
          <PanelBackdrop label="근무표 가져오기 닫기" onClick={() => setShowImport(false)} />
          <HouseCoachRosterImportPanel
            coaches={coaches}
            presets={presets}
            existingShifts={shifts}
            year={year}
            month={month}
            userUid={user.uid}
            onClose={() => setShowImport(false)}
          />
        </>
      )}

      {showAutoRoster && user && (
        <>
          <PanelBackdrop label="자동 배치 닫기" onClick={() => setShowAutoRoster(false)} />
          <CoachAutoRosterPanel
            coaches={coaches}
            config={config}
            shifts={shifts}
            holidaySet={holidaySet}
            year={year}
            month={month}
            userUid={user.uid}
            onClose={() => setShowAutoRoster(false)}
          />
        </>
      )}
    </div>
  );
}
