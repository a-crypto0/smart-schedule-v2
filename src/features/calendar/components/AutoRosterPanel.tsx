// src/features/calendar/components/AutoRosterPanel.tsx
// 근무표 자동 생성 — 실행하고, 결과를 검토하고, 시나리오로 만든다.
//
// ⚠️ **실제 근무에 바로 저장하지 않는다.** 산출은 시나리오(what-if 스냅샷)로 가고, 사회복지사가
// 달력에서 실제 데이터와 나란히 본 뒤 직접 '반영'한다. 월 단위 자동 생성은 되돌리기 비용이
// 커서(문서 수백 건) 되돌릴 수 있는 형태로 내놓는 것이 이 기능의 전제다.
//
// 화면이 "만든 것"보다 **"못 만든 이유"**를 크게 보여주는 것도 의도다. 사회복지사가
// "왜 이 날은 비었지?"를 물을 수 없으면 결과를 못 믿고, 못 믿으면 결국 손으로 다시 짠다.
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { describeSoftDailyLimitHits } from "@/domain/schedule/dailyLimitWarning";
import { buildAutoRosterPlan } from "@/domain/schedule/autoRosterPlan";
import type { AutoRosterInput, AutoRosterStage, SkipReason } from "@/domain/schedule/autoRosterTypes";
import { fetchSchedulesByWorkers } from "@/services/schedule.service";
import { fetchWorkerAvailability } from "@/services/worker-availability.service";
import { fetchUnitPricesByYear } from "@/services/unit-price.service";
import { pad2 } from "@/domain/shared/dateHelpers";
import { MAX_WORKERS_PER_REQUEST } from "@/constants/collections";
import { hasRole } from "@/domain/access/roles";
import type { Client, Holiday, Pattern, Schedule, Worker, WorkerAxisShift } from "@/types";
import { AiRosterRequestBox } from "./AiRosterRequestBox";
import { useAutoRosterScenario } from "./useAutoRosterScenario";

interface Props {
  year: number;
  month: number;
  holidaySet: Set<string>;
  holidays: Holiday[];
  clients: Client[];
  workers: Worker[];
  selectedClientIds: string[];
  currentSchedules: Schedule[];
  historicalSchedules: Schedule[];
  /** 이월 이력 조회 실패 — 배정을 신뢰할 수 없으므로 실행을 막는다. */
  historicalLoadFailed: boolean;
  historicalLoading: boolean;
  patterns: Pattern[];
  onClose: () => void;
}

const SKIP_TEXT: Record<SkipReason, string> = {
  "overlap-worker": "지원인력이 그 시간에 다른 근무 중",
  "overlap-client": "대상자가 그 시간에 다른 근무 중",
  "daily-limit": "일일 한도 초과",
  "annual-limit": "연간 한도 초과",
  "budget-exhausted": "남은 배정으로는 부족",
  "worker-unavailable": "지원인력 근무 불가",
  "client-unavailable": "대상자 이용 가능 시간대 밖",
  "weekly-52h": "주 52시간 초과",
  "no-session-length": "1회 이용시간을 알 수 없음 (대상자 설정 필요)",
  "no-worker": "배정 가능한 담당 인력 없음",
  locked: "확정된 근무라 건드리지 않음",
};

function fmtAmount(value: number, unit: "hours" | "won"): string {
  if (unit === "won") return `${Math.round(value).toLocaleString()}원`;
  const rounded = Math.round(value * 10) / 10;
  return `${rounded % 1 === 0 ? rounded : rounded.toFixed(1)}h`;
}

/** 못 만든 이유를 종류별로 묶는다 — 200줄짜리 날짜 목록은 아무도 읽지 않는다. */
function groupSkipped(stage: AutoRosterStage): Array<{ reason: SkipReason; count: number; sample: string[] }> {
  const groups = new Map<SkipReason, { count: number; sample: string[] }>();
  for (const item of stage.skipped) {
    const entry = groups.get(item.reason) ?? { count: 0, sample: [] };
    entry.count += 1;
    if (entry.sample.length < 3) entry.sample.push(`${item.clientName} ${item.date.slice(5)}`);
    groups.set(item.reason, entry);
  }
  return [...groups.entries()]
    .map(([reason, value]) => ({ reason, ...value }))
    .sort((a, b) => b.count - a.count);
}

export function AutoRosterPanel(props: Props) {
  const {
    year, month, holidaySet, holidays, clients, workers, selectedClientIds,
    currentSchedules, historicalSchedules, historicalLoadFailed, historicalLoading, patterns, onClose,
  } = props;

  const [running, setRunning] = useState(false);
  const [plan, setPlan] = useState<ReturnType<typeof buildAutoRosterPlan> | null>(null);
  const [chosen, setChosen] = useState<"stage1" | "stage2">("stage1");

  const targetClients = useMemo(
    () => clients.filter((c) => selectedClientIds.includes(c.id)),
    [clients, selectedClientIds],
  );

  const monthHolidayNames = useMemo(() => {
    const prefix = `${year}-${pad2(month)}-`;
    return holidays.filter((h) => h.date.startsWith(prefix)).map((h) => h.name);
  }, [holidays, year, month]);

  // 판정에 필요한 인력 — 대상자의 담당 ∪ 패턴 ∪ 실제 근무 인력.
  const relevantWorkerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const client of targetClients) client.assignedStaffIds?.forEach((id) => ids.add(id));
    for (const pattern of patterns) {
      if (targetClients.some((c) => c.id === pattern.clientId)) ids.add(pattern.workerId);
    }
    for (const schedule of currentSchedules) {
      if (targetClients.some((c) => c.id === schedule.clientId) && schedule.workerId) ids.add(schedule.workerId);
    }
    return [...ids].filter((id) => workers.some((worker) => worker.id === id));
  }, [targetClients, patterns, workers, currentSchedules]);

  const contextKey = JSON.stringify([year, month, targetClients, workers, currentSchedules, historicalSchedules, patterns, [...holidaySet].sort(), monthHolidayNames, historicalLoading, historicalLoadFailed]);
  const generation = useRef(0);
  const axisCache = useRef(new Map<string, { expiresAt: number; value: Promise<WorkerAxisShift[]> }>());
  useEffect(() => {
    generation.current += 1;
    axisCache.current.clear();
    setPlan(null);
    setRunning(false);
    return () => { generation.current += 1; };
  }, [contextKey]);
  const { applying, createScenario } = useAutoRosterScenario({
    year, month, scopeClientIds: targetClients.map((client) => client.id), originalSchedules: currentSchedules, holidaySet, onClose,
  });
  const aiWorkers = useMemo(() => workers.filter((worker) => worker.isActive && hasRole(worker, "worker")), [workers]);

  const loadInput = useCallback(async (extraWorkerIds: string[] = []): Promise<AutoRosterInput> => {
    if (historicalLoading || historicalLoadFailed) throw new Error("월 배정 이력을 불러온 뒤 다시 시도해주세요.");
    if (targetClients.length === 0) throw new Error("먼저 대상자를 선택해주세요.");
    const ids = [...new Set([...relevantWorkerIds, ...extraWorkerIds])].sort();
    if (ids.length > MAX_WORKERS_PER_REQUEST) throw new Error(`지원인력이 ${MAX_WORKERS_PER_REQUEST}명을 초과합니다. 대상자를 나누어 선택해주세요.`);
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const from = new Date(year, month - 1, 1 - (monthStart.getDay() + 6) % 7 - 1);
    const to = new Date(year, month - 1, monthEnd.getDate() + (7 - monthEnd.getDay()) % 7 + 1);
    const dateKey = (date: Date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    const axisQueries = [-1, 0, 1].map((offset) => {
      const date = new Date(year, month - 1 + offset, 1);
      const queryYear = date.getFullYear();
      const queryMonth = date.getMonth() + 1;
      const key = `${queryYear}-${queryMonth}:${ids.join(",")}`;
      let cached = axisCache.current.get(key);
      if (!cached || cached.expiresAt < Date.now()) {
        const value = ids.length > 0 ? fetchSchedulesByWorkers(ids, queryYear, queryMonth) : Promise.resolve([]);
        cached = { expiresAt: Date.now() + 30_000, value };
        axisCache.current.set(key, cached);
        void value.catch(() => { axisCache.current.delete(key); });
      }
      return cached.value;
    });
    const [availability, unitPrices, axisMonths] = await Promise.all([
      fetchWorkerAvailability(`${year}-${pad2(month)}`), fetchUnitPricesByYear(year), Promise.all(axisQueries),
    ]);
    return {
      year, month, clients: targetClients, workers,
      patterns: patterns.filter((p) => targetClients.some((c) => c.id === p.clientId)),
      existingSchedules: currentSchedules,
      workerAxisShifts: axisMonths.flat().filter((s) => s.date >= dateKey(from) && s.date <= dateKey(to)),
      historySchedules: historicalSchedules, holidaySet, monthHolidayNames, unitPrices,
      monthAvailability: availability.month, weeklyByWorker: availability.weeklyByWorker,
    };
  }, [historicalLoading, historicalLoadFailed, targetClients, relevantWorkerIds, year, month, workers, patterns, currentSchedules, historicalSchedules, holidaySet, monthHolidayNames]);

  const handleRun = useCallback(async () => {
    const requestGeneration = ++generation.current;
    setRunning(true);
    try {
      const input = await loadInput();
      if (requestGeneration !== generation.current) return;
      setPlan(buildAutoRosterPlan(input));
      setChosen("stage1");
    } catch (error) {
      if (requestGeneration === generation.current) toast.error(error instanceof Error ? error.message : "자동 생성에 실패했습니다.");
    } finally {
      if (requestGeneration === generation.current) setRunning(false);
    }
  }, [
    loadInput,
  ]);

  const stage = plan ? (chosen === "stage2" ? plan.stage2 : plan.stage1) : null;

  const handleCreateScenario = async () => {
    if (!stage || stage.additions.length === 0) return;
    // 시나리오 스냅샷 = 기존 근무 + 새로 만든 것. 실제 데이터는 건드리지 않는다.
    const monthPrefix = `${year}-${pad2(month)}-`;
    const existing = currentSchedules.filter((s) => s.date.startsWith(monthPrefix) && targetClients.some((client) => client.id === s.clientId) && !s.isPublicHolidaySession);
    const ids = new Set(existing.map((s) => s.id));
    const created: Schedule[] = stage.additions.map((item, index) => {
      let id = `auto-${index}`;
      while (ids.has(id)) id = `${id}-new`;
      ids.add(id);
      const client = clients.find((c) => c.id === item.write.clientId);
      const worker = workers.find((w) => w.id === item.write.workerId);
      return {
        id,
        date: item.write.date,
        clientId: item.write.clientId,
        clientName: client?.name ?? "",
        service: item.write.service,
        workerId: item.write.workerId,
        workerName: worker?.name ?? "",
        startTime: item.write.startTime,
        endTime: item.write.endTime,
        hours: 0, // 저장 전 도메인 규칙으로 다시 계산한다
        ...(client?.splitBonusAtMidnight && { splitBonusAtMidnight: true }),
        ...(item.write.isOvernightEnd && { isOvernightEnd: true }),
        ...(item.write.breakStart && item.write.breakEnd && { breakStart: item.write.breakStart, breakEnd: item.write.breakEnd }),
        note: item.reason,
        createdBy: "", updatedBy: "", createdAt: "", updatedAt: "",
      };
    });
    return createScenario(`자동 생성 ${month}월 (${chosen === "stage2" ? "2안" : "1안"})`, [...existing, ...created]);
  };

  return (
    <div className="fixed inset-y-0 right-0 w-[26rem] max-w-[94vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">근무표 자동 생성 — {year}년 {month}월</h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <p className="text-xs text-gray-500 leading-relaxed">
          활성 패턴·과거 조정 이력·이용 가능 시간대에서 근무를 만들고,
          겹침·일일 한도·주 52시간·월 배정·지원인력 근무 불가를 모두 검사합니다.
          결과는 <strong>시나리오</strong>로 만들어지며 실제 근무는 바뀌지 않습니다.
        </p>

        {historicalLoadFailed && (
          <p className="text-xs bg-red-50 border border-red-200 text-red-700 rounded px-3 py-2">
            이월 이력을 불러오지 못했습니다. 월 배정을 신뢰할 수 없어 자동 생성을 실행할 수 없습니다.
          </p>
        )}
        {historicalLoading && <p className="text-xs text-muted-foreground" role="status">월 배정 이력을 불러오는 중입니다…</p>}
        {targetClients.length === 0 && <p className="text-xs text-muted-foreground">먼저 근무표에서 대상자를 선택해주세요.</p>}

        <AiRosterRequestBox
          year={year} month={month} clients={targetClients} workers={aiWorkers} relevantWorkerIds={relevantWorkerIds} contextKey={contextKey}
          blocked={historicalLoading || historicalLoadFailed || targetClients.length === 0 || running}
          applying={applying} loadInput={loadInput} onCreateScenario={createScenario}
        />

        <div className="text-xs text-gray-600">
          대상자 <strong>{targetClients.length}명</strong> · 지원인력 <strong>{relevantWorkerIds.length}명</strong>
          {relevantWorkerIds.length > MAX_WORKERS_PER_REQUEST && (
            <span className="block text-amber-600 mt-1">
              인력이 {MAX_WORKERS_PER_REQUEST}명을 초과합니다. 대상자를 나누어 선택해주세요.
            </span>
          )}
        </div>

        <Button
          size="sm"
          className="w-full"
          disabled={running || applying || historicalLoading || historicalLoadFailed || targetClients.length === 0 || relevantWorkerIds.length > MAX_WORKERS_PER_REQUEST}
          onClick={handleRun}
        >
          {running ? "만드는 중..." : plan ? "다시 만들기" : "자동 생성 실행"}
        </Button>

        {plan && (
          <>
            {plan.stage2 && (
              <div className="flex gap-1 text-xs" role="group" aria-label="제안 선택">
                {(["stage1", "stage2"] as const).map((key) => {
                  const target = key === "stage2" ? plan.stage2 : plan.stage1;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setChosen(key)}
                      className={`flex-1 rounded border px-2 py-2 text-left ${
                        chosen === key ? "border-blue-400 bg-blue-50" : "border-gray-200"
                      }`}
                    >
                      <span className="font-medium block">{key === "stage1" ? "1안 · 패턴 유지" : "2안 · 더 채움"}</span>
                      <span className="text-gray-500">{target?.additions.length ?? 0}건 추가</span>
                    </button>
                  );
                })}
              </div>
            )}
            {!plan.stage2 && (
              <p className="text-xs text-gray-400">
                패턴만으로 소멸 배정이 거의 남지 않아 2안은 만들지 않았습니다.
              </p>
            )}

            {stage && (
              <>
                <section>
                  <h4 className="text-xs font-semibold text-gray-700 mb-1">
                    만든 근무 {stage.additions.length}건
                  </h4>
                  {stage.additions.length === 0 ? (
                    <p className="text-xs text-gray-400">만들 수 있는 근무가 없습니다.</p>
                  ) : (
                    <ul className="text-xs text-gray-600 space-y-0.5 max-h-40 overflow-y-auto">
                      {stage.additions.slice(0, 40).map((item, index) => (
                        <li key={index} className="flex justify-between gap-2">
                          <span className="truncate">
                            {item.write.date.slice(5)} {clients.find((c) => c.id === item.write.clientId)?.name}
                          </span>
                          <span className="text-gray-400 shrink-0">{item.reason}</span>
                        </li>
                      ))}
                      {stage.additions.length > 40 && (
                        <li className="text-gray-400">… 외 {stage.additions.length - 40}건</li>
                      )}
                    </ul>
                  )}
                </section>

                {stage.skipped.length > 0 && (
                  <section>
                    <h4 className="text-xs font-semibold text-gray-700 mb-1">
                      만들지 못한 자리 {stage.skipped.length}건
                    </h4>
                    <ul className="text-xs space-y-1">
                      {groupSkipped(stage).map((group) => (
                        <li key={group.reason} className="rounded border border-gray-200 px-2 py-1.5">
                          <span className="font-medium text-gray-700">{SKIP_TEXT[group.reason]}</span>
                          <span className="text-gray-400"> · {group.count}건</span>
                          <span className="block text-gray-400 truncate">{group.sample.join(", ")}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {stage.weeklyWarnings.length > 0 && (
                  <p className="text-xs bg-red-50 border border-red-200 text-red-700 rounded px-2 py-1.5">
                    주 52시간 초과: {stage.weeklyWarnings.map((w) => `${w.workerName} ${Math.round(w.minutes / 60)}h`).join(", ")}
                  </p>
                )}

                {stage.softLimitHits.length > 0 && (
                  <p className="text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded px-2 py-1.5" role="status">
                    ⚠️ {describeSoftDailyLimitHits(stage.softLimitHits)} — 막지는 않습니다. 적용 전에 확인해 주세요.
                  </p>
                )}

                <section>
                  <h4 className="text-xs font-semibold text-gray-700 mb-1">제안 후 잔여 배정</h4>
                  <ul className="text-xs space-y-0.5 max-h-40 overflow-y-auto">
                    {stage.budgets.filter((b) => Math.abs(b.after) > 0.01).slice(0, 20).map((budget) => (
                      <li key={`${budget.clientId}-${budget.kind}`} className="flex justify-between gap-2">
                        <span className="truncate">
                          {budget.clientName} · {budget.label}
                          {budget.expiring && <span className="text-amber-600 ml-1">소멸</span>}
                        </span>
                        <span className={`shrink-0 ${budget.after > 0 ? "text-gray-500" : "text-red-500"}`}>
                          {fmtAmount(budget.before, budget.unit)} → {fmtAmount(budget.after, budget.unit)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </>
        )}
      </div>

      <div className="border-t px-4 py-3 flex gap-2">
        <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
        <Button
          size="sm"
          className="flex-1"
          disabled={applying || historicalLoading || historicalLoadFailed || !stage || stage.additions.length === 0}
          onClick={handleCreateScenario}
        >
          {applying ? "만드는 중..." : "시나리오 새 창에서 검토"}
        </Button>
      </div>
    </div>
  );
}
