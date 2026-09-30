"use client";

import { useCallback } from "react";
import { format } from "date-fns";
import toast from "react-hot-toast";
import { useScenarioActions } from "./useScenarioActions";

type Options = Parameters<typeof useScenarioActions>[0] & { currentDate: Date };

export function useScenarioWindows({ currentDate, ...options }: Options) {
  const actions = useScenarioActions(options);
  const { handleCreateScenario } = actions;
  const { scenario, selectedClientIds, closeScenarioPanel } = options;

  const scenarioWindowUrl = useCallback((id: string, clientIds: string[]) => {
    const url = new URL("/calendar", window.location.origin);
    url.searchParams.set("date", format(currentDate, "yyyy-MM-dd"));
    url.searchParams.set("scenario", id);
    if (clientIds.length > 0) url.searchParams.set("clients", [...new Set(clientIds)].join(","));
    return url.toString();
  }, [currentDate]);

  const openSavedScenarioWindow = useCallback((id: string) => {
    const saved = scenario.scenarios.find((item) => item.id === id);
    if (!saved) { toast.error("시나리오를 찾을 수 없습니다."); return; }
    const clientIds = [
      ...(saved.scopeClientIds ?? []),
      ...saved.snapshot.map((item) => item.clientId),
      ...(saved.baseline?.map((item) => item.clientId) ?? []),
    ];
    const popup = window.open(scenarioWindowUrl(id, clientIds), "_blank", "popup,width=1200,height=850");
    if (!popup) { toast.error("새 창이 차단되었습니다. 브라우저에서 팝업을 허용해주세요."); return; }
    popup.opener = null;
    closeScenarioPanel();
  }, [scenario.scenarios, scenarioWindowUrl, closeScenarioPanel]);

  const createScenarioWindow = useCallback(async (name: string) => {
    // 비동기 저장 전에 창을 열어 브라우저의 팝업 차단을 피한다.
    const popup = window.open("about:blank", "_blank", "popup,width=1200,height=850");
    if (popup) {
      popup.opener = null;
      popup.document.title = "시나리오 준비 중";
      popup.document.body.textContent = "시나리오를 만드는 중입니다…";
    }
    const id = await handleCreateScenario(name);
    if (!id) { popup?.close(); return; }
    if (!popup) {
      toast.error("시나리오는 저장됐지만 새 창이 차단되었습니다. 목록에서 ‘열기’를 눌러주세요.");
      return;
    }
    popup.location.href = scenarioWindowUrl(id, selectedClientIds);
  }, [handleCreateScenario, scenarioWindowUrl, selectedClientIds]);

  return { ...actions, createScenarioWindow, openSavedScenarioWindow };
}
