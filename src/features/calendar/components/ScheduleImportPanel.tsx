// src/features/calendar/components/ScheduleImportPanel.tsx
// 근무 CSV 일괄 등록 — 엑셀에서 만든 근무표를 그대로 올리는 경로.
// 파일 선택 → 형식·이름 검증(CsvErrorList) → 겹침 사전 검사 → 미리보기 → 등록.
"use client";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { CsvErrorList } from "@/components/ui/CsvErrorList";
import {
  parseSchedulesFromCSV,
  generateScheduleTemplate,
  type ParsedScheduleRow,
} from "@/domain/schedule/scheduleCsv";
import { CSV_HOMONYM_HELP, type ParseError } from "@/domain/shared/csv/core";
import { checkClientOverlap, checkWorkerOverlap } from "@/domain/schedule/overlap";
import { calcWork } from "@/domain/schedule/workCalculation";
import { findDailyLimitExcess } from "@/domain/schedule/dailyLimit";
import { newScheduleWriteInput } from "@/domain/schedule/scheduleWriteInput";
import {
  checkSoftDailyLimit,
  describeSoftDailyLimitHits,
  type SoftDailyLimitHit,
} from "@/domain/schedule/dailyLimitWarning";
import { MAX_SCHEDULE_BATCH_SPAN_DAYS } from "@/domain/schedule/scheduleMutation";
import { saveSchedulesBatch } from "@/services/schedule.service";
import { partialSaveMessage } from "@/features/calendar/components/helpers/chunkedSave";
import { announceCreated, DirectSaveNotice } from "@/features/calendar/components/justCreatedSchedules";
import { useChunkedSavePlan } from "@/features/calendar/components/useChunkedSavePlan";
import { BulkSaveNotices } from "@/features/calendar/components/BulkSaveNotices";
import { fetchSchedulesForRangeValidation } from "@/services/schedule-queries.service";
import toast from "react-hot-toast";
import { describeOperationError } from "@/utils/operationError";
import { downloadTextFile } from "@/utils/downloadTextFile";
import type { AppUser, Schedule, ScheduleWriteInput, Client, Worker } from "@/types";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

interface Props {
  clients: Client[];
  workers: Worker[];
  holidaySet: Set<string>;
  // 겹침 사전 검사 조회를 rules 읽기 범위로 좁히기 위한 사용자·대상자 스코프.
  user: AppUser | null;
  validationScope: string[] | null;
  onClose: () => void;
}

function spanDays(minDate: string, maxDate: string): number {
  const toMs = (v: string) => {
    const [y, m, d] = v.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.floor((toMs(maxDate) - toMs(minDate)) / 86_400_000) + 1;
}

export function ScheduleImportPanel({ clients, workers, holidaySet, user, validationScope, onClose }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ParsedScheduleRow[]>([]);
  const [parseErrors, setParseErrors] = useState<ParseError[]>([]);
  const [conflicts, setConflicts] = useState<ParseError[]>([]);
  const [softLimitHits, setSoftLimitHits] = useState<SoftDailyLimitHit[]>([]);
  // 하드 일일 한도(시니어 3시간)를 넘는 첫 줄 — 등록을 누르면 이 이유로 막는다(파일을 고쳐 다시 올린다).
  const [hardLimitError, setHardLimitError] = useState<string | null>(null);
  const [existingPool, setExistingPool] = useState<Schedule[]>([]);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);

  const downloadTemplate = () => {
    downloadTextFile(generateScheduleTemplate(), "schedule_template.csv");
  };

  const reset = () => {
    setRows([]);
    setParseErrors([]);
    setConflicts([]);
    setSoftLimitHits([]);
    setHardLimitError(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setChecking(true);
    setRows([]);
    setConflicts([]);
    setSoftLimitHits([]);
    setHardLimitError(null);
    try {
      const text = await file.text();
      const { valid, errors } = parseSchedulesFromCSV(text, clients, workers);
      setParseErrors(errors);
      if (valid.length === 0) return;

      const dates = valid.map((r) => r.date).sort();
      const minDate = dates[0];
      const maxDate = dates.at(-1)!;
      if (spanDays(minDate, maxDate) > MAX_SCHEDULE_BATCH_SPAN_DAYS) {
        setParseErrors((prev) => [
          ...prev,
          {
            lineNumber: 1,
            content: `${minDate} ~ ${maxDate}`,
            errors: [`한 번에 ${MAX_SCHEDULE_BATCH_SPAN_DAYS}일 범위까지만 등록할 수 있습니다. 파일을 월 단위로 나눠주세요.`],
          },
        ]);
        return;
      }

      // 겹침 사전 검사 — 기존 근무(±1일 포함) + 파일 안 앞선 행과 비교. 축은 파일이 만들 근무의 대상자·근무자다(겹침은 두 축 안에서만
      // 성립해 범위 전체를 읽지 않는다). 받은 기존 근무는 보낼 순서를 고르는 셈에도 넘긴다(`existingPool`, B4-001).
      const existing = await fetchSchedulesForRangeValidation(minDate, maxDate, user, validationScope, {
        clientIds: valid.map((row) => row.clientId),
        workerIds: valid.map((row) => row.workerId),
      });
      const planned: Schedule[] = [...existing];
      const clean: ParsedScheduleRow[] = [];
      const conflictErrors: ParseError[] = [];
      const limitHits: SoftDailyLimitHit[] = [];
      let hardLimit: string | null = null;

      const sorted = [...valid].sort((a, b) => {
        const byDate = a.date.localeCompare(b.date);
        if (byDate !== 0) return byDate;
        return a.startTime.localeCompare(b.startTime);
      });
      for (const row of sorted) {
        const slots = planned.map((s) => ({
          date: s.date, startTime: s.startTime, endTime: s.endTime,
          isOvernightEnd: s.isOvernightEnd, workerId: s.workerId,
          clientId: s.clientId, service: s.service, id: s.id,
        }));
        const slot = {
          date: row.date, startTime: row.startTime, endTime: row.endTime,
          isOvernightEnd: row.isOvernightEnd, workerId: row.workerId,
          clientId: row.clientId, service: row.service,
        };
        const workerConflict = checkWorkerOverlap(slot, slots);
        const clientConflict = checkClientOverlap(slot, slots);
        if (workerConflict.hasOverlap || clientConflict.hasOverlap) {
          conflictErrors.push({
            lineNumber: row.lineNumber,
            content: `${row.date} ${row.clientName} ${row.startTime}~${row.endTime}`,
            errors: [workerConflict.hasOverlap ? workerConflict.message : clientConflict.message],
          });
          continue;
        }
        // 일일 한도 누계에는 기존 근무와 파일 안 앞선 행이 모두 들어간다 — 서버와 같은 함수(findDailyLimitExcess)다.
        // 예전 하드 한도 사본은 파일 안의 행만 세어(기존 근무 제외) 서버가 거부할 파일을 그대로 보냈다(A5-053).
        const calc = calcWork(
          { date: row.date, startTime: row.startTime, endTime: row.endTime,
            service: row.service, isOvernightEnd: row.isOvernightEnd },
          holidaySet,
        );
        const excess = findDailyLimitExcess(row, calc.effectiveHours, planned);
        if (excess?.hard && hardLimit === null) {
          hardLimit = `${row.date} ${row.service} 일일 ${excess.limitHours}시간 한도를 초과합니다. (줄 ${row.lineNumber})`;
        }
        // 소프트 한도(활동지원 12h·방문형 8h)는 막지 않는다 — 넘긴 건수만 미리보기에 띄운다.
        const softHit = checkSoftDailyLimit(row, calc.effectiveHours, planned);
        if (softHit) limitHits.push(softHit);

        clean.push(row);
        planned.push({
          id: `planned-import-${row.lineNumber}`,
          date: row.date,
          clientId: row.clientId,
          clientName: row.clientName,
          service: row.service,
          workerId: row.workerId,
          workerName: row.workerName,
          startTime: row.startTime,
          endTime: row.endTime,
          hours: calc.effectiveHours,
          ...(row.isOvernightEnd && { isOvernightEnd: true }),
          note: row.note,
          createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
        });
      }
      setConflicts(conflictErrors);
      setSoftLimitHits(limitHits);
      setHardLimitError(hardLimit);
      setExistingPool(existing);
      setRows(clean);
    } catch (error) {
      // 이 try는 CSV 파싱과 기존 근무 조회를 함께 감싼다 — Firestore 코드가 있으면
      // 파일 문제가 아니라 조회 실패이므로 원인을 함께 보여준다(오진 방지).
      const detail = describeOperationError("scheduleImport:prepare", error);
      toast.error(detail
        ? `가져오기 준비 중 오류가 발생했습니다.${detail}`
        : "CSV 파일을 읽을 수 없습니다.");
    } finally {
      setChecking(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  // 쓰기 계약 필드만 보낸다(A5-053). 보낼 순서·쓰기 상한 안내는 서비스와 같은 항목·같은 기존 근무로 셈한다(B4-001).
  const importItems = useMemo(() => rows.map((row) => newScheduleWriteInput(row, row.date)), [rows]);
  const { notice: chunkNotice, quotaNotice } = useChunkedSavePlan(importItems, existingPool);
  const handleImport = async () => {
    if (rows.length === 0 || importing) return;
    setImporting(true);
    const progress = { saved: 0, items: new Set<ScheduleWriteInput>(), createdIds: [] as readonly string[] };
    try {
      if (hardLimitError) throw new Error(hardLimitError);
      const createdIds = await saveSchedulesBatch(importItems, (done, _total, sentItems, ids) => {
        progress.saved = done; progress.items = new Set(sentItems); progress.createdIds = ids;
      }, existingPool);
      announceCreated(`${rows.length}건의 근무를 등록했습니다.${conflicts.length > 0 ? ` (겹침 ${conflicts.length}건 제외)` : ""}`, createdIds);
      onClose();
    } catch (error) {
      const message = apiErrorText(error, "알 수 없는 오류");
      if (progress.saved > 0) {
        // 중간 청크에서 실패 — 앞서 보낸 청크는 저장됐다(A5-002). 저장된 행(서비스가 알려 준 근무 — 대상자 묶음별로 보내 행 순서의 앞부분이
        // 아니다)을 빼 두면 다시 눌러도 또 보내지 않는다(겹침 거부 방지). 남은 행은 이미 검사를 통과해 다시 읽지 않는다(읽기 0).
        // 지우기 단추는 저장된 청크의 근무만 지운다 — 남은 행은 그대로라 다시 누르면 저장되지 않은 행만 보낸다.
        announceCreated(partialSaveMessage(progress.saved, rows.length, message), progress.createdIds, { failed: true });
        const sent = rows;
        setRows((current) => (current === sent ? sent.filter((_row, index) => !progress.items.has(importItems[index])) : current));
      } else {
        toast.error(`등록 중 오류가 발생했습니다: ${message}`);
      }
    } finally {
      setImporting(false);
    }
  };

  const preview = useMemo(() => {
    if (rows.length === 0) return null;
    const dates = rows.map((r) => r.date).sort();
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(r.clientName, (counts.get(r.clientName) ?? 0) + 1);
    return {
      minDate: dates[0],
      maxDate: dates.at(-1)!,
      perClient: [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], "ko")),
    };
  }, [rows]);

  return (
    <div className="fixed inset-y-0 right-0 w-80 max-w-[90vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">근무 CSV 가져오기</h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <DirectSaveNotice />
        <p className="text-xs text-gray-500 leading-relaxed">
          엑셀에서 만든 근무표를 CSV로 저장해 한 번에 등록합니다.
          열 순서는 상관없고, 대상자·지원인력은 시스템에 등록된 이름과 같아야 합니다.
          {" "}{CSV_HOMONYM_HELP}
        </p>
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" onClick={downloadTemplate}>템플릿 다운로드</Button>
          {(rows.length > 0 || parseErrors.length > 0 || conflicts.length > 0) && (
            <Button variant="ghost" size="sm" onClick={reset}>초기화</Button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".csv"
          onChange={handleFileSelect}
          className="settings-input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-primary file:text-primary-foreground file:text-xs file:font-medium file:cursor-pointer"
        />

        <CsvErrorList errors={parseErrors} fileLabel="근무" />
        {conflicts.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
            <p className="text-xs font-medium text-amber-800 mb-1">기존 근무와 겹쳐 제외 {conflicts.length}건:</p>
            <ul className="text-xs text-amber-700 space-y-0.5">
              {conflicts.slice(0, 5).map((c, i) => (
                <li key={i}>줄 {c.lineNumber}: {c.content}</li>
              ))}
              {conflicts.length > 5 && <li>... 외 {conflicts.length - 5}건</li>}
            </ul>
          </div>
        )}

        {softLimitHits.length > 0 && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800" role="status">
            ⚠️ {describeSoftDailyLimitHits(softLimitHits)} — 막지는 않습니다. 등록 전에 확인해 주세요.
          </p>
        )}

        {checking && <p className="text-xs text-gray-400 text-center py-4">검사 중...</p>}

        {preview && (
          <div className="rounded-lg border border-gray-200">
            <div className="px-3 py-2 border-b bg-gray-50 text-xs text-gray-600">
              {preview.minDate} ~ {preview.maxDate}
            </div>
            <div className="divide-y">
              {preview.perClient.map(([name, count]) => (
                <div key={name} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-gray-800">{name}</span>
                  <span className="text-green-600 font-medium">{count}건</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600">
          등록 예정: <strong className="text-green-600">{rows.length}건</strong>
        </div>
        <BulkSaveNotices notice={chunkNotice} quotaNotice={quotaNotice} />
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleImport} disabled={checking || importing || rows.length === 0} className="flex-1">
            {importing ? "등록 중..." : "등록"}
          </Button>
        </div>
      </div>
    </div>
  );
}
