// src/features/settings/components/DataResetPanel.tsx
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { FirestoreUsageCard } from "@/features/settings/components/FirestoreUsageCard";
import { ReadMeterCard } from "@/features/settings/components/ReadMeterCard";
import { ScheduleRecalcCard } from "@/features/settings/components/ScheduleRecalcCard";
import { AccountCheckCard } from "@/features/settings/components/AccountCheckCard";
import { RetentionCleanupCard } from "@/features/settings/components/RetentionCleanupCard";
import { DATA_RESET_CONFIRM_TEXT, RESET_COLLECTIONS, RESET_COLLECTION_LABELS } from "@/domain/admin/dataReset";
import { canResumeDataReset, DataResetStatusNotice, useDataResetState } from "@/features/settings/components/DataResetStatus";
import { resetApplicationData } from "@/services/account.service";
import toast from "react-hot-toast";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";


export function DataResetPanel() {
  const [loading, setLoading] = useState(false);
  const [confirmInput, setConfirmInput] = useState("");
  const { view, loadFailed, refresh } = useDataResetState();
  const confirmed = confirmInput === DATA_RESET_CONFIRM_TEXT;
  // 진행 중이면 서버가 409로 막는다 — 단추부터 막아 두 번 누르지 않게 한다(설계 D4-03).
  const running = view?.phase === "running";
  const resume = canResumeDataReset(view);

  const handleReset = async () => {
    if (!confirmed || running) return;
    const question = resume
      ? "마지막 확인: 멈춘 초기화를 이어서 남은 데이터를 지웁니다. 되돌릴 수 없습니다. 계속하시겠습니까?"
      : "마지막 확인: 되돌릴 수 없습니다. 계속하시겠습니까?";
    if (!confirm(question)) return;

    setLoading(true);
    try {
      await resetApplicationData(confirmInput);
      setConfirmInput("");
      toast.success("모든 데이터가 초기화됐습니다.");
    } catch (error) {
      toast.error(apiErrorText(error, "초기화 중 오류가 발생했습니다."));
    } finally {
      setLoading(false);
      void refresh();
    }
  };

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="데이터 관리"
        description="오늘 Firebase 읽기량과 그 출처를 확인하고, 저장된 근무를 지금 규칙으로 다시 계산하거나 계정을 점검하고, 오래된 기록을 정리하고, 시스템 데이터를 초기화합니다"
      />

      {/* 오늘 읽기량 — 무료 한도 50,000 대비, Cloud Monitoring 기준 */}
      <FirestoreUsageCard />

      <ReadMeterCard />

      <ScheduleRecalcCard />

      <AccountCheckCard />

      <RetentionCleanupCard />

      <div className="bg-destructive/5 border border-destructive/20 rounded-xl p-5">
        <ResetTargets />
        <div className="mt-4 pt-4 border-t border-destructive/20 space-y-3">
          <DataResetStatusNotice view={view} loadFailed={loadFailed} onRefresh={() => void refresh()} />
          <div>
            <label htmlFor="data-reset-confirm" className="form-label text-destructive">
              {resume ? "이어서 초기화하려면" : "초기화하려면"} 아래에 <span className="font-semibold">&quot;{DATA_RESET_CONFIRM_TEXT}&quot;</span> 를 입력하세요
            </label>
            <input
              id="data-reset-confirm"
              type="text"
              className="form-input max-w-xs"
              value={confirmInput}
              onChange={(event) => setConfirmInput(event.target.value)}
              placeholder={DATA_RESET_CONFIRM_TEXT}
              autoComplete="off"
              disabled={loading}
            />
          </div>
          <Button variant="danger" size="sm" onClick={handleReset} disabled={loading || running || !confirmed}>
            {loading ? (
              <span className="flex items-center gap-1.5">
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                초기화 중...
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                {resume ? "이어서 초기화" : "전체 데이터 초기화"}
              </span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ResetTargets() {
  return (
    <div className="flex items-start gap-4">
      <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center shrink-0">
        <svg className="w-5 h-5 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      </div>
      <div className="flex-1">
        <h4 className="text-sm font-semibold text-destructive mb-1">데이터 초기화</h4>
        <p className="text-sm text-destructive/80 mb-4">
          다음 운영 데이터가 영구적으로 삭제됩니다:
        </p>
        <ul className="text-sm text-destructive/70 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 mb-4">
          {RESET_COLLECTIONS.map((col) => (
            <li key={col} className="flex items-center gap-2">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              {RESET_COLLECTION_LABELS[col]}
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-1.5 pt-2 border-t border-destructive/20">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            계정(사용자)·감사 로그·월 시급 기록은 삭제되지 않습니다
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            {/* Spark(무료)에서는 예약 내보내기·PITR을 쓸 수 없어 이 스크립트가 유일한 백업이다
                (docs/deployment/firestore-backup.md ③ — 종합분석 A1-007). */}
            <span>
              자동 백업 기능은 없습니다. 실행 전에 백업을 받아 두세요 — 무료 요금제는 운영자가{" "}
              <code className="font-mono">npm run backup:export -- --yes</code> 실행, Blaze는 예약 내보내기·PITR 확인.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
