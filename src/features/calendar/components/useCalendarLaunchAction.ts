// src/features/calendar/components/useCalendarLaunchAction.ts
// 주소의 `open=`(홈 바로 가기)이 가리키는 창을 한 번만 연다.
//
// 근무 추가는 대상자 권한이 확인된 뒤에야 열 수 있다 — 사회복지사는 대상자 목록이 와야
// 담당 여부를 안다. 그래서 준비될 때까지 기다렸다가 열고, 연 뒤에는 주소에서 `open`을 지워
// 새로고침·뒤로 가기로 다시 열리지 않게 한다.
"use client";
import { useEffect, useRef } from "react";
import type { CalendarLaunchAction } from "@/features/calendar/calendarLaunch";

export function useCalendarLaunchAction(
  action: CalendarLaunchAction | undefined,
  {
    userReady,
    hasSelectedClients,
    canWrite,
    canWriteSelectedClient,
    canOpenWorkerSchedule,
    onAdd,
    onPromptClientSelection,
    onOpenSummary,
    onOpenWorkerSchedule,
  }: {
    userReady: boolean;
    hasSelectedClients: boolean;
    canWrite: boolean;
    canWriteSelectedClient: boolean;
    canOpenWorkerSchedule: boolean;
    onAdd: () => void;
    onPromptClientSelection: () => void;
    onOpenSummary: () => void;
    onOpenWorkerSchedule: () => void;
  },
) {
  const done = useRef(false);

  useEffect(() => {
    if (!action || done.current || !userReady) return;
    const finish = () => {
      done.current = true;
      const url = new URL(window.location.href);
      url.searchParams.delete("open");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    };

    if (action === "summary") {
      onOpenSummary();
      finish();
    } else if (action === "worker-schedule") {
      if (canOpenWorkerSchedule) onOpenWorkerSchedule();
      finish();
    } else if (action === "add") {
      if (!canWrite) { finish(); return; }
      if (!hasSelectedClients) {
        onPromptClientSelection();
        finish();
        return;
      }
      // 고른 대상자의 쓰기 권한이 확인되면 연다. 끝내 확인되지 않으면(담당이 아님) 열지 않는다.
      if (canWriteSelectedClient) {
        onAdd();
        finish();
      }
    }
  }, [
    action, userReady, hasSelectedClients, canWrite, canWriteSelectedClient, canOpenWorkerSchedule,
    onAdd, onPromptClientSelection, onOpenSummary, onOpenWorkerSchedule,
  ]);
}
