// src/features/calendar/components/useAutoRosterScenario.ts
"use client";

import { useCallback, useState } from "react";
import toast from "react-hot-toast";
import { recomputeScenarioSnapshot } from "@/domain/scenario/scenarioCalc";
import { toScenarioBaselineItem } from "@/domain/scenario/scenarioPromote";
import { pad2 } from "@/domain/shared/dateHelpers";
import { saveScenario } from "@/services/scenario.service";
import type { Schedule } from "@/types";
import { prepareScenarioWindow, scenarioWindowUrl } from "./helpers/scenarioWindow";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

interface Options {
  year: number;
  month: number;
  scopeClientIds: string[];
  originalSchedules: Schedule[];
  holidaySet: Set<string>;
  onClose: () => void;
}

export function useAutoRosterScenario({ year, month, scopeClientIds, originalSchedules, holidaySet, onClose }: Options) {
  const [applying, setApplying] = useState(false);
  const createScenario = useCallback(async (name: string, snapshot: Schedule[]) => {
    if (scopeClientIds.length === 0) { toast.error("먼저 대상자를 선택해주세요."); return; }
    const popup = prepareScenarioWindow();
    setApplying(true);
    try {
      const prefix = `${year}-${pad2(month)}-`;
      const inScope = (s: Schedule) => s.date.startsWith(prefix) && scopeClientIds.includes(s.clientId) && !s.isPublicHolidaySession;
      const id = await saveScenario({
        name, year, month,
        snapshot: recomputeScenarioSnapshot([
          ...originalSchedules.filter((s) => !inScope(s) && !s.isPublicHolidaySession),
          ...snapshot.filter(inScope),
        ], holidaySet).filter(inScope),
        scopeClientIds: [...new Set(scopeClientIds)],
        baseline: originalSchedules.filter(inScope).map(toScenarioBaselineItem),
      });
      if (popup) {
        popup.location.href = scenarioWindowUrl(id, `${prefix}01`, scopeClientIds);
        toast.success("시나리오를 만들었습니다. 새 창에서 검토한 뒤 반영해주세요.");
      } else {
        toast.error("시나리오는 저장됐지만 새 창이 차단되었습니다. 시나리오 목록에서 ‘열기’를 눌러주세요.");
      }
      onClose();
      return id;
    } catch (error) {
      popup?.close();
      toast.error(apiErrorText(error, "시나리오를 만들지 못했습니다."));
    } finally {
      setApplying(false);
    }
  }, [year, month, scopeClientIds, originalSchedules, holidaySet, onClose]);
  return { applying, createScenario };
}
