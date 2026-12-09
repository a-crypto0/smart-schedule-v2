// src/features/calendar/modals/useScheduleForm.ts
// 근무 창의 입력·오류 상태 — 창을 열 때(state가 바뀔 때) 근무 문서나 추가 기본값으로 채우고 오류를 지운다.
// 칸을 고치기 시작하면 그 칸의 오류와 창 전체 오류를 지운다. 검증 실패는 토스트 대신 칸 옆에 고정 표시한다 —
// 놓쳐도 다시 읽을 수 있게. ScheduleModal 안에 있던 것을 옮겼다(동작 불변, A5-052).
"use client";
import { useEffect, useState } from "react";
import type { ScheduleModalState } from "@/types";
import type { ScheduleFormErrors, ScheduleFormState } from "@/features/calendar/modals/ScheduleForm";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";

/** 추가 창의 기본값(첫 서비스·09:00~12:00·인력 미선택). 첫 그림도 이 값이고, 여는 효과가 state로 채운다. */
const BLANK_FORM: ScheduleFormState = {
  date: "", clientId: "", service: SERVICE_NAMES[0], workerId: "",
  startTime: "09:00", endTime: "12:00", isOvernightEnd: false, pairSupport: false, note: "",
};

/** 칸 → 그 칸 옆에 붙는 오류. 목록에 없는 칸(날짜·서비스·메모·2인 지원)은 창 전체 오류만 지운다. */
const ERROR_KEY_BY_FIELD: Partial<Record<keyof ScheduleFormState, "client" | "worker" | "time">> = {
  clientId: "client", workerId: "worker",
  startTime: "time", endTime: "time", isOvernightEnd: "time",
};

function formFromState(state: ScheduleModalState): ScheduleFormState {
  if (state.data) {
    return {
      date: state.data.date ?? state.date ?? "",
      clientId: state.data.clientId,
      service: state.data.service,
      workerId: state.data.workerId,
      startTime: state.data.startTime,
      endTime: state.data.endTime,
      isOvernightEnd: state.data.isOvernightEnd ?? false,
      pairSupport: state.data.pairSupport ?? false,
      note: state.data.note ?? "",
    };
  }
  // 달력에서 대상자 1명을 선택한 상태로 추가하면 그 대상자를 미리 채운다.
  // (추가 모달은 canWriteSelectedClient일 때만 열리므로 프리셋은 항상 담당/선택 가능한 대상자다)
  return { ...BLANK_FORM, date: state.date ?? "", clientId: state.presetClientId ?? "" };
}

export function useScheduleForm(state: ScheduleModalState) {
  const [errors, setErrors] = useState<ScheduleFormErrors>({});
  const [form, setForm] = useState<ScheduleFormState>(BLANK_FORM);

  useEffect(() => {
    setErrors({});
    setForm(formFromState(state));
  }, [state]);

  /** 칸을 고친다 — 그 칸의 오류와 창 전체 오류를 함께 지운다. */
  const setField = (key: keyof ScheduleFormState, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      const fieldKey = ERROR_KEY_BY_FIELD[key];
      if (!current.form && !current[fieldKey ?? "form"]) return current;
      const next = { ...current, form: undefined };
      if (fieldKey) next[fieldKey] = undefined;
      return next;
    });
  };

  /** 자동 추천이 고른 인력 — 칸을 고칠 때와 달리 남아 있던 오류는 지우지 않는다(지금 동작 — 특성 테스트가 고정). */
  const pickWorker = (workerId: string) => setForm((current) => ({ ...current, workerId }));

  return { form, errors, setErrors, setField, pickWorker };
}
