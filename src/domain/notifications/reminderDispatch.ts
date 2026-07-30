// src/domain/notifications/reminderDispatch.ts
// 근무/할일 리마인더 발송 대상 선정 순수 로직 (프레임워크·Firebase 무관).
// 앱은 날짜("YYYY-MM-DD")·시간("HH:mm")을 한국시(KST) 로컬로 취급한다.
// 한국은 서머타임이 없으므로 고정 +9시간 오프셋으로 epoch를 계산한다.

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** "YYYY-MM-DD" + "HH:mm"(KST 로컬)을 epoch(ms)로 변환. */
export function kstDateTimeToMs(date: string, time: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) - KST_OFFSET_MS;
}

/** epoch(ms)를 KST 기준 "YYYY-MM-DD"로 반환(디스패치 쿼리 날짜 산정용). */
export function kstDateOf(nowMs: number): string {
  return new Date(nowMs + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 발송 후에도 놓친 이벤트를 재시도하지 않도록 하는 유예(시작 후 이 시간이 지나면 발송 안 함). */
export const REMINDER_GRACE_MS = 5 * 60 * 1000;

export type ReminderType = "shift" | "todo";

/** 발송 후보 — 이벤트 1건 × 수신자 1명. */
export interface ReminderCandidate {
  /** 멱등 발송 키(문서 id). 예: "shift:<scheduleId>:<uid>". */
  dispatchKey: string;
  type: ReminderType;
  eventId: string;
  uid: string;
  /** 이벤트 시작 시각(KST epoch ms). */
  startMs: number;
  title: string;
  body: string;
  /** 클릭 시 이동 경로. */
  url: string;
  /** 수신자의 리마인더 lead time(분). */
  leadMinutes: number;
  /** 수신자가 이 유형 리마인더를 켰는지. */
  enabled: boolean;
}

/**
 * 지금(nowMs) 발송해야 할 후보만 선별한다.
 * 조건: 수신 설정 on + `start - lead <= now < start + grace`.
 * 멱등성(이미 보냄)은 저장 계층(문서 create-if-absent)에서 처리하므로 여기서는 다루지 않는다.
 */
export function selectDueReminders(candidates: ReminderCandidate[], nowMs: number): ReminderCandidate[] {
  return candidates.filter((c) => {
    if (!c.enabled) return false;
    const fireAt = c.startMs - c.leadMinutes * 60 * 1000;
    return nowMs >= fireAt && nowMs < c.startMs + REMINDER_GRACE_MS;
  });
}
