// src/features/calendar/modals/useWorkerSuggestion.ts
// 근무 창의 '자동 추천' — 후보 인력(대상자 담당, 이름순) 전원의 그날 근무를 읽어 가능 여부 + 당일 부하로 줄 세우고
// 첫 가능 인력을 고른다(`suggestWorkers`). 배정 조건(날짜·대상자·서비스·시간·익일 종료)이 바뀌면 지난 추천은 지운다 —
// 인력만 바꾸면 남는다. ScheduleModal 안에 있던 것을 옮겼다(동작 불변, A5-052).
"use client";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { suggestWorkers, type WorkerSuggestion } from "@/domain/schedule/workerSuggestion";
import type { ScheduleEditorApi } from "@/services/schedule.service";
import type { Worker } from "@/types";
import type { ScheduleFormState } from "@/features/calendar/modals/ScheduleForm";

interface Params {
  api: ScheduleEditorApi;
  form: ScheduleFormState;
  /** 수정 중인 근무 id — 자신은 겹침·부하에서 뺀다. */
  editingId: string | undefined;
  /** 근무 창이 보여 주는 지원인력 목록(대상자 담당, 이름순) — 이 순서로 읽는다. */
  candidates: Worker[];
  /** 고른 인력을 칸에 넣는다. */
  onPick: (workerId: string) => void;
}

export function useWorkerSuggestion({ api, form, editingId, candidates, onPick }: Params) {
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<WorkerSuggestion[] | null>(null);

  // 배정 조건이 바뀌면 이전 추천 결과는 무효화
  useEffect(() => {
    setSuggestions(null);
  }, [form.date, form.clientId, form.service, form.startTime, form.endTime, form.isOvernightEnd]);

  const suggest = async () => {
    if (suggesting) return;
    if (!form.clientId) { toast.error("대상자를 먼저 선택해주세요."); return; }
    if (candidates.length === 0) { toast.error("배정 가능한 지원인력이 없습니다."); return; }
    if (!form.isOvernightEnd && form.startTime >= form.endTime) {
      toast.error("종료 시간은 시작 시간보다 이후여야 합니다.");
      return;
    }
    setSuggesting(true);
    try {
      // 추천은 후보 인력 전원의 당일 부하를 본다 — 그 인력들과 대상자 축만 읽는다.
      const daySchedules = await api.fetchSchedulesForMutationScope({
        date: form.date,
        clientId: form.clientId,
        workerIds: candidates.map((w) => w.id),
      });
      const ranked = suggestWorkers(candidates, daySchedules, {
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        isOvernightEnd: form.isOvernightEnd,
        clientId: form.clientId,
        service: form.service,
        excludeScheduleId: editingId,
      });
      setSuggestions(ranked);
      const best = ranked.find((r) => r.available);
      if (best) {
        onPick(best.worker.id);
        toast.success(`추천: ${best.worker.name} (당일 ${best.dailyHours.toFixed(1)}h 배정)`);
      } else {
        toast("해당 시간에 배정 가능한 지원인력이 없습니다.", { icon: "⚠️" });
      }
    } catch {
      toast.error("추천 계산 중 오류가 발생했습니다.");
    } finally {
      setSuggesting(false);
    }
  };

  return { suggestions, suggesting, suggest };
}
