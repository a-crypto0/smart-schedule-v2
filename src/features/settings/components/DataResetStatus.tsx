// src/features/settings/components/DataResetStatus.tsx
// 초기화 작업 상태(설계 D4-03 — 실행 목록 E19). 화면을 열 때와 초기화를 보낸 뒤에만 읽는다(1읽기) — 구독하지 않는다.
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { describeDataResetState, type DataResetStatusView } from "@/domain/admin/dataReset";
import { formatAuditTimestamp } from "@/features/settings/components/auditLogView";
import { fetchDataResetState } from "@/services/account.service";

export function useDataResetState() {
  const [view, setView] = useState<DataResetStatusView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const state = await fetchDataResetState();
      if (id !== sequence.current) return;
      setView(describeDataResetState(state));
      setLoadFailed(false);
    } catch {
      if (id === sequence.current) setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { sequence.current += 1; };
  }, [refresh]);

  return { view, loadFailed, refresh };
}

/** 이어서 할 수 있는 상태 — 같은 POST가 멈춘 곳부터 지운다. */
export function canResumeDataReset(view: DataResetStatusView | null): boolean {
  return view?.phase === "stalled" || view?.phase === "failed";
}

function progressText(view: DataResetStatusView): string {
  return `${view.doneCollections}/${view.totalCollections}종 끝, ${view.deletedTotal.toLocaleString()}건 지움`;
}

function at(view: DataResetStatusView): string {
  return view.at ? formatAuditTimestamp(view.at) : "시각 모름";
}

export function DataResetStatusNotice({ view, loadFailed, onRefresh }: {
  view: DataResetStatusView | null;
  loadFailed: boolean;
  onRefresh: () => void;
}) {
  const refreshButton = (
    <Button variant="secondary" size="sm" onClick={onRefresh}>{loadFailed && !view ? "다시 시도" : "상태 새로 보기"}</Button>
  );

  if (!view) {
    if (!loadFailed) return null;
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
        <span>초기화 상태를 불러오지 못했습니다.</span>
        {refreshButton}
      </div>
    );
  }

  const where = view.collectionLabel ? `'${view.collectionLabel}'` : "알 수 없는 단계";
  switch (view.phase) {
    case "none":
      return null;
    case "completed":
      return (
        <p className="text-xs text-muted-foreground">
          마지막 초기화: {at(view)} 완료 — {view.deletedTotal.toLocaleString()}건 지움
        </p>
      );
    case "running":
      return (
        <div role="status" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            <span className="font-semibold">초기화가 진행 중입니다</span> — {where} 지우는 중({progressText(view)}, 마지막 갱신 {at(view)}).
            끝날 때까지 앱 전체가 점검 중이라 다른 화면은 열리지 않습니다.
          </p>
          {refreshButton}
        </div>
      );
    case "stalled":
    case "failed":
      return (
        <div role="alert" className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <p>
            <span className="font-semibold">{view.phase === "failed" ? "초기화가 실패했습니다" : "초기화가 멈췄습니다"}</span>
            {" "}— {where}에서 멈춰 데이터가 일부만 지워졌습니다({progressText(view)}, {at(view)}).
            {view.phase === "stalled" && " 10분 넘게 진행이 없어 점검 표시는 풀렸고 앱은 열려 있습니다."}
            {" "}아래 &apos;이어서 초기화&apos;로 남은 것을 지우세요.
          </p>
          {refreshButton}
        </div>
      );
  }
}
