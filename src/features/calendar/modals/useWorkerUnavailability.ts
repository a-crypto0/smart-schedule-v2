// src/features/calendar/modals/useWorkerUnavailability.ts
// 근무 창의 근무 불가 알림 — 고른 인력이 그날(자정 넘김이면 다음 날까지) 근무 불가로 표시돼 있거나 상시 근무 가능 시간 밖이면
// 겹치는 블록(사유 포함)을 돌려준다. 저장은 막지 않는다(설계 D4-07 다음 작업 — 근무 불가는 알림이고 저장 판정이 아니다).
// 근무 불가는 관리자·사회복지사만 받는 API라(B5-022) 그 밖의 역할·공백 근무·시각이 덜 적힌 칸에서는 부르지 않는다.
// 받기에 실패하면 아무것도 보이지 않는다. 달마다 탭 메모리 10분(`peekWorkerAvailability`)이라 창을 열 때마다 읽지 않는다.
"use client";
import { useEffect, useMemo, useState } from "react";
import { canEditScheduling } from "@/domain/access/roles";
import {
  findWorkerAvailabilityConflict,
  isValidTimeString,
  type WorkerAvailabilityConflict,
} from "@/domain/availability/availability";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { occupiedDates } from "@/domain/shared/dateHelpers";
import { peekWorkerAvailability } from "@/services/worker-availability.service";
import type { AppUser, UnavailableBlock, WeeklyWindows } from "@/types";
import type { ScheduleFormState } from "@/features/calendar/modals/ScheduleForm";

interface WorkerMonths {
  workerId: string;
  /** 근무가 걸친 달들(`YYYY-MM`)의 그 인력 블록을 합친 것. */
  blocks: UnavailableBlock[];
  weekly: WeeklyWindows | undefined;
}

type Form = Pick<ScheduleFormState, "date" | "workerId" | "startTime" | "endTime" | "isOvernightEnd">;

export function useWorkerUnavailability(
  user: AppUser | null,
  form: Form,
  isOpen: boolean,
): WorkerAvailabilityConflict | null {
  const [loaded, setLoaded] = useState<WorkerMonths | null>(null);
  const enabled = isOpen && canEditScheduling(user) && !!user?.uid && !!form.workerId && !isVacantWorkerId(form.workerId)
    && /^\d{4}-\d{2}-\d{2}$/.test(form.date);
  // 자정 넘김이면 다음 날의 달까지 — 말일 밤 근무의 새벽은 다음 달 문서에 있다.
  const monthKeys = enabled
    ? [...new Set(occupiedDates(form).map((date) => date.slice(0, 7)))].join(",")
    : "";
  const uid = user?.uid ?? "";
  const workerId = form.workerId;

  useEffect(() => {
    if (!monthKeys) return;
    let cancelled = false;
    Promise.all(monthKeys.split(",").map((monthKey) => peekWorkerAvailability(uid, monthKey)))
      .then((snapshots) => {
        if (cancelled) return;
        setLoaded({
          workerId,
          blocks: snapshots.flatMap((snapshot) => snapshot.month?.byWorker?.[workerId] ?? []),
          weekly: snapshots[0]?.weeklyByWorker[workerId],
        });
      })
      .catch(() => {
        if (!cancelled) setLoaded(null);
      });
    return () => { cancelled = true; };
  }, [uid, workerId, monthKeys]);

  return useMemo(() => {
    if (!enabled || !loaded || loaded.workerId !== form.workerId) return null;
    if (!isValidTimeString(form.startTime) || !isValidTimeString(form.endTime)) return null;
    if (!form.isOvernightEnd && form.startTime >= form.endTime) return null;
    // 달을 바꾼 직후에는 옛 달의 블록이 남아 있지만 날짜가 달라 겹치지 않는다 — 새 달을 받으면 바뀐다.
    return findWorkerAvailabilityConflict(
      loaded.blocks, loaded.weekly, form.date, form.startTime, form.endTime, form.isOvernightEnd,
    );
  }, [enabled, loaded, form]);
}
