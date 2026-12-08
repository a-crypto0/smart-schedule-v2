// src/features/settings/components/coach/RosterCellMenu.tsx
// 주거코치 근무표의 칸 메뉴 — 그 칸의 기록(편집·삭제), 근무 코드 한 번 누르기, 주휴·연차, 직접 입력·교육.
// HouseCoachRosterPanel에서 분리(동작 불변, B1 3-E). 바깥 mousedown·touchstart로 닫힌다(useDismissable, Esc는 듣지 않는다).
"use client";
import { useRef } from "react";
import { format, parseISO } from "date-fns";
import { useDismissable } from "@/components/ui/useDismissable";
import { HOUSE_COACH_DAY_TYPE_TABLE, houseCoachDayTypeLabel } from "@/constants";
import type { HouseCoachShift, HouseCoachShiftPreset } from "@/types";
import type { CellMenuState } from "./useHouseCoachRoster";

export function RosterCellMenu({
  menu,
  shifts,
  presets,
  saving,
  onClose,
  onEdit,
  onRemove,
  onAssign,
  onMarker,
  onCreate,
}: {
  menu: CellMenuState;
  /** 그 칸의 기록(구독 순서). */
  shifts: HouseCoachShift[];
  presets: HouseCoachShiftPreset[];
  saving: boolean;
  onClose: () => void;
  onEdit: (shift: HouseCoachShift) => void;
  onRemove: (shift: HouseCoachShift) => void;
  onAssign: (preset: HouseCoachShiftPreset) => void;
  onMarker: (dayType: "weeklyRest" | "annualLeave") => void;
  /** '직접 입력·교육…' — 그 날짜로 새 기록 창. */
  onCreate: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  useDismissable(menuRef, true, onClose);

  return (
    <div
      ref={menuRef}
      style={{
        position: "fixed",
        top: Math.min(menu.y, typeof window !== "undefined" ? window.innerHeight - 340 : 0),
        left: Math.min(menu.x, typeof window !== "undefined" ? window.innerWidth - 240 : 0),
        zIndex: 100,
      }}
      className="bg-card border border-border rounded-xl shadow-xl py-2 w-56 text-sm animate-in fade-in zoom-in-95 duration-150"
    >
      <p className="px-3 py-1.5 text-xs font-semibold text-foreground border-b border-border">
        {menu.coach.name} · {format(parseISO(menu.date), "M월 d일")}
      </p>
      {shifts.length > 0 && (
        <div className="py-1 border-b border-border">
          {shifts.map((shift) => {
            const dayType = shift.dayType ?? "work";
            const label = dayType === "work"
              ? `${shift.shiftCode ?? `${shift.startTime}~${shift.endTime}`}`
              : houseCoachDayTypeLabel(dayType);
            return (
              <div key={shift.id} className="flex items-center gap-1 px-3 py-1">
                <span className="flex-1 truncate text-foreground">{label}</span>
                <button
                  type="button"
                  className="px-2 py-1 text-xs text-primary hover:bg-primary/10 rounded"
                  onClick={() => onEdit(shift)}
                >
                  편집
                </button>
                <button
                  type="button"
                  className="px-2 py-1 text-xs text-destructive hover:bg-destructive/10 rounded"
                  onClick={() => onRemove(shift)}
                  disabled={saving}
                >
                  삭제
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="py-1 max-h-48 overflow-y-auto">
        {presets.map((preset) => (
          <button
            key={preset.code}
            type="button"
            onClick={() => onAssign(preset)}
            disabled={saving}
            className="w-full text-left px-3 py-2 hover:bg-purple-50 text-purple-700 font-medium transition-colors"
          >
            {preset.code}
            <span className="ml-1.5 text-xs text-muted-foreground font-normal">
              {preset.startTime}~{preset.endTime}{preset.isOvernightEnd ? "(익일)" : ""}
            </span>
          </button>
        ))}
      </div>
      <div className="py-1 border-t border-border">
        <button
          type="button"
          onClick={() => onMarker("weeklyRest")}
          disabled={saving}
          className="w-full text-left px-3 py-2 hover:bg-sky-50 text-sky-700 font-medium transition-colors"
        >
          {HOUSE_COACH_DAY_TYPE_TABLE.weeklyRest.label}
        </button>
        <button
          type="button"
          onClick={() => onMarker("annualLeave")}
          disabled={saving}
          className="w-full text-left px-3 py-2 hover:bg-emerald-50 text-emerald-700 font-medium transition-colors"
        >
          {HOUSE_COACH_DAY_TYPE_TABLE.annualLeave.label}
        </button>
        <button
          type="button"
          onClick={onCreate}
          className="w-full text-left px-3 py-2 hover:bg-muted text-foreground transition-colors"
        >
          직접 입력·교육…
        </button>
      </div>
    </div>
  );
}
