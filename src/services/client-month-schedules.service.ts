// src/services/client-month-schedules.service.ts
// 고른 대상자의 월 근무 — **바뀐 것만 받는다.**
//
//   신호(실시간, 대상자당 1건) ─┐
//                               ├─ 도장 비교 → 다른 대상자만 /api/schedules/by-clients
//   브라우저 캐시(대상자-월) ───┘                 (30명 단위로 나눠 요청)
//
// - 신호 문서의 월별 카운터로 "보고 있는 달(과 앞뒤 달)이 바뀌었는지"를 안다
//   (`domain/schedule/clientMonthSignal.ts`). 다른 달 저장, 창 전환, 탭 복귀, 새로고침은 요청 0이다.
// - 받은 결과는 대상자-월 단위로 브라우저에 남긴다(`client-month-cache.ts`). 같은 달을 다시 열면
//   신호만 확인하고 그린다.
// - 예전에는 신호가 1명을 가리켜도, 창에 포커스만 돌아와도 고른 대상자 **전원**을 다시 받았다
//   (사회복지사 15명 기준 1회 76건, 탭 복귀는 2회). 그 증폭이 읽기 한도 초과의 큰 몫이었다.
// - 주거코치는 신호를 읽을 수 없다(대상자 명단 열거 차단) — 진입 때 받고, 화면에 돌아왔을 때
//   5분이 지났으면 다시 받는다.
import { collection, onSnapshot, orderBy, query, where, type Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { hasAnyRole } from "@/domain/access/roles";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/shared/batchLimits";
import {
  chunkClientRequest,
  signalStamp,
  staleClientIds,
  type ScheduleSignal,
} from "@/domain/schedule/clientMonthSignal";
import type { AppUser, Schedule } from "@/types";
import { getRequiredIdToken } from "./api-client";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import { nextDate, previousDate, sortSchedules } from "./schedule-queries.service";
import { forgetCachedClient, readCachedClientMonths, writeCachedClientMonth } from "./client-month-cache";

/** 신호를 못 듣는 경우(주거코치·신호 구독 실패)의 재확인 간격. */
export const NO_SIGNAL_REFRESH_MS = 5 * 60 * 1000;

/**
 * 라이브 dirty 신호(`scheduleVersions`)를 읽을 수 있는 역할인지.
 * rules와 같은 범위여야 한다 — 주거코치·지원인력은 대상자 명단 열거를 막기 위해 제외한다.
 */
export function canReadScheduleVersions(user: AppUser): boolean {
  return hasAnyRole(user, ["admin", "staff"]);
}

/** 고른 대상자의 근무 원본을 직접 구독한다 — API 장애 때의 폴백과 짧은 기간 조회에 쓴다. */
export function subscribeSchedulesForClients(
  startDate: string,
  endDate: string,
  clientIds: string[],
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }
  const state = new Map<number, Schedule[]>();
  const unsubs = chunkForInQuery(clientIds).map((ids, index) => {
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
    }, (err) => {
      notifySubscriptionError("subscribeSchedules", err);
      onError?.(err);
    });
  });
  return () => unsubs.forEach((unsub) => unsub());
}

interface ByClientsBody {
  schedules?: Schedule[];
  /** 서버가 이 사용자에게 허락한 대상자. 없으면(예전 응답) 요청한 전원으로 본다. */
  clientIds?: string[];
}

async function fetchClientMonths(year: number, month: number, clientIds: string[]): Promise<ByClientsBody[]> {
  const token = await getRequiredIdToken();
  return Promise.all(chunkClientRequest(clientIds).map(async (chunk) => {
    const params = new URLSearchParams({ year: String(year), month: String(month), clientIds: chunk.join(",") });
    const response = await fetch(`/api/schedules/by-clients?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`by-clients-${response.status}`);
    const body = (await response.json()) as ByClientsBody;
    return { schedules: (body.schedules ?? []).map(withTextFields), clientIds: body.clientIds ?? chunk };
  }));
}

/**
 * 주거코치 응답에는 메모·대상자 이름이 없다(서버가 뺀다 — `by-clients.ts`). 화면 코드는 둘을 늘 문자열로
 * 다루므로 빈 문자열로 채운다. 이름은 달력이 검색으로 연 대상자의 이름으로 다시 덮는다
 * (`withCurrentClientNames` — 빈 이름은 "바뀐 이름"으로 보고 바꾼다).
 */
function withTextFields(schedule: Schedule): Schedule {
  if (typeof schedule.clientName === "string" && typeof schedule.note === "string") return schedule;
  return { ...schedule, clientName: schedule.clientName ?? "", note: schedule.note ?? "" };
}

/**
 * `onError`는 서버 요청과 그 폴백(원본 구독)이 **모두** 실패했을 때만 부른다 — 화면이 로딩을 풀게.
 */
export function subscribeClientMonthSchedules(
  year: number,
  month: number,
  clientIds: string[],
  user: AppUser,
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }

  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const { from, to } = getMonthRange(year, month);
  const canSignal = canReadScheduleVersions(user);
  const signalChunks = canSignal ? chunkForInQuery(clientIds) : [];

  /** 지금 들고 있는 대상자별 결과와 그 도장 */
  const held = new Map<string, { stamp: string; schedules: Schedule[] }>();
  const signals = new Map<string, ScheduleSignal>();
  const deliveredChunks = new Set<number>();
  /** 신호를 못 듣는 대상자(주거코치 전원, 신호 구독이 실패한 청크) */
  const withoutSignal = new Set<string>(canSignal ? [] : clientIds);
  /** 신호 없는 대상자의 도장 — 재확인할 때마다 올려 "다시 받아야 함"으로 만든다. */
  let refreshToken = 0;
  let cacheLoaded = !canSignal;
  let cancelled = false;
  let inFlight = false;
  let pending = false;
  let lastFailed = false;
  let lastSuccessAt = 0;
  let fallback: Unsubscribe | null = null;

  const currentStamp = (clientId: string) => (withoutSignal.has(clientId)
    ? `nosignal:${refreshToken}`
    : signalStamp(signals.get(clientId), year, month));

  const stopFallback = () => { fallback?.(); fallback = null; };
  const startFallback = () => {
    // ⚠️ 폴백은 **고른 대상자 범위 그대로**이고 서버 상한(30명) 이하일 때만이다. 그 이상을 원본으로
    // 구독하면 장애와 읽기 폭증이 겹친다(전체 선택 100명 ≈ 6,500건).
    if (clientIds.length > BY_CLIENTS_MAX_PER_REQUEST) {
      cb(sortSchedules([...held.values()].flatMap((entry) => entry.schedules)));
      return;
    }
    fallback ??= subscribeSchedulesForClients(previousDate(from), nextDate(to), clientIds, cb, onError);
  };

  const emit = () => {
    if (cancelled || fallback || !clientIds.every((id) => held.has(id))) return;
    cb(sortSchedules(clientIds.flatMap((id) => held.get(id)!.schedules)));
  };

  const load = async (ids: string[]) => {
    if (inFlight) { pending = true; return; }
    inFlight = true;
    // 요청 **직전**의 도장을 기록한다. 서버 결과는 이보다 새로울 수는 있어도 낡을 수는 없다
    // (신호와 서버 게이트가 같은 transaction에서 오른다) — 최악이면 한 번 더 받는다.
    const stamps = new Map(ids.map((id) => [id, currentStamp(id)]));
    try {
      const bodies = await fetchClientMonths(year, month, ids);
      if (cancelled) return;
      const allowed = new Set(bodies.flatMap((body) => body.clientIds ?? []));
      const byClient = new Map<string, Schedule[]>();
      for (const schedule of bodies.flatMap((body) => body.schedules ?? [])) {
        byClient.set(schedule.clientId, [...(byClient.get(schedule.clientId) ?? []), schedule]);
      }
      for (const id of ids) {
        const entry = { stamp: stamps.get(id)!, schedules: allowed.has(id) ? byClient.get(id) ?? [] : [] };
        held.set(id, entry);
        if (!canSignal) continue;
        // 권한 밖이 된 대상자(담당 해제 등)는 저장하지 않고 남은 항목도 지운다.
        if (allowed.has(id)) void writeCachedClientMonth(user.uid, id, monthKey, entry);
        else void forgetCachedClient(user.uid, id);
      }
      lastFailed = false;
      lastSuccessAt = Date.now();
      stopFallback();
      emit();
    } catch (error) {
      if (cancelled) return;
      lastFailed = true;
      // 조용히 비우면 "근무가 없는 것"처럼 보인다 — 알리고 같은 범위의 원본 구독으로 되돌린다.
      notifySubscriptionError("subscribeClientMonthSchedules", error);
      startFallback();
    } finally {
      inFlight = false;
      // 실패 직후에는 곧장 다시 부르지 않는다(장애 중 재시도 폭주 방지) — 새 신호나 화면 복귀가 깨운다.
      if (!cancelled && pending) { pending = false; reconcile(); }
    }
  };

  /** 도장이 다른 대상자만 받는다. 모두 같으면 들고 있는 결과로 그린다. */
  function reconcile() {
    if (cancelled || !cacheLoaded || deliveredChunks.size < signalChunks.length) return;
    const stale = staleClientIds(clientIds, currentStamp, (id) => held.get(id)?.stamp);
    if (stale.length === 0) emit();
    else void load(stale);
  }

  // 신호: 대상자 10명씩(rules의 get() 예산). 스냅샷은 그 청크의 결과 전체다.
  const unsubs: Unsubscribe[] = signalChunks.map((chunk, index) => onSnapshot(
    query(collection(db, COLLECTIONS.SCHEDULE_VERSIONS), where("clientId", "in", chunk)),
    (snap) => {
      chunk.forEach((id) => signals.delete(id));
      snap.docs.forEach((doc) => {
        const data = doc.data() as ScheduleSignal & { clientId?: string };
        signals.set(data.clientId ?? doc.id, data);
      });
      deliveredChunks.add(index);
      reconcile();
    },
    (err) => {
      // 신호가 막히면(rules 미배포 등) 그 대상자들은 신호 없는 쪽으로 돌린다.
      notifySubscriptionError("subscribeScheduleVersions", err);
      chunk.forEach((id) => withoutSignal.add(id));
      deliveredChunks.add(index);
      reconcile();
    },
  ));

  if (canSignal) {
    void readCachedClientMonths(user.uid, monthKey, clientIds).then((entries) => {
      if (cancelled) return;
      entries.forEach((entry, id) => { if (!held.has(id)) held.set(id, entry); });
      cacheLoaded = true;
      reconcile();
    });
  } else {
    reconcile();
  }

  // 창 포커스·탭 복귀로는 다시 받지 않는다 — 신호가 재연결되면 바뀐 것을 스스로 보낸다.
  // 남기는 것은 ① 마지막 요청이 실패했을 때의 재시도, ② 신호 없는 대상자의 5분 간격 재확인뿐이다.
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    if (withoutSignal.size > 0 && Date.now() - lastSuccessAt >= NO_SIGNAL_REFRESH_MS) refreshToken += 1;
    else if (!lastFailed) return;
    reconcile();
  };
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    cancelled = true;
    unsubs.forEach((unsub) => unsub());
    stopFallback();
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** 시작~끝 날짜가 걸치는 (연, 월) 목록. */
function monthsBetween(startDate: string, endDate: string): Array<{ year: number; month: number }> {
  const months: Array<{ year: number; month: number }> = [];
  let year = Number(startDate.slice(0, 4));
  let month = Number(startDate.slice(5, 7));
  const endKey = endDate.slice(0, 7);
  for (;;) {
    months.push({ year, month });
    if (`${year}-${String(month).padStart(2, "0")}` >= endKey || months.length > 24) break;
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return months;
}

/**
 * 고른 대상자의 **날짜 범위** 근무 — 대상자-월 캐시를 걸치는 달마다 쓰고 범위로 자른다.
 * 사회복지사 홈(오늘~7일)이 쓴다. 달력과 같은 캐시 항목이라 홈 ↔ 달력 이동은 요청 0이다.
 */
export function subscribeClientRangeSchedules(
  startDate: string,
  endDate: string,
  clientIds: string[],
  user: AppUser,
  cb: (schedules: Schedule[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  if (clientIds.length === 0) {
    cb([]);
    return () => {};
  }
  const months = monthsBetween(startDate, endDate);
  const parts = new Map<string, Schedule[]>();
  const unsubs = months.map(({ year, month }) => subscribeClientMonthSchedules(year, month, clientIds, user, (rows) => {
    parts.set(`${year}-${month}`, rows);
    if (parts.size < months.length) return;
    // 월 결과에는 앞뒤 1일(자정 넘김 문맥)이 들어 있어 두 달이 겹칠 수 있다 — id로 합친다.
    const byId = new Map<string, Schedule>();
    for (const schedule of [...parts.values()].flat()) {
      if (schedule.date >= startDate && schedule.date <= endDate) byId.set(schedule.id, schedule);
    }
    cb(sortSchedules([...byId.values()]));
  }, onError));
  return () => unsubs.forEach((unsub) => unsub());
}
