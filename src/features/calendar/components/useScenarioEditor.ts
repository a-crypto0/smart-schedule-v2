// src/features/calendar/components/useScenarioEditor.ts
// 근무표 시나리오(복사본) 세션 상태 + 편집기. 실제 schedules를 건드리지 않고 "그 달 근무의
// 편집 가능한 스냅샷"을 메모리에서 편집하고(=즉시 반영), 디바운스로 시나리오 문서에 저장한다.
// 편집은 라이브와 같은 ScheduleEditorApi 인터페이스로 노출해 ScheduleModal·드래그가 그대로
// 시나리오를 대상으로 동작하게 한다(계산은 recomputeScenarioSnapshot로 서버와 동일 규칙).
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  subscribeScenariosByMonth, saveScenario, deleteScenario,
} from "@/services/scenario.service";
import { recomputeScenarioSnapshot } from "@/domain/scenario/scenarioCalc";
import { toScenarioBaselineItem } from "@/domain/scenario/scenarioPromote";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import type {
  AppUser, ScheduleScenario, ScenarioSchedule, Client, Worker, Schedule,
} from "@/types";
import type { ScheduleEditorApi, ScheduleEditorSaveInput } from "@/services/schedule.service";

export type ScenarioSaveStatus = "idle" | "saving" | "saved" | "error";

interface Session {
  id: string;
  name: string;
  // 시나리오가 속한 달 — 열기·만들기 때 고정한다. 저장은 화면의 달이 아니라 이 값으로 한다:
  // 달을 넘긴 직후의 대기 저장이 새 달로 쓰여 시나리오가 다른 달로 옮겨졌다.
  year: number;
  month: number;
  snapshot: ScenarioSchedule[];
}

function scenarioErrorMessage(error: unknown): string {
  const msg = error instanceof Error ? error.message : "";
  if (msg === "request-too-large") return "시나리오가 너무 큽니다(근무 수 초과). 일부를 줄여주세요.";
  if (msg === "scenario-not-found") return "시나리오를 찾을 수 없습니다. 목록을 새로고침해주세요.";
  if (msg === "scenario-month-mismatch") return "시나리오의 달이 맞지 않아 저장하지 않았습니다. 시나리오를 다시 열어주세요.";
  // 로그인 만료·폐기 — `invalid-` 묶음(입력 형식)보다 먼저 본다.
  if (msg === "missing-token" || msg === "invalid-token") return "로그인 정보가 만료됐습니다. 다시 로그인한 뒤 시도해주세요.";
  if (msg.startsWith("invalid-")) return "시나리오 저장에 실패했습니다(입력 형식 오류).";
  if (msg === "editor-required" || msg === "active-user-required") return "권한이 없습니다.";
  return "시나리오 저장 중 오류가 발생했습니다.";
}

function toDate(date: string, offset: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/**
 * 스냅샷에 한 건을 반영한 다음 목록 — 여러 건 저장은 이것을 차례로 겹친 뒤 한 번만 재계산한다(hours는 recompute가 확정).
 * 인력 이름은 목록(디렉터리) → 보낸 이름 → 스냅샷에 이미 있는 같은 인력의 이름 순이다 — 시나리오는 사용 중지돼 목록에 없는
 * 인력의 근무도 경고와 함께 받으므로(사용자 결정 2026-11-18) 이름이 빈칸으로 바뀌지 않게 한다.
 */
function applyScenarioSave(
  snapshot: ScenarioSchedule[],
  data: ScheduleEditorSaveInput,
  id: string | undefined,
  { clients, workers, uid }: { clients: Client[]; workers: Worker[]; uid: string },
): ScenarioSchedule[] {
  const client = clients.find((c) => c.id === data.clientId);
  const worker = workers.find((w) => w.id === data.workerId);
  const clientName = client?.name ?? data.clientName ?? "";
  const workerName = isVacantWorkerId(data.workerId)
    ? VACANT_WORKER_NAME
    : (worker?.name || data.workerName || snapshot.find((s) => s.workerId === data.workerId)?.workerName || "");
  const splitBonusAtMidnight = client?.splitBonusAtMidnight ?? data.splitBonusAtMidnight ?? false;
  const now = new Date().toISOString();
  const existing = id ? snapshot.find((s) => s.id === id) : undefined;
  const item: ScenarioSchedule = {
    id: id ?? crypto.randomUUID(),
    date: data.date,
    clientId: data.clientId,
    clientName,
    service: data.service,
    workerId: data.workerId,
    workerName,
    startTime: data.startTime,
    endTime: data.endTime,
    hours: 0,
    ...(data.isOvernightEnd && { isOvernightEnd: true }),
    ...(splitBonusAtMidnight && { splitBonusAtMidnight: true }),
    ...(data.hasWarning && { hasWarning: true }),
    ...(data.pairSupport && { pairSupport: true }),
    note: data.note ?? "",
    createdBy: existing?.createdBy ?? uid,
    updatedBy: uid,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  return existing ? snapshot.map((s) => (s.id === id ? item : s)) : [...snapshot, item];
}

export function useScenarioEditor(params: {
  // 시나리오 구독을 rules 범위(관리자 전체 / 사회복지사 본인 것)로 좁히려면 역할이 필요하다.
  user: AppUser | null;
  year: number;
  month: number;
  canWrite: boolean;
  clients: Client[];
  workers: Worker[];
  holidaySet: Set<string>;
}) {
  const { user, year, month, canWrite, clients, workers, holidaySet } = params;
  const [scenarios, setScenarios] = useState<ScheduleScenario[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<ScenarioSaveStatus>("idle");

  const sessionRef = useRef<Session | null>(null);
  useEffect(() => { sessionRef.current = session; }, [session]);

  // 디바운스 저장 대기열
  const pendingRef = useRef<Session | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    const s = pendingRef.current;
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (!s) return;
    pendingRef.current = null;
    setStatus("saving");
    try {
      await saveScenario({ id: s.id, name: s.name, year: s.year, month: s.month, snapshot: s.snapshot });
      setStatus("saved");
    } catch (error) {
      setStatus("error");
      pendingRef.current = s; // 재시도 대비 보존
      toast.error(scenarioErrorMessage(error));
    }
  }, []);

  const schedulePersist = useCallback((next: Session) => {
    pendingRef.current = next;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void flush(); }, 700);
  }, [flush]);

  // 시나리오 목록 구독 (편집자만)
  useEffect(() => {
    if (!canWrite) { setScenarios([]); return; }
    const unsub = subscribeScenariosByMonth(year, month, user, setScenarios);
    return () => unsub();
  }, [canWrite, year, month, user]);

  // 월이 바뀌면 활성 세션 종료(시나리오는 특정 월 소속). 대기 저장은 flush — 세션의 달로 저장된다.
  useEffect(() => {
    if (sessionRef.current) { void flush(); }
    setSession(null);
    setStatus("idle");
  }, [year, month, flush]);

  // 언마운트 시 대기 중인 편집을 저장한다. 700ms 디바운스가 끝나기 전에 다른 탭으로
  // 이동하면 타이머와 함께 마지막 편집이 조용히 사라졌다.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => { void flushRef.current(); }, []);

  const isActive = session !== null;
  const activeId = session?.id ?? null;
  const activeName = session?.name ?? "";
  const activeYear = session?.year ?? null;
  const activeMonth = session?.month ?? null;
  const workingSnapshot = useMemo(() => session?.snapshot ?? [], [session]);

  const openScenario = useCallback((id: string) => {
    const found = scenarios.find((s) => s.id === id);
    if (!found) { toast.error("시나리오를 찾을 수 없습니다."); return; }
    setSession({
      id: found.id, name: found.name, year: found.year, month: found.month,
      snapshot: found.snapshot.map((it) => ({ ...it })),
    });
    setStatus("idle");
  }, [scenarios]);

  const exitScenario = useCallback(async () => {
    await flush();
    // flush가 실패하면 pendingRef에 편집이 남는다. 그대로 세션을 버리면 조용히 사라지므로 확인받는다.
    if (pendingRef.current && !window.confirm("저장하지 못한 편집이 있습니다. 그래도 시나리오 편집을 끝낼까요?")) {
      return;
    }
    pendingRef.current = null;
    setSession(null);
    setStatus("idle");
  }, [flush]);

  const createScenario = useCallback(async (name: string, sourceSchedules: Schedule[], activate = true, scopeClientIds: string[] = []) => {
    const snapshot = recomputeScenarioSnapshot(
      sourceSchedules.map((s) => ({ ...s, id: crypto.randomUUID() } as ScenarioSchedule)),
      holidaySet,
    );
    setStatus("saving");
    try {
      const baseline = sourceSchedules.map(toScenarioBaselineItem);
      const id = await saveScenario({ name, year, month, snapshot, baseline, scopeClientIds });
      if (activate) setSession({ id, name, year, month, snapshot });
      setStatus("saved");
      return id;
    } catch (error) {
      setStatus("error");
      toast.error(scenarioErrorMessage(error));
      return null;
    }
  }, [holidaySet, year, month]);

  const renameScenario = useCallback((id: string, name: string) => {
    // 활성 세션이면 세션 이름도 갱신
    if (sessionRef.current?.id === id) {
      const next = { ...sessionRef.current, name };
      setSession(next);
      schedulePersist(next);
      return;
    }
    // 비활성 시나리오 이름 변경 — 목록에서 스냅샷을 찾아 그대로 재저장. 달 전환 직후엔 목록이
    // 아직 이전 달 것이라, 화면의 달이 아니라 시나리오 문서의 달로 저장한다.
    const found = scenarios.find((s) => s.id === id);
    if (!found) return;
    void saveScenario({ id, name, year: found.year, month: found.month, snapshot: found.snapshot })
      .catch((error) => toast.error(scenarioErrorMessage(error)));
  }, [scenarios, schedulePersist]);

  const removeScenario = useCallback(async (id: string) => {
    if (sessionRef.current?.id === id) {
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
      pendingRef.current = null;
      setSession(null);
      setStatus("idle");
    }
    try {
      await deleteScenario(id);
    } catch (error) {
      toast.error(scenarioErrorMessage(error));
    }
  }, []);

  // ── 스냅샷 기반 ScheduleEditorApi (ScheduleModal·드래그 주입용) ──
  const editorApi = useMemo<ScheduleEditorApi>(() => {
    const fetchForRange = (start: string, end: string): Schedule[] =>
      (sessionRef.current?.snapshot ?? []).filter((s) => s.date >= start && s.date <= end) as Schedule[];

    const context = { clients, workers, uid: user?.uid ?? "" };
    const saveSchedules: ScheduleEditorApi["saveSchedules"] = async (items) => {
      const current = sessionRef.current;
      if (!current) throw new Error("scenario-not-found");
      const nextItems = items.reduce((snapshot, { data, id }) => applyScenarioSave(snapshot, data, id, context), current.snapshot);
      const recomputed = recomputeScenarioSnapshot(nextItems, holidaySet);
      const next = { ...current, snapshot: recomputed };
      setSession(next);
      schedulePersist(next);
    };

    return {
      // 근무 창·끌기는 이 표시를 보고 배정할 수 없는 인력을 막지 않고 경고한다 — 반영 때 서버가 막는다(사용자 결정 2026-11-18).
      target: "scenario",
      saveSchedule: (data, id) => saveSchedules([{ data, id }]),
      saveSchedules,
      deleteSchedule: async (id) => {
        const current = sessionRef.current;
        if (!current) throw new Error("scenario-not-found");
        const recomputed = recomputeScenarioSnapshot(
          current.snapshot.filter((s) => s.id !== id),
          holidaySet,
        );
        const next = { ...current, snapshot: recomputed };
        setSession(next);
        schedulePersist(next);
      },
      // 스냅샷은 메모리에 다 있으므로 범위만 자른다(축 필터는 소비처가 한다 — 실제 경로와 동일 결과).
      fetchSchedulesForMutationScope: async ({ date }) => fetchForRange(toDate(date, -1), toDate(date, 1)),
      // 실제 경로와 같은 범위로 좁힌다(대상자 1명 + 돌봄코치) — 시나리오는 스냅샷 안에서 필터한다.
      fetchCareCoachAnnualSchedules: async (yr, clientId) =>
        (sessionRef.current?.snapshot ?? []).filter(
          (s) => s.date.startsWith(`${yr}-`) && s.clientId === clientId && s.service === "돌봄코치",
        ) as Schedule[],
    };
  }, [clients, workers, holidaySet, user, schedulePersist]);

  return {
    scenarios,
    isActive,
    activeId,
    activeName,
    activeYear,
    activeMonth,
    workingSnapshot,
    status,
    editorApi,
    openScenario,
    exitScenario,
    createScenario,
    renameScenario,
    removeScenario,
  };
}
