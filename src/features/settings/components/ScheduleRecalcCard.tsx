// src/features/settings/components/ScheduleRecalcCard.tsx
// 관리 › 시스템 › 데이터 `/settings/data`의 '근무 다시 계산'(설계 E32 서버 몫 — D10-07). 휴게·가산 규칙이 바뀌었거나 공휴일을 고친 뒤,
// 이미 저장된 근무의 실근무·가산을 지금 규칙으로 고친다. 미리 보기로 바뀔 근무를 본 뒤에만 실행 단추가 생긴다.
"use client";
import { Button } from "@/components/ui/Button";
import { SCHEDULE_RECALC_PREVIEW_ITEM_LIMIT, type ScheduleRecalcPreview, type ScheduleRecalcResult } from "@/domain/schedule/scheduleRecalcApi";
import { MAX_RECALC_RANGE_DAYS } from "@/domain/schedule/scheduleRecalcPlan";
import { RECALC_SERVICE_GROUPS, useScheduleRecalc } from "@/features/settings/hooks/useScheduleRecalc";

const hours = (value: number) => `${Math.round(value * 100) / 100}h`;

export function ScheduleRecalcCard() {
  const recalc = useScheduleRecalc();
  return (
    <section className="bg-card border border-border rounded-xl p-5 space-y-4" aria-labelledby="schedule-recalc-title">
      <div>
        <h4 id="schedule-recalc-title" className="text-sm font-semibold text-foreground">근무 다시 계산</h4>
        <p className="text-sm text-muted-foreground mt-1">
          휴게·가산 규칙이 바뀌었거나 공휴일을 고친 뒤, 이미 저장된 근무의 실근무·가산 시간을 지금 규칙으로 다시 계산합니다.
          먼저 &apos;미리 보기&apos;로 바뀔 근무를 확인한 뒤 실행하세요. 여러 번 실행해도 결과는 같습니다.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="form-label">시작일</span>
          <input type="date" className="form-input" value={recalc.from} onChange={(event) => recalc.updateFrom(event.target.value)} disabled={recalc.busy !== null} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="form-label">종료일</span>
          <input type="date" className="form-input" value={recalc.to} onChange={(event) => recalc.updateTo(event.target.value)} disabled={recalc.busy !== null} />
        </label>
      </div>
      {!recalc.rangeValid && (
        <p className="text-sm text-destructive">시작일은 종료일과 같거나 앞서야 하고, 한 번에 {MAX_RECALC_RANGE_DAYS}일까지 고칠 수 있습니다.</p>
      )}
      {recalc.includesPastMonth && (
        <p className="text-sm text-foreground bg-warning/15 rounded-lg px-3 py-2">
          지난달 근무도 바뀝니다. 지난달 급여를 이미 정산했다면 시작일을 이번 달 1일로 바꾸세요.
        </p>
      )}

      <fieldset className="space-y-2">
        <legend className="form-label">다시 계산할 서비스</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {RECALC_SERVICE_GROUPS.map((group) => (
            <label key={group.label} className="inline-flex items-center gap-2 text-sm min-h-[44px]">
              <input
                type="checkbox"
                className="size-4"
                checked={recalc.pickedLabels.includes(group.label)}
                onChange={() => recalc.toggleGroup(group.label)}
                disabled={recalc.busy !== null}
              />
              {group.label}
            </label>
          ))}
        </div>
      </fieldset>

      <Button variant="outline" size="md" onClick={() => void recalc.runPreview()} disabled={!recalc.canPreview}>
        {recalc.busy === "preview" ? "확인하는 중…" : "미리 보기"}
      </Button>

      {recalc.preview && (
        <RecalcPreview preview={recalc.preview} applying={recalc.busy === "apply"} onApply={() => void recalc.runApply()} />
      )}
      {recalc.result && <RecalcResult result={recalc.result} />}
    </section>
  );
}

function RecalcPreview({ preview, applying, onApply }: { preview: ScheduleRecalcPreview; applying: boolean; onApply: () => void }) {
  if (preview.changeCount === 0) {
    return (
      <p className="text-sm text-foreground bg-success/10 rounded-lg px-3 py-2" role="status">
        바뀔 근무가 없습니다 — 고른 날짜의 근무는 이미 지금 규칙대로 저장돼 있습니다. (확인한 근무 {preview.readCount}건)
      </p>
    );
  }
  const byService = Object.entries(preview.byService).map(([service, count]) => `${service} ${count}건`).join(" · ");
  return (
    <div className="space-y-3 border-t border-border pt-4" role="status">
      <p className="text-sm text-foreground">
        바뀔 근무 <span className="font-semibold">{preview.changeCount}건</span> ({byService}) · 달 {preview.months.join(", ")}
      </p>
      <RecalcWarnings warnings={preview.warnings} />
      <RecalcItems preview={preview} />
      <Button variant="primary" size="md" onClick={onApply} disabled={applying}>
        {applying ? "다시 계산하는 중…" : `${preview.changeCount}건 다시 계산`}
      </Button>
    </div>
  );
}

function RecalcWarnings({ warnings }: { warnings: ScheduleRecalcPreview["warnings"] }) {
  const lines = [
    ...warnings.workerMonthly.map((item) => (
      `${item.workerName || item.workerId} ${item.month} 돌봄코치 ${hours(item.hours)} — 한 사람 한 달 ${warnings.workerMonthlyLimitHours}시간 미만 규칙을 넘습니다`
      + (item.partial ? "(고른 날짜가 그 달 일부라 실제로는 더 많을 수 있습니다)" : "")
    )),
    ...warnings.clientAnnual.map((item) => (item.limitHours === null
      ? `${item.clientName || item.clientId} ${item.year} 돌봄코치 연간 한도 값이 잘못돼 있습니다 — 대상자 설정에서 고치세요`
      : `${item.clientName || item.clientId} ${item.year} 돌봄코치 연간 ${hours(item.usedHours)} — 한도 ${hours(item.limitHours)}를 넘습니다`)),
  ];
  if (lines.length === 0 && !warnings.failed) return null;
  return (
    <div className="text-sm bg-warning/15 rounded-lg px-3 py-2 space-y-1">
      <p className="font-semibold">다시 계산하면 한도를 넘는 곳 (고치지 않습니다 — 근무표에서 조정하세요)</p>
      <ul className="list-disc pl-5">
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
      {warnings.failed && <p>돌봄코치 한도를 확인하지 못했습니다. 다시 계산은 할 수 있습니다.</p>}
    </div>
  );
}

function RecalcItems({ preview }: { preview: ScheduleRecalcPreview }) {
  return (
    <div className="overflow-x-auto max-h-80 border border-border rounded-lg">
      <table className="w-full text-sm">
        <thead className="bg-muted text-muted-foreground sticky top-0">
          <tr>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">날짜·시간</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">대상자</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">지원인력</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">서비스</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">실근무</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">가산</th>
          </tr>
        </thead>
        <tbody>
          {preview.items.map((item) => (
            <tr key={item.id} className="border-t border-border">
              <td className="px-2 py-1.5 whitespace-nowrap">{item.date} {item.startTime}~{item.endTime}</td>
              <td className="px-2 py-1.5">{item.clientName}</td>
              <td className="px-2 py-1.5">{item.workerName}</td>
              <td className="px-2 py-1.5">{item.service}</td>
              <td className="px-2 py-1.5 whitespace-nowrap">{item.splitOnly ? "자정 나눔 표시만 맞춤" : `${hours(item.hoursBefore)} → ${hours(item.hoursAfter)}`}</td>
              <td className="px-2 py-1.5 whitespace-nowrap">{hours(item.bonusBefore)} → {hours(item.bonusAfter)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {preview.changeCount > preview.items.length && (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">앞의 {SCHEDULE_RECALC_PREVIEW_ITEM_LIMIT}건만 보입니다 — 실행하면 {preview.changeCount}건 모두 고칩니다.</p>
      )}
    </div>
  );
}

function RecalcResult({ result }: { result: ScheduleRecalcResult }) {
  return (
    <div className="text-sm border-t border-border pt-4 space-y-1" role="status">
      <p className="text-foreground">근무 {result.updatedCount}건을 다시 계산했습니다.{result.months.length > 0 && ` (달 ${result.months.join(", ")})`}</p>
      {result.skippedCount > 0 && (
        <p className="text-foreground bg-warning/15 rounded-lg px-3 py-2">
          그 사이 다른 사람이 고친 근무가 섞여 {result.skippedCount}건은 건너뛰었습니다. &apos;미리 보기&apos;를 다시 눌러 남은 근무를 확인하고 실행하세요.
        </p>
      )}
    </div>
  );
}
