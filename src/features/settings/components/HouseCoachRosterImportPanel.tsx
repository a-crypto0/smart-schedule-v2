// src/features/settings/components/HouseCoachRosterImportPanel.tsx
// 주거코치 근무표 그리드 CSV 일괄 등록 — 화면 근무표와 같은 "행=코치, 열=날짜" 배치를 그대로 올린다.
// 파일 선택 → 형식·코드 검증(CsvErrorList) → 이미 배정된 칸 건너뛰기 → 미리보기 → 등록.
"use client";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CsvErrorList } from "@/components/ui/CsvErrorList";
import {
  parseHouseCoachRosterCSV,
  generateHouseCoachRosterTemplate,
  type ParsedCoachShiftCell,
} from "@/domain/shared/csv/houseCoachRoster";
import { CSV_HOMONYM_HELP, type ParseError } from "@/domain/shared/csv/core";
import { shiftFieldsFromPreset } from "@/domain/coach/houseCoachValidation";
import { splitHouseCoachSaves } from "@/domain/coach/houseCoachWriteCost";
import { saveHouseCoachShiftsBatch } from "@/services/house-coach.service";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import { HOUSE_COACH_DAY_TYPE_TABLE, houseCoachDayTypeLabel } from "@/constants";
import type { HouseCoachShift, HouseCoachShiftPreset, Worker } from "@/types";
import toast from "react-hot-toast";
import { round1 } from "@/domain/shared/rounding";
import { downloadTextFile } from "@/utils/downloadTextFile";

interface Props {
  coaches: Worker[];
  presets: HouseCoachShiftPreset[];
  existingShifts: HouseCoachShift[];
  year: number;
  month: number;
  userUid: string;
  onClose: () => void;
}

function cellSummaryLabel(cell: ParsedCoachShiftCell): string {
  if (cell.kind === "work") return cell.preset?.code ?? HOUSE_COACH_DAY_TYPE_TABLE.work.label;
  if (cell.kind === "education") {
    const hours = round1((cell.educationMinutes ?? 0) / 60);
    return `${HOUSE_COACH_DAY_TYPE_TABLE.education.short} ${hours}h`;
  }
  return houseCoachDayTypeLabel(cell.kind);
}

export function HouseCoachRosterImportPanel({
  coaches, presets, existingShifts, year, month, userUid, onClose,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ParsedCoachShiftCell[]>([]);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [skipped, setSkipped] = useState<number>(0);
  const [importing, setImporting] = useState(false);

  const occupied = useMemo(() => {
    const set = new Set<string>();
    for (const s of existingShifts) set.add(`${s.coachId}|${s.date}`);
    return set;
  }, [existingShifts]);

  const downloadTemplate = () => {
    downloadTextFile(generateHouseCoachRosterTemplate(coaches, year, month), `house_coach_roster_${year}-${String(month).padStart(2, "0")}.csv`);
  };

  const reset = () => {
    setRows([]);
    setParseErrors([]);
    setSkipped(0);
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRows([]);
    setSkipped(0);
    try {
      const text = await file.text();
      const { valid, errors } = parseHouseCoachRosterCSV(text, coaches, presets, year, month);
      setParseErrors(errors);

      // 이미 배정된 칸(같은 코치·같은 날)과 파일 내 중복은 건너뛴다 — 재업로드로 기존 배정이 깨지지 않게.
      const seen = new Set<string>();
      let skip = 0;
      const clean: ParsedCoachShiftCell[] = [];
      for (const cell of valid) {
        const key = `${cell.coachId}|${cell.date}`;
        if (occupied.has(key) || seen.has(key)) { skip += 1; continue; }
        seen.add(key);
        clean.push(cell);
      }
      setSkipped(skip);
      setRows(clean);
    } catch {
      toast.error("CSV 파일을 읽을 수 없습니다.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleImport = async () => {
    if (rows.length === 0 || importing) return;
    setImporting(true);
    // 앞에서 등록을 마친 칸 수 — 묶음마다 독립 요청이라 중간에 실패하면 앞 묶음은 이미 들어가 있다.
    // 묶음은 서버가 세는 쓰기 수(락 포함)와 항목 수 상한 안으로 나눈다(`splitHouseCoachSaves` — 서버와 같은 식).
    let saved = 0;
    try {
      const items = rows.map((cell) => {
        const base = {
          coachId: cell.coachId,
          coachName: cell.coachName,
          date: cell.date,
          note: "",
          createdBy: userUid,
          updatedBy: userUid,
        };
        if (cell.kind === "work") {
          // 휴게 0분 코드도 0을 그대로 싣는다 — 빠지면 급여가 60분을 공제한다(A6-001)
          return { ...base, ...shiftFieldsFromPreset(cell.preset!) };
        }
        return {
          ...base,
          dayType: cell.kind,
          startTime: "00:00",
          endTime: "00:00",
          isOvernightEnd: false,
          ...(cell.kind === "education" && { educationMinutes: cell.educationMinutes }),
        };
      });

      for (const chunk of splitHouseCoachSaves(items)) {
        await saveHouseCoachShiftsBatch(chunk);
        saved += chunk.length;
      }
      toast.success(
        `${rows.length}건의 근무를 등록했습니다.` + (skipped > 0 ? ` (이미 배정된 ${skipped}칸 제외)` : ""),
      );
      onClose();
    } catch (error) {
      // 오류 코드 → 안내는 근무 창·근무표 칸과 같은 표다. 같은 날짜를 여럿이 동시에 저장하면(락 경합 `schedule-busy`)
      // "잠시 후 다시 시도해 주세요" — 자동으로 다시 보내지 않고 사용자가 다시 누른다(사용자 결정 2026-11-18).
      const reason = scheduleErrorMessage(error, "등록 중 오류가 발생했습니다.");
      if (saved > 0) {
        // 다시 누르면 남은 칸만 보내게 등록된 칸을 목록에서 뺀다 — 그대로 두면 등록된 칸이 충돌로 거부된다.
        setRows(rows.slice(saved));
        toast.error(`${rows.length}건 중 앞 ${saved}건은 등록됐고 나머지 ${rows.length - saved}건은 등록되지 않았습니다. ${reason}`);
      } else {
        toast.error(reason);
      }
    } finally {
      setImporting(false);
    }
  };

  const preview = useMemo(() => {
    if (rows.length === 0) return null;
    const counts = new Map<string, number>();
    for (const cell of rows) counts.set(cell.coachName, (counts.get(cell.coachName) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "ko"));
  }, [rows]);

  return (
    <div className="fixed inset-y-0 right-0 w-80 max-w-[90vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">근무표 가져오기</h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <p className="text-xs text-gray-500 leading-relaxed">
          엑셀 근무표(행=코치, 열=날짜)를 CSV로 저장해 {year}년 {month}월에 한 번에 등록합니다.
          칸에는 근무 코드(예: N10)·주휴·연차·교육3(=3시간)을 적고, 빈 칸은 건너뜁니다.
          <br />
          <span className="text-amber-700">이미 배정된 날짜의 칸은 덮어쓰지 않고 건너뜁니다.</span>
          <br />
          {CSV_HOMONYM_HELP}
        </p>
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" onClick={downloadTemplate}>템플릿 다운로드</Button>
          {(rows.length > 0 || parseErrors.length > 0 || skipped > 0) && (
            <Button variant="ghost" size="sm" onClick={reset}>초기화</Button>
          )}
        </div>
        {presets.length === 0 && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
            등록된 근무 코드가 없어 근무 칸을 해석할 수 없습니다. 먼저 &quot;근무 코드 관리&quot;에서 코드를 등록하세요.
          </p>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".csv"
          onChange={handleFileSelect}
          className="settings-input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-primary file:text-primary-foreground file:text-xs file:font-medium file:cursor-pointer"
        />

        <CsvErrorList errors={parseErrors} fileLabel="근무표" />
        {skipped > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800">
            이미 배정돼 있어 건너뛴 칸: {skipped}칸
          </div>
        )}

        {preview && (
          <div className="rounded-lg border border-gray-200">
            <div className="px-3 py-2 border-b bg-gray-50 text-xs text-gray-600">
              등록 대상 미리보기
            </div>
            <div className="divide-y">
              {preview.map(([name, count]) => (
                <div key={name} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-gray-800">{name}</span>
                  <span className="text-green-600 font-medium">{count}칸</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {rows.length > 0 && (
          <div className="text-xs text-gray-500">
            예: {rows.slice(0, 4).map((c) => `${c.date.slice(8)}일 ${cellSummaryLabel(c)}`).join(" · ")}
            {rows.length > 4 ? " …" : ""}
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600">
          등록 예정: <strong className="text-green-600">{rows.length}칸</strong>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleImport} disabled={importing || rows.length === 0} className="flex-1">
            {importing ? "등록 중..." : "등록"}
          </Button>
        </div>
      </div>
    </div>
  );
}
