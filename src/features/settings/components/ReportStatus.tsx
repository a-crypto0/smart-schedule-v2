// src/features/settings/components/ReportStatus.tsx
// 월 집계 화면(급여·자부담 명세서)의 머리줄(제목·새로고침·달 이동)과 불러오기 실패 띠 — 두 화면이 같은 틀을 복사해 두던 것(A6-074).
// 상태(불러오는 중·오류·다시 묻기·달 이동)는 useMonthlyReport가 정하고, 여기는 그리기만 한다.
"use client";
import { Button } from "@/components/ui/Button";
import { MonthNav } from "@/features/settings/components/MonthNav";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";

/** useMonthlyReport 결과 중 머리줄·실패 띠가 쓰는 부분. */
interface ReportHeaderState {
  year: number;
  month: number;
  moveMonth: (delta: number) => void;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

/** 제목·설명 + 새로고침·달 이동, 그 아래 불러오기 실패 띠. */
export function MonthlyReportHeader({
  title,
  description,
  subject,
  report,
}: {
  title: string;
  description: string;
  /** 실패 띠의 "{subject} 데이터" — "급여" · "자부담" */
  subject: string;
  report: ReportHeaderState;
}) {
  return (
    <>
      <SettingsPanelHeader
        title={title}
        description={description}
        actions={
          <>
            <ReportRefreshButton loading={report.loading} onRefresh={report.refresh} />
            <MonthNav year={report.year} month={report.month} onMove={report.moveMonth} />
          </>
        }
      />
      {report.error && <ReportLoadError subject={subject} error={report.error} loading={report.loading} onRetry={report.refresh} />}
    </>
  );
}

/** 머리줄 새로고침 — 불러오는 동안 막히고 아이콘이 돈다. */
function ReportRefreshButton({ loading, onRefresh }: { loading: boolean; onRefresh: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onRefresh}
      disabled={loading}
      aria-label="새로고침"
      title="최신 데이터로 다시 계산"
    >
      <svg className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
      </svg>
    </Button>
  );
}

/** 불러오기 실패 띠 — "{subject} 데이터를 불러오지 못했습니다" + 오류 문구 + 다시 시도. */
function ReportLoadError({
  subject,
  error,
  loading,
  onRetry,
}: {
  /** "급여" · "자부담" */
  subject: string;
  error: string;
  loading: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
      <div className="flex items-start gap-2">
        <svg className="w-5 h-5 text-destructive shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-destructive">{subject} 데이터를 불러오지 못했습니다</p>
          <p className="text-sm text-destructive/80 mt-0.5 break-words">{error}</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRetry} disabled={loading}>
          다시 시도
        </Button>
      </div>
    </div>
  );
}
