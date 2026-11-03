// src/features/settings/hooks/useMonthlyReport.ts
// 급여·자부담 화면의 "달 고르기 → 그 달 요약 불러오기" 상태.
//
// 두 화면이 같은 코드를 따로 들고 있었고, 둘 다 달을 옮기는 동안·불러오기가 실패한 뒤에도
// 이전 달 요약을 새 달 머리글 아래 그대로 보였다. CSV 단추도 그 사이 눌려 새 달 제목·파일명에
// 옛 달 시간이 든 명세서가 내려갔다(A6-002). 그래서 요약에 어느 달 것인지 붙여 두고 화면 달과
// 같을 때만 내놓는다. 새로고침이 취소 함수를 버려 늦게 온 옛 달 응답이 현재 달을 덮던 것은
// 요청 번호로 막는다 — 마지막 요청의 응답만 반영한다.
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { reportErrorMessage } from "@/utils/reportError";

export type FetchMonthlySummary<T> = (
  year: number,
  month: number,
  opts?: { refresh?: boolean },
) => Promise<T>;

interface ReportState<T> {
  /** 이 상태가 어느 달의 것인가 — 화면 달과 다르면 아무것도 내놓지 않는다. */
  monthKey: string;
  summary: T | null;
  loading: boolean;
  error: string | null;
}

function toMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * @param fetchSummary 모듈 수준 함수를 넘긴다(렌더마다 새로 만들면 매번 다시 불러온다).
 * @param label 실패 안내에 쓰는 이름 — "급여" / "자부담".
 */
export function useMonthlyReport<T>(fetchSummary: FetchMonthlySummary<T>, label: string) {
  const [{ year, month }, setYearMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  });
  const [state, setState] = useState<ReportState<T> | null>(null);
  const latestRequest = useRef(0);
  const monthKey = toMonthKey(year, month);

  const load = useCallback((opts?: { refresh?: boolean }) => {
    const requestId = ++latestRequest.current;
    setState((prev) => {
      const sameMonth = prev?.monthKey === monthKey;
      return {
        monthKey,
        // 같은 달 새로고침이면 표는 남긴다(같은 달 숫자다). CSV는 loading 동안 막힌다.
        summary: sameMonth ? prev.summary : null,
        loading: true,
        error: sameMonth ? prev.error : null,
      };
    });
    fetchSummary(year, month, opts)
      .then((summary) => {
        if (requestId !== latestRequest.current) return;
        setState({ monthKey, summary, loading: false, error: null });
      })
      .catch((e: unknown) => {
        if (requestId !== latestRequest.current) return;
        console.error(`${label} report load failed:`, e);
        const reason = reportErrorMessage(e instanceof Error ? e.message : "");
        // 실패한 달에는 표를 남기지 않는다 — 오류 배너 아래 남은 숫자는 믿을 근거가 없다.
        setState({ monthKey, summary: null, loading: false, error: reason });
        toast.error(`${label} 데이터를 불러오지 못했습니다: ${reason}`);
      });
  }, [fetchSummary, label, monthKey, year, month]);

  useEffect(() => {
    load();
    // 달 이동·화면 이탈 때 진행 중인 요청을 전부 무효로 만든다. 첫 요청 번호만 지우면 그 뒤에 누른
    // 새로고침이 살아남아, 다른 화면에서 늦은 실패 안내가 떴다.
    return () => { latestRequest.current += 1; };
  }, [load]);

  // 같은 달 안에서는 다음 요청이 번호를 올려 이 응답을 버리고, 달 이동·이탈은 위 cleanup이 맡는다.
  const refresh = useCallback(() => load({ refresh: true }), [load]);

  const moveMonth = useCallback((delta: number) => {
    setYearMonth((prev) => {
      const value = new Date(prev.year, prev.month - 1 + delta, 1);
      return { year: value.getFullYear(), month: value.getMonth() + 1 };
    });
  }, []);

  // 달을 옮긴 직후(효과가 돌기 전 렌더 포함)에도 옛 달 상태는 여기서 걸러진다.
  const current = state?.monthKey === monthKey ? state : null;
  const summary = current?.summary ?? null;
  const loading = current ? current.loading : true;

  return {
    year,
    month,
    moveMonth,
    /** 화면 달의 요약 — 다른 달 것이거나 불러오기에 실패했으면 null. */
    summary,
    loading,
    error: current?.error ?? null,
    /** 화면 달 요약을 끝까지 받았고 다시 받는 중도 아니다 — CSV는 이때만 만든다. */
    ready: summary !== null && !loading,
    refresh,
  };
}
