// src/features/settings/components/availability/useAvailabilityMonth.ts
// 근무 불가 화면의 데이터 — 인력 목록, 보는 달, 그 달 근무 불가 + 상시 가용성(GET 한 번), 저장.
// '이달 한눈에'와 '한 사람씩'이 같은 데이터를 나눠 쓴다 — 보기를 바꿔도 다시 읽지 않는다(설계 D4-07: 추가 읽기 없음).
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { subscribeWorkers } from "@/services/worker-directory.service";
import {
  clearMonthUnavailability,
  fetchWorkerAvailability,
  saveMonthUnavailability,
  saveWeeklyAvailability,
  unsetWeeklyAvailability,
} from "@/services/worker-availability.service";
import { findLongReasonBlocks, MAX_UNAVAILABLE_REASON_LENGTH } from "@/domain/availability/availability";
import { hasRole } from "@/domain/access/roles";
import { pad2 } from "@/domain/shared/dateHelpers";
import type { UnavailableBlock, WeeklyWindows, Worker } from "@/types";
import { blockKey, sortBlocks } from "@/domain/availability/unavailableBlocks";

const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);
/** 불러오기 전·실패의 빈 맵 — 렌더마다 새 객체면 보기들의 계산이 매번 다시 돈다. */
const NO_BLOCKS: Record<string, UnavailableBlock[]> = Object.freeze({}) as Record<string, UnavailableBlock[]>;

type LoadedMonth = { monthKey: string; byWorker: Record<string, UnavailableBlock[]> };

/** 보는 달의 근무 불가 + 상시 가용성을 GET 한 번으로 받는다. 늦게 온 옛 달 응답은 버린다. */
function useAvailabilityFetch(monthKey: string) {
  // ⚠️ 불러온 달을 데이터와 **한 덩어리로** 들고 있는다. 저장은 배열 전체 교체라
  // (`saveMonthUnavailability(workerId, monthKey, next)`) 화면의 배열과 `monthKey`가
  // 어긋나면 클릭 한 번이 다른 달의 근무 불가를 통째로 지운다. 둘을 묶어 두면 어긋난
  // 상태에서는 애초에 쓸 배열이 없다.
  const [loaded, setLoaded] = useState<LoadedMonth | null>(null);
  // 상시 가용성은 **월과 무관**하므로 달 단위 묶음에 넣지 않는다.
  const [weeklyByWorker, setWeeklyByWorker] = useState<Record<string, WeeklyWindows>>({});
  // 상시 가용성을 한 번이라도 서버에서 받았는가. 받기 전의 `{}`는 "아직 모름"인데 편집기는
  // 이것을 미설정("언제든 근무 가능")으로 그려, `{}`(모든 요일 불가)로 저장된 사람도 가능해
  // 보였고 그 위에서 고친 값이 모르는 저장값을 덮었다. 달을 넘길 때는 끄지 않는다 — 월과 무관하다.
  const [weeklyLoaded, setWeeklyLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  /** 불러오지 못한 달 — 날짜 칸을 막고 '다시 불러오기'를 보인다(A6-032). */
  const [failedMonthKey, setFailedMonthKey] = useState<string | null>(null);
  /** 마지막으로 보낸 조회의 번호 — 늦게 도착한 옛 달 응답을 버리는 데 쓴다. */
  const requestSeq = useRef(0);

  const reload = useCallback(async () => {
    // 달을 빠르게 넘기면 요청이 겹친다. 효과 안의 `active` 플래그로는 모자라다 —
    // `reload()`는 효과 밖('다시 불러오기')에서도 불린다. 일련번호로 **마지막 요청만** 반영한다.
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setLoading(true);
    setFailedMonthKey(null);
    try {
      const snapshot = await fetchWorkerAvailability(monthKey);
      if (seq !== requestSeq.current) return; // 늦게 도착한 옛 달 응답은 버린다
      setLoaded({ monthKey, byWorker: snapshot.month?.byWorker ?? {} });
      // 저장값 기준은 **언제나** 서버 값으로 맞춘다. 편집 중인 초안은 상시 가용성 구역이 지킨다.
      setWeeklyByWorker(snapshot.weeklyByWorker);
      setWeeklyLoaded(true);
    } catch (error) {
      if (seq !== requestSeq.current) return;
      setFailedMonthKey(monthKey);
      toast.error(errorText(error, "근무 불가를 불러오지 못했습니다."));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [monthKey]);

  useEffect(() => { void reload(); }, [reload]);

  /** 화면이 보고 있는 달의 데이터. 아직 못 불러왔거나 달이 어긋나면 `null`이다. */
  const fresh = loaded?.monthKey === monthKey ? loaded : null;
  return {
    fresh,
    setLoaded,
    weeklyByWorker,
    setWeeklyByWorker,
    weeklyLoaded,
    loading,
    loadFailed: failedMonthKey === monthKey && fresh === null,
    reload,
  };
}

/** 저장 — 모두 서버가 받은 뒤에 화면 값을 바꾼다(한 문서를 여럿이 나눠 쓰므로 낙관적 갱신을 하지 않는다). */
function useAvailabilityWrites({ fresh, setLoaded, setWeeklyByWorker }: Pick<
  ReturnType<typeof useAvailabilityFetch>, "fresh" | "setLoaded" | "setWeeklyByWorker"
>) {
  const [saving, setSaving] = useState(false);

  /** 저장 후 그 달 묶음만 갱신한다 — 그 사이 달이 바뀌었으면 아무것도 건드리지 않는다. */
  const mergeLoadedBlocks = useCallback((targetMonthKey: string, workerId: string, next: UnavailableBlock[]) => {
    setLoaded((prev) => (prev && prev.monthKey === targetMonthKey
      ? { ...prev, byWorker: { ...prev.byWorker, [workerId]: next } }
      : prev));
  }, [setLoaded]);

  /** 한 인력의 그 달 목록을 통째로 저장한다(`next`가 빈 배열이면 비운다). 저장했으면 true. */
  const persistBlocks = async (workerId: string, next: UnavailableBlock[], clear = false): Promise<boolean> => {
    // ⚠️ 이 달 데이터를 못 들고 있으면 저장하지 않는다. 빈 배열로 저장하면 그 달의
    // 실제 근무 불가가 통째로 지워진다(날짜 칸도 막혀 있지만 이중 방어다).
    if (!workerId || !fresh) return false;
    // 상한보다 긴 옛 사유는 읽히지만 서버가 다시 받지 않는다 — 보내기 전에 어느 줄을 줄일지 알린다.
    const long = findLongReasonBlocks(next);
    if (long.length > 0) {
      toast.error(`사유가 ${MAX_UNAVAILABLE_REASON_LENGTH}자를 넘는 줄이 ${long.length}개 있어 저장하지 않았습니다. 아래 목록에서 그 사유를 줄여 주세요.`);
      return false;
    }
    // 저장 대상 달을 **데이터에서** 가져온다 — 화면의 monthKey를 쓰면 둘이 어긋날 수 있다.
    const targetMonthKey = fresh.monthKey;
    setSaving(true);
    try {
      if (clear) await clearMonthUnavailability(workerId, targetMonthKey);
      else await saveMonthUnavailability(workerId, targetMonthKey, next);
      mergeLoadedBlocks(targetMonthKey, workerId, next);
      return true;
    } catch (error) {
      toast.error(errorText(error, "저장하지 못했습니다."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  /** 상시 가용성 저장 — `undefined`는 미설정(키 삭제), `{}`는 모든 요일 불가(A6-003). 저장했으면 true. */
  const saveWeekly = async (workerId: string, draft: WeeklyWindows | undefined): Promise<boolean> => {
    setSaving(true);
    try {
      if (draft === undefined) await unsetWeeklyAvailability(workerId);
      else await saveWeeklyAvailability(workerId, draft);
      setWeeklyByWorker((prev) => {
        const next = { ...prev };
        if (draft === undefined) delete next[workerId];
        else next[workerId] = draft;
        return next;
      });
      toast.success(draft === undefined
        ? "시간대 지정을 해제했습니다. 언제든 근무 가능한 것으로 봅니다."
        : "상시 가용성을 저장했습니다.");
      return true;
    } catch (error) {
      toast.error(errorText(error, "저장하지 못했습니다."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  /**
   * 해석 결과를 기존 근무 불가 목록에 **합친다**. 덮어쓰면 사람이 달력에서 찍어 둔 것이
   * 사라진다. 같은 날짜·시간이 이미 있으면 중복으로 넣지 않는다.
   */
  const pasteConfirm = useCallback(async (byWorker: Map<string, UnavailableBlock[]>) => {
    if (!fresh) return; // 이 달 데이터를 못 들고 있으면 병합 기준이 없다
    const targetMonthKey = fresh.monthKey;
    for (const [workerId, incoming] of byWorker) {
      const existing = fresh.byWorker[workerId] ?? [];
      const seen = new Set(existing.map(blockKey));
      const merged = [...existing, ...incoming.filter((block) => !seen.has(blockKey(block)) && seen.add(blockKey(block)))];
      const sorted = sortBlocks(merged);
      await saveMonthUnavailability(workerId, targetMonthKey, sorted);
      mergeLoadedBlocks(targetMonthKey, workerId, sorted);
    }
    toast.success(`${byWorker.size}명의 근무 불가 일정을 저장했습니다.`);
  }, [fresh, mergeLoadedBlocks]);

  return {
    saving,
    persistBlocks: (workerId: string, next: UnavailableBlock[]) => persistBlocks(workerId, next),
    clearMonth: (workerId: string) => persistBlocks(workerId, [], true),
    saveWeekly,
    pasteConfirm,
  };
}

export function useAvailabilityMonth() {
  const now = new Date();
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const monthKey = `${year}-${pad2(month)}`;
  const fetched = useAvailabilityFetch(monthKey);
  const writes = useAvailabilityWrites(fetched);

  // 지원인력만 — 이 목록은 AI 붙여넣기 상자의 이름 매칭에도 쓰여서, 관리자·사회복지사가
  // 섞이면 문자에 적힌 이름이 그쪽에 매칭돼 근무 불가가 붙는다(다른 호출부도 전부 필터한다).
  useEffect(() => subscribeWorkers((all) => setWorkers(all.filter((w) => hasRole(w, "worker")))), []);

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
  };

  return {
    workers,
    year,
    month,
    monthKey,
    shiftMonth,
    /** 보는 달의 인력별 근무 불가 — 불러오기 전·실패면 빈 맵. */
    blocksByWorker: fetched.fresh?.byWorker ?? NO_BLOCKS,
    fresh: fetched.fresh !== null,
    loading: fetched.loading,
    loadFailed: fetched.loadFailed,
    reload: fetched.reload,
    weeklyByWorker: fetched.weeklyByWorker,
    weeklyLoaded: fetched.weeklyLoaded,
    ...writes,
  };
}

export type AvailabilityMonth = ReturnType<typeof useAvailabilityMonth>;
