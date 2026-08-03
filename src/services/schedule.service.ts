// src/services/schedule.service.ts
import {
  collection,
  onSnapshot, getDocs, query, where, orderBy, Unsubscribe,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { hasRole, isCenterViewer } from "@/domain/access/roles";
import type { AppUser, Schedule, ScheduleWriteInput } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { invalidateHistoricalScheduleCache } from "@/utils/scheduleHistoryCache";

/** 본인 근무만 볼 수 있는 순수 지원인력인지 (겸직으로 상급 뷰어 권한이 있으면 false) */
function isWorkerScoped(user: AppUser): boolean {
  return hasRole(user, "worker") && !isCenterViewer(user);
}

const IN_QUERY_CHUNK_SIZE = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function sortSchedules(schedules: Schedule[]): Schedule[] {
  return [...schedules].sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
  });
}

function previousDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day - 1));
  return value.toISOString().slice(0, 10);
}

function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + 1));
  return value.toISOString().slice(0, 10);
}

export async function fetchSchedulesForMutationDate(date: string): Promise<Schedule[]> {
  return fetchSchedulesByDateRange(previousDate(date), nextDate(date));
}

export async function fetchSchedulesForYearValidation(year: number): Promise<Schedule[]> {
  return fetchSchedulesByDateRange(`${year - 1}-12-31`, `${year}-12-31`);
}

function subscribeSchedulesForClients(
  startDate: string,
  endDate: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Schedule[]>();
  const unsubs = chunk(clientIds, IN_QUERY_CHUNK_SIZE).map((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
      orderBy("startTime"),
    );
    return onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
      cb(sortSchedules([...state.values()].flat()));
    }, (err) => notifySubscriptionError("subscribeSchedules", err));
  });
  return () => unsubs.forEach((unsub) => unsub());
}

function subscribeSchedulesForWorker(
  startDate: string,
  endDate: string,
  workerId: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const state = new Map<number, Schedule[]>();
  const unsubs = chunk(clientIds, IN_QUERY_CHUNK_SIZE).map((ids, index) => {
    const q = query(
      collection(db, COLLECTIONS.SCHEDULES),
      where("workerId", "==", workerId),
      where("clientId", "in", ids),
      where("date", ">=", startDate),
      where("date", "<=", endDate),
      orderBy("date"),
      orderBy("startTime"),
    );
    return onSnapshot(q, (snap) => {
      state.set(index, snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
      cb(sortSchedules([...state.values()].flat()));
    }, (err) => notifySubscriptionError("subscribeSchedules", err));
  });
  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeSchedulesByMonthForUser(
  year: number,
  month: number,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  const { from, to } = getMonthRange(year, month);
  const fromWithOvernight = previousDate(from);
  const toWithOvernight = nextDate(to);
  if (isWorkerScoped(user)) {
    return subscribeSchedulesForWorker(fromWithOvernight, toWithOvernight, user.uid, clientScope ?? [], cb);
  }
  if (clientScope !== null) return subscribeSchedulesForClients(fromWithOvernight, toWithOvernight, clientScope, cb);
  return subscribeSchedulesByDateRange(fromWithOvernight, toWithOvernight, cb);
}

export function subscribeSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  if (!user) {
    cb([]);
    return () => {};
  }
  if (isWorkerScoped(user)) {
    return subscribeSchedulesForWorker(startDate, endDate, user.uid, clientScope ?? [], cb);
  }
  if (clientScope !== null) return subscribeSchedulesForClients(startDate, endDate, clientScope, cb);
  return subscribeSchedulesByDateRange(startDate, endDate, cb);
}

export function subscribeSchedulesByDateRange(
  startDate: string,
  endDate: string,
  cb: (schedules: Schedule[]) => void
): Unsubscribe {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date"),
    orderBy("startTime")
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule)));
  }, (err) => notifySubscriptionError("subscribeSchedulesByDateRange", err));
}

export async function saveSchedule(
  data: Omit<ScheduleWriteInput, "id">,
  id?: string
): Promise<void> {
  await saveSchedulesBatch([{ ...data, ...(id && { id }) }]);
}

/**
 * 근무 편집기가 소비하는 쓰기/검증 조회 인터페이스. 기본은 실제 서버 경로(liveScheduleEditorApi)이며,
 * 시나리오 모드에서는 스냅샷 기반 구현으로 주입 교체한다(ScheduleModal·useCalendarDrag 공용).
 */
// 최소 쓰기 계약(ScheduleWriteInput) + 시나리오 편집기가 활용할 수 있는 선택적 비정규화 필드.
// 모달은 전부 채워 보내고 드래그는 최소 필드만 보낸다(서버 경로는 비정규화 필드를 무시하고 재산출).
export type ScheduleEditorSaveInput = Omit<ScheduleWriteInput, "id"> & {
  clientName?: string;
  workerName?: string;
  hours?: number;
  bonusHours?: number;
  hasWarning?: boolean;
  splitBonusAtMidnight?: boolean;
  createdBy?: string;
  updatedBy?: string;
};
export interface ScheduleEditorApi {
  saveSchedule: (data: ScheduleEditorSaveInput, id?: string) => Promise<void>;
  deleteSchedule: (id: string) => Promise<void>;
  fetchSchedulesForMutationDate: (date: string) => Promise<Schedule[]>;
  fetchSchedulesForYearValidation: (year: number) => Promise<Schedule[]>;
}
export const liveScheduleEditorApi: ScheduleEditorApi = {
  saveSchedule: (data, id) => saveSchedule(data, id),
  deleteSchedule: (id) => deleteSchedule(id),
  fetchSchedulesForMutationDate,
  fetchSchedulesForYearValidation,
};

// 서버(/api/schedules validateInput)와 같은 쓰기 계약(ScheduleWriteInput)을 공유한다.
// 초과 필드(clientName·hours 등)는 서버가 무시하고 재산출한다.
export async function saveSchedulesBatch(items: ScheduleWriteInput[]): Promise<void> {
  const token = await getRequiredIdToken();
  for (let i = 0; i < items.length; i += 200) {
    const response = await fetch("/api/schedules", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save schedules");
    }
    invalidateHistoricalScheduleCache();
  }
}

export async function deleteSchedule(id: string): Promise<void> {
  await deleteSchedulesBatch([id]);
}

export async function deleteSchedulesBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/schedules", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete schedules");
    }
    invalidateHistoricalScheduleCache();
  }
}

/** 날짜 범위 일회성 조회 — 이월 계산용 */
export async function fetchSchedulesByDateRange(
  startDate: string,
  endDate: string,
): Promise<Schedule[]> {
  const q = query(
    collection(db, COLLECTIONS.SCHEDULES),
    where("date", ">=", startDate),
    where("date", "<=", endDate),
    orderBy("date"),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
}

export async function fetchSchedulesByDateRangeForUser(
  startDate: string,
  endDate: string,
  user: AppUser | null,
  clientScope: string[] | null,
): Promise<Schedule[]> {
  if (!user) return [];
  if (isWorkerScoped(user)) {
    if (!clientScope || clientScope.length === 0) return [];
    const pages = await Promise.all(chunk(clientScope, IN_QUERY_CHUNK_SIZE).map(async (ids) => {
      const q = query(
        collection(db, COLLECTIONS.SCHEDULES),
        where("workerId", "==", user.uid),
        where("clientId", "in", ids),
        where("date", ">=", startDate),
        where("date", "<=", endDate),
        orderBy("date"),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
    }));
    return sortSchedules(pages.flat());
  }
  if (clientScope !== null) {
    const pages = await Promise.all(chunk(clientScope, IN_QUERY_CHUNK_SIZE).map(async (ids) => {
      if (ids.length === 0) return [];
      const q = query(
        collection(db, COLLECTIONS.SCHEDULES),
        where("clientId", "in", ids),
        where("date", ">=", startDate),
        where("date", "<=", endDate),
        orderBy("date"),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Schedule));
    }));
    return sortSchedules(pages.flat());
  }
  return fetchSchedulesByDateRange(startDate, endDate);
}
