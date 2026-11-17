// src/features/settings/components/WorkerAvailabilityPanel.tsx
// 지원인력 가용성 — 왼쪽에서 인력을 고르고, 그 달 달력을 눌러 근무 불가일을 표시한다.
// 아래쪽에서 매달 반복되는 상시 요일 가용성을 따로 설정한다.
//
// 지금까지 이 정보는 users.memo에 "수요일은 17시까지만 근무 가능" 같은 문장으로만 있었고
// 배정 로직이 읽지 못했다. memo는 그대로 옆에 보여준다 — 구조화되지 않는 맥락
// ("무거운 이동은 어려움")은 여전히 사람이 읽어야 한다.
"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { WeeklyWindowsEditor } from "@/features/settings/components/WeeklyWindowsEditor";
import { AvailabilityPasteBox } from "@/features/settings/components/AvailabilityPasteBox";
import { subscribeWorkers } from "@/services/worker-directory.service";
import { fetchAiConfigured } from "@/services/ai-parse.service";
import {
  clearMonthUnavailability,
  fetchWorkerAvailability,
  saveMonthUnavailability,
  saveWeeklyAvailability,
  unsetWeeklyAvailability,
} from "@/services/worker-availability.service";
import { findWeeklyWindowIssues, type WeeklyWindowIssue } from "@/domain/availability/availability";
import { hasRole } from "@/domain/access/roles";
import { daysInMonth, pad2 } from "@/domain/shared/dateHelpers";
import type { UnavailableBlock, WeeklyWindows, Worker } from "@/types";

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

const ISSUE_TEXT: Record<WeeklyWindowIssue["kind"], string> = {
  reversed: "시작이 종료보다 늦습니다",
  overlap: "구간이 서로 겹칩니다",
  "too-many": "구간이 너무 많습니다",
};

/** 같은 자리인지 판정 — 붙여넣기 결과를 기존 목록에 합칠 때 중복을 막는다. */
function blockKey(block: UnavailableBlock): string {
  return `${block.date}|${block.startTime ?? ""}|${block.endTime ?? ""}`;
}

/**
 * 저장값과 초안이 같은가 — 바뀐 것이 없으면 저장하지 않는다. 예전에는 아무것도 바꾸지 않고
 * 눌러도 미설정이 `{}`(모든 요일 불가)로 저장됐다(A6-003). 미설정과 `{}`는 다른 값이다.
 */
function sameWeeklyWindows(a: WeeklyWindows | undefined, b: WeeklyWindows | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return WEEKDAY_LABELS.every((_, dow) => {
    const left = a[dow];
    const right = b[dow];
    if (left === undefined || right === undefined) return left === right;
    return left.length === right.length && left.every((w, i) =>
      w.startTime === right[i].startTime && w.endTime === right[i].endTime);
  });
}

function monthKeyOf(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

/** 그 달 1일이 무슨 요일인지에 맞춰 앞을 빈칸으로 채운 날짜 격자. */
function buildMonthGrid(year: number, month: number): Array<string | null> {
  const firstDow = new Date(year, month - 1, 1).getDay();
  const dayCount = daysInMonth(year, month);
  const cells: Array<string | null> = Array.from({ length: firstDow }, () => null);
  for (let day = 1; day <= dayCount; day += 1) {
    cells.push(`${year}-${pad2(month)}-${pad2(day)}`);
  }
  return cells;
}

export function WorkerAvailabilityPanel() {
  const now = new Date();
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  // ⚠️ 불러온 달을 데이터와 **한 덩어리로** 들고 있는다. 저장은 배열 전체 교체라
  // (`saveMonthUnavailability(workerId, monthKey, next)`) 화면의 배열과 `monthKey`가
  // 어긋나면 클릭 한 번이 다른 달의 근무 불가를 통째로 지운다. 둘을 묶어 두면 어긋난
  // 상태에서는 애초에 쓸 배열이 없다.
  const [loaded, setLoaded] = useState<{
    monthKey: string;
    byWorker: Record<string, UnavailableBlock[]>;
  } | null>(null);
  // 상시 가용성은 **월과 무관**하므로 달 단위 묶음에 넣지 않는다.
  const [weeklyByWorker, setWeeklyByWorker] = useState<Record<string, WeeklyWindows>>({});
  const [weeklyDraft, setWeeklyDraft] = useState<WeeklyWindows | undefined>(undefined);
  // 상시 가용성을 한 번이라도 서버에서 받았는가. 받기 전의 `{}`는 "아직 모름"인데 편집기는
  // 이것을 미설정("언제든 근무 가능")으로 그려, `{}`(모든 요일 불가)로 저장된 사람도 가능해
  // 보였고 그 위에서 고친 값이 모르는 저장값을 덮었다. 달을 넘길 때는 끄지 않는다 — 월과 무관하다.
  const [weeklyLoaded, setWeeklyLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  /** 마지막으로 보낸 조회의 번호 — 늦게 도착한 옛 달 응답을 버리는 데 쓴다. */
  const requestSeq = useRef(0);
  /** 상시 가용성 초안을 사람이 손댔는가. 재조회가 편집 중인 값을 덮지 않게 한다. */
  const weeklyDirty = useRef(false);
  // 서버에 API 키가 없으면 붙여넣기 입력을 아예 보여주지 않는다 — 눌러도 실패하는
  // 버튼을 두면 사용자는 자기가 뭘 잘못했는지 찾게 된다.
  const [aiConfigured, setAiConfigured] = useState(false);

  // 지원인력만 — 이 목록은 AI 붙여넣기 상자의 이름 매칭에도 쓰여서, 관리자·사회복지사가
  // 섞이면 문자에 적힌 이름이 그쪽에 매칭돼 근무 불가가 붙는다(다른 호출부도 전부 필터한다).
  useEffect(() => subscribeWorkers((all) => setWorkers(all.filter((w) => hasRole(w, "worker")))), []);
  useEffect(() => { void fetchAiConfigured().then(setAiConfigured); }, []);

  const monthKey = monthKeyOf(year, month);

  const reload = useCallback(async () => {
    // 달을 빠르게 넘기면 요청이 겹친다. 효과 안의 `active` 플래그로는 모자라다 —
    // `reload()`는 효과 밖에서도 불릴 수 있다. 일련번호로 **마지막 요청만** 반영한다.
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setLoading(true);
    try {
      const snapshot = await fetchWorkerAvailability(monthKey);
      if (seq !== requestSeq.current) return; // 늦게 도착한 옛 달 응답은 버린다
      setLoaded({ monthKey, byWorker: snapshot.month?.byWorker ?? {} });
      // 저장값 기준은 **언제나** 서버 값으로 맞춘다. 편집 중인 초안은 아래 효과가 지킨다
      // (`weeklyDirty`면 초안을 건드리지 않는다). 예전에는 편집 중이면 여기서 건너뛰어 기준이
      // 낡은 채 남았고, 저장 단추의 "바뀌었나" 판정과 다른 인력의 표시가 그 낡은 값을 썼다.
      setWeeklyByWorker(snapshot.weeklyByWorker);
      setWeeklyLoaded(true);
    } catch (error) {
      if (seq !== requestSeq.current) return;
      toast.error(error instanceof Error ? error.message : "가용성을 불러오지 못했습니다.");
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [monthKey]);

  useEffect(() => { void reload(); }, [reload]);

  // 인력을 바꾸면 편집 중이던 초안은 버린다(다른 사람의 값이므로).
  useEffect(() => { weeklyDirty.current = false; }, [selectedId]);

  // 서버 값이 도착하면 초안을 맞춘다. ⚠️ 편집 중이면 건너뛴다 — 상시 가용성은 월과
  // 무관한데 달을 넘길 때마다 재조회가 돌아, 예전에는 입력하던 초안이 말없이 사라졌다.
  useEffect(() => {
    if (weeklyDirty.current) return;
    setWeeklyDraft(selectedId ? weeklyByWorker[selectedId] : undefined);
  }, [selectedId, weeklyByWorker]);

  const selectedWorker = workers.find((worker) => worker.id === selectedId);
  /** 화면이 보고 있는 달의 데이터. 아직 못 불러왔거나 달이 어긋나면 `null`이다. */
  const fresh = loaded?.monthKey === monthKey ? loaded : null;
  const blocksByWorker = useMemo(() => fresh?.byWorker ?? {}, [fresh]);
  const blocks = useMemo(
    () => (selectedId ? blocksByWorker[selectedId] ?? [] : []),
    [selectedId, blocksByWorker],
  );
  const blockedDates = useMemo(
    () => new Set(blocks.filter((block) => block.startTime === undefined).map((block) => block.date)),
    [blocks],
  );
  const issues = findWeeklyWindowIssues(weeklyDraft);
  const weeklyChanged = !sameWeeklyWindows(weeklyDraft, selectedId ? weeklyByWorker[selectedId] : undefined);

  /** 저장 후 그 달 묶음만 갱신한다 — 그 사이 달이 바뀌었으면 아무것도 건드리지 않는다. */
  const mergeLoadedBlocks = (targetMonthKey: string, workerId: string, next: UnavailableBlock[]) => {
    setLoaded((prev) => (prev && prev.monthKey === targetMonthKey
      ? { ...prev, byWorker: { ...prev.byWorker, [workerId]: next } }
      : prev));
  };

  const persistBlocks = async (next: UnavailableBlock[]) => {
    // ⚠️ 이 달 데이터를 못 들고 있으면 저장하지 않는다. 빈 배열로 저장하면 그 달의
    // 실제 근무 불가가 통째로 지워진다(날짜 칸도 loading 중엔 비활성이지만 이중 방어다).
    if (!selectedId || !fresh) return;
    // 저장 대상 달을 **데이터에서** 가져온다 — 화면의 monthKey를 쓰면 둘이 어긋날 수 있다.
    const targetMonthKey = fresh.monthKey;
    setSaving(true);
    try {
      await saveMonthUnavailability(selectedId, targetMonthKey, next);
      mergeLoadedBlocks(targetMonthKey, selectedId, next);
      // 낙관적 갱신이 아니라 저장 후 반영이다 — 한 문서를 여럿이 나눠 쓰므로
      // 저장이 거부됐는데 화면만 바뀌면 없는 근무 불가를 믿고 근무표를 짜게 된다.
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const toggleDate = (date: string) => {
    if (blockedDates.has(date)) {
      void persistBlocks(blocks.filter((block) => !(block.date === date && block.startTime === undefined)));
    } else {
      void persistBlocks([...blocks, { date }].sort((a, b) => a.date.localeCompare(b.date)));
    }
  };

  const handleSaveWeekly = async () => {
    if (!selectedId || !weeklyLoaded || issues.length > 0 || !weeklyChanged) return;
    const workerId = selectedId;
    const draft = weeklyDraft;
    // 시간대 지정을 켠 채 요일을 전부 끄면 '언제든 가능'(해제)과 정반대인 '모든 요일 불가'다.
    // 자동 생성이 그 사람을 배정에서 통째로 빼므로 한 번 묻는다.
    if (draft !== undefined && Object.keys(draft).length === 0 && !confirm(
      `${selectedWorker?.name ?? "이 지원인력"}님을 모든 요일 근무 불가로 저장할까요?\n`
      + "언제든 근무 가능으로 두려면 '시간대 지정'을 끄고 저장하세요.",
    )) return;
    setSaving(true);
    try {
      // 해제 = 미설정(제약 없음)이라 키를 지운다. `{}`를 보내면 '모든 요일 불가'로 뒤집힌다(A6-003).
      if (draft === undefined) await unsetWeeklyAvailability(workerId);
      else await saveWeeklyAvailability(workerId, draft);
      weeklyDirty.current = false;
      setWeeklyByWorker((prev) => {
        const next = { ...prev };
        if (draft === undefined) delete next[workerId];
        else next[workerId] = draft;
        return next;
      });
      toast.success(draft === undefined
        ? "시간대 지정을 해제했습니다. 언제든 근무 가능한 것으로 봅니다."
        : "상시 가용성을 저장했습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  };

  /**
   * 해석 결과를 기존 근무 불가 목록에 **합친다**. 덮어쓰면 사람이 달력에서 찍어 둔 것이
   * 사라진다. 같은 날짜·시간이 이미 있으면 중복으로 넣지 않는다.
   */
  const handlePasteConfirm = useCallback(async (byWorker: Map<string, UnavailableBlock[]>) => {
    if (!fresh) return; // 이 달 데이터를 못 들고 있으면 병합 기준이 없다
    const targetMonthKey = fresh.monthKey;
    for (const [workerId, incoming] of byWorker) {
      const existing = fresh.byWorker[workerId] ?? [];
      const seen = new Set(existing.map(blockKey));
      const merged = [...existing];
      for (const block of incoming) {
        if (seen.has(blockKey(block))) continue;
        seen.add(blockKey(block));
        merged.push(block);
      }
      merged.sort((a, b) => a.date.localeCompare(b.date));
      await saveMonthUnavailability(workerId, targetMonthKey, merged);
      mergeLoadedBlocks(targetMonthKey, workerId, merged);
    }
    toast.success(`${byWorker.size}명의 근무 불가 일정을 저장했습니다.`);
  }, [fresh]);

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
  };

  return (
    <div className="space-y-4">
      <SettingsPanelHeader
        title="근무 불가·가능 시간"
        description="근무표를 짤 때 피해야 할 날과, 매달 반복되는 근무 가능 시간대를 기록합니다."
        actions={
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" onClick={() => shiftMonth(-1)}>이전</Button>
            <span className="text-sm font-medium w-24 text-center">{year}년 {month}월</span>
            <Button variant="secondary" size="sm" onClick={() => shiftMonth(1)}>다음</Button>
          </div>
        }
      />

      {aiConfigured && (
        <AvailabilityPasteBox
          year={year}
          month={month}
          workers={workers}
          onConfirm={handlePasteConfirm}
        />
      )}

      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div className="rounded-lg border border-gray-200 overflow-hidden max-h-[28rem] overflow-y-auto">
          {workers.length === 0 && (
            <p className="text-sm text-muted-foreground p-3">지원인력이 없습니다.</p>
          )}
          {workers.map((worker) => {
            const count = (blocksByWorker[worker.id] ?? []).length;
            // `{}`(키 없는 객체) = 모든 요일 불가. 예전 버그(A6-003)로 해제가 이 값으로 저장된
            // 사람이 있고, 자동 생성은 이들을 말없이 뺀다 — 하나씩 열어 보지 않고도 찾게 표시한다.
            const weekly = weeklyByWorker[worker.id];
            const allDaysOff = weekly !== undefined && Object.keys(weekly).length === 0;
            return (
              <button
                key={worker.id}
                type="button"
                onClick={() => setSelectedId(worker.id)}
                className={`w-full text-left px-3 py-2 text-sm border-b last:border-b-0 ${
                  worker.id === selectedId ? "bg-blue-50 font-medium" : "hover:bg-gray-50"
                }`}
              >
                <span>{worker.name}</span>
                {count > 0 && <span className="ml-2 text-xs text-red-500">불가 {count}일</span>}
                {allDaysOff && <span className="ml-2 text-xs text-red-500">전 요일 불가</span>}
              </button>
            );
          })}
        </div>

        <div className="space-y-4">
          {!selectedId ? (
            <p className="text-sm text-muted-foreground py-12 text-center">
              왼쪽에서 지원인력을 선택하세요.
            </p>
          ) : (
            <>
              {selectedWorker?.memo && (
                <p className="text-xs bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  <span className="font-medium">메모</span> · {selectedWorker.memo}
                </p>
              )}

              <section>
                <h4 className="text-sm font-semibold mb-2">
                  {month}월 근무 불가일
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    날짜를 눌러 표시·해제합니다.
                  </span>
                </h4>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_LABELS.map((label) => (
                    <div key={label} className="text-center text-xs text-muted-foreground py-1">{label}</div>
                  ))}
                  {buildMonthGrid(year, month).map((date, index) => {
                    if (date === null) return <div key={`pad-${index}`} />;
                    const blocked = blockedDates.has(date);
                    return (
                      <button
                        key={date}
                        type="button"
                        disabled={saving || loading}
                        onClick={() => toggleDate(date)}
                        aria-pressed={blocked}
                        className={`h-11 rounded text-sm border disabled:opacity-50 ${
                          blocked
                            ? "bg-red-100 border-red-300 text-red-700 font-medium"
                            : "border-gray-200 hover:bg-gray-50"
                        }`}
                      >
                        {Number(date.slice(8))}
                      </button>
                    );
                  })}
                </div>
                {blocks.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2"
                    disabled={saving}
                    onClick={async () => {
                      setSaving(true);
                      try {
                        await clearMonthUnavailability(selectedId, fresh!.monthKey);
                        mergeLoadedBlocks(fresh!.monthKey, selectedId, []);
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : "저장하지 못했습니다.");
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    이 달 불가일 모두 지우기
                  </Button>
                )}
              </section>

              <section>
                <h4 className="text-sm font-semibold mb-2">상시 근무 가능 시간대</h4>
                {/* 저장값을 모르는 동안에는 편집기를 그리지 않는다 — 그리면 미설정으로 보인다. */}
                {!weeklyLoaded ? (
                  <p className="text-xs text-muted-foreground">
                    {loading ? "저장된 시간대를 불러오는 중입니다…" : "저장된 시간대를 불러오지 못했습니다. 새로고침해 주세요."}
                  </p>
                ) : (
                  <>
                    <WeeklyWindowsEditor
                      value={weeklyDraft}
                      onChange={(next) => { weeklyDirty.current = true; setWeeklyDraft(next); }}
                      disabled={saving}
                      unsetLabel="언제든 근무 가능한 것으로 봅니다"
                    />
                    {issues.length > 0 && (
                      <ul className="mt-2 text-xs text-red-600 space-y-0.5">
                        {issues.map((issue) => (
                          <li key={`${issue.dayOfWeek}-${issue.kind}`}>
                            {WEEKDAY_LABELS[issue.dayOfWeek]}요일 — {ISSUE_TEXT[issue.kind]}
                          </li>
                        ))}
                      </ul>
                    )}
                    <Button
                      size="sm"
                      className="mt-2"
                      disabled={saving || issues.length > 0 || !weeklyChanged}
                      onClick={handleSaveWeekly}
                    >
                      {saving ? "저장 중..." : "상시 가용성 저장"}
                    </Button>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
