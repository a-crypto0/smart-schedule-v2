// src/features/calendar/modals/useScheduleCalcPreview.ts
// 근무 창의 실시간 계산 미리보기(실근무·가산) — 받아 둔 이번 달 근무로만 계산한다(읽기 없음).
// 활동지원·자부담은 같은 근무자·같은 날짜의 가산 일 4h 캡 공유(활동지원 우선)까지 반영하고, 그 값을 저장에도 싣는다
// (서버는 다시 계산한다). ScheduleModal 안에 있던 것을 옮겼다(동작 불변, A5-052).
"use client";
import { useMemo } from "react";
import { canEditScheduling } from "@/domain/access/roles";
import { applyTypeADayBonusContext } from "@/domain/schedule/typeABonusAllocation";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { calcWork, type WorkCalcResult } from "@/domain/schedule/workCalculation";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import type { AppUser, Client, Schedule } from "@/types";
import type { ScheduleFormState } from "@/features/calendar/modals/ScheduleForm";

interface Params {
  user: AppUser | null;
  form: ScheduleFormState;
  /** 수정 중인 근무(추가면 null) — 캡 계산에서 자신을 빼고, 읽기만 하는 사람의 자정 분할 출처가 된다. */
  editing: Schedule | null;
  clients: Client[];
  holidays: Set<string>;
  /** 달력이 받아 둔 이번 달 근무(선택한 대상자 것뿐) */
  allMonthSchedules: Schedule[];
}

export interface ScheduleCalcPreview {
  calcResult: WorkCalcResult | null;
  /** 같은 날 다른 근무 때문에 가산이 깎였는가 — 창이 이유를 알린다. */
  dayCapApplied: boolean;
}

export function useScheduleCalcPreview({ user, form, editing, clients, holidays, allMonthSchedules }: Params): ScheduleCalcPreview {
  // 자정 분할 설정의 출처 — 편집하는 사람(admin·staff)은 저장하면 서버가 대상자 문서의 **현재** 설정으로
  // 다시 계산하므로 대상자 값을 쓴다. 편집 권한이 없는 사람(지원인력·주거코치)은 저장된 근무를 읽기만 하는데,
  // 그들이 받는 대상자(요약 `/api/clients/mine`·검색 결과)에는 이 설정이 없어(B5-011) 늘 '분할 안 함'으로
  // 계산돼 카드·저장된 가산과 어긋났다. 그래서 서버가 저장 때 근무 문서에 복사해 둔 값을 쓴다.
  const canEdit = canEditScheduling(user);
  const storedSplitBonusAtMidnight = editing?.splitBonusAtMidnight === true;
  const editingId = editing?.id;

  const preview = useMemo(() => {
    if (!form.date) return null;
    const splitBonusAtMidnight = canEdit
      ? clients.find((c) => c.id === form.clientId)?.splitBonusAtMidnight ?? false
      : storedSplitBonusAtMidnight;
    const base = calcWork(
      { date: form.date, startTime: form.startTime, endTime: form.endTime,
        service: form.service, isOvernightEnd: form.isOvernightEnd, splitBonusAtMidnight },
      holidays,
    );
    // 공백(미배정)은 근무자 기준 가산 4h 캡 공유 대상이 아니므로 단건 계산만 표시한다.
    if (!isTypeABonusService(form.service) || !form.workerId || isVacantWorkerId(form.workerId)) {
      return { result: base, dayCapApplied: false };
    }
    const sameDaySchedules = allMonthSchedules.filter((s) =>
      s.workerId === form.workerId &&
      s.date === form.date &&
      isTypeABonusService(s.service) &&
      s.id !== editingId,
    );
    if (sameDaySchedules.length === 0) return { result: base, dayCapApplied: false };
    const result = applyTypeADayBonusContext(
      base,
      { id: editingId, workerId: form.workerId, date: form.date,
        startTime: form.startTime, endTime: form.endTime,
        isOvernightEnd: form.isOvernightEnd, service: form.service, splitBonusAtMidnight },
      sameDaySchedules,
      holidays,
    );
    return { result, dayCapApplied: result.bonusMinutes < base.bonusMinutes };
  }, [form.date, form.startTime, form.endTime, form.service, form.isOvernightEnd, form.workerId,
      form.clientId, clients, canEdit, storedSplitBonusAtMidnight, editingId, allMonthSchedules, holidays]);

  return { calcResult: preview?.result ?? null, dayCapApplied: preview?.dayCapApplied ?? false };
}
