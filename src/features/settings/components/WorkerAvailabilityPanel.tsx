// src/features/settings/components/WorkerAvailabilityPanel.tsx
// 지원인력 가용성 — 왼쪽에서 인력을 고르고, 그 달 달력을 눌러 근무 불가일을 표시한다.
// 아래쪽에서 매달 반복되는 상시 요일 가용성을 따로 설정한다.
//
// 지금까지 이 정보는 users.memo에 "수요일은 17시까지만 근무 가능" 같은 문장으로만 있었고
// 배정 로직이 읽지 못했다. memo는 그대로 옆에 보여준다 — 구조화되지 않는 맥락
// ("무거운 이동은 어려움")은 여전히 사람이 읽어야 한다.
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { WeeklyWindowsEditor } from "@/features/settings/components/WeeklyWindowsEditor";
import { AvailabilityPasteBox } from "@/features/settings/components/AvailabilityPasteBox";
import { subscribeWorkers } from "@/services/settings.service";
import { fetchAiConfigured } from "@/services/ai-parse.service";
import {
  clearMonthUnavailability,
  fetchWorkerAvailability,
  saveMonthUnavailability,
  saveWeeklyAvailability,
} from "@/services/worker-availability.service";
import { findWeeklyWindowIssues, type WeeklyWindowIssue } from "@/domain/schedule/availability";
import { pad2 } from "@/domain/shared/dateHelpers";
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

function monthKeyOf(year: number, month: number): string {
  return `${year}-${pad2(month)}`;
}

/** 그 달 1일이 무슨 요일인지에 맞춰 앞을 빈칸으로 채운 날짜 격자. */
function buildMonthGrid(year: number, month: number): Array<string | null> {
  const firstDow = new Date(year, month - 1, 1).getDay();
  const dayCount = new Date(year, month, 0).getDate();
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

  const [blocksByWorker, setBlocksByWorker] = useState<Record<string, UnavailableBlock[]>>({});
  const [weeklyByWorker, setWeeklyByWorker] = useState<Record<string, WeeklyWindows>>({});
  const [weeklyDraft, setWeeklyDraft] = useState<WeeklyWindows | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 서버에 API 키가 없으면 붙여넣기 입력을 아예 보여주지 않는다 — 눌러도 실패하는
  // 버튼을 두면 사용자는 자기가 뭘 잘못했는지 찾게 된다.
  const [aiConfigured, setAiConfigured] = useState(false);

  useEffect(() => subscribeWorkers(setWorkers), []);
  useEffect(() => { void fetchAiConfigured().then(setAiConfigured); }, []);

  const monthKey = monthKeyOf(year, month);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const snapshot = await fetchWorkerAvailability(monthKey);
      setBlocksByWorker(snapshot.month?.byWorker ?? {});
      setWeeklyByWorker(snapshot.weeklyByWorker);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "가용성을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [monthKey]);

  useEffect(() => { void reload(); }, [reload]);

  // 인력이나 달이 바뀌면 편집 중이던 상시 가용성 초안을 서버 값으로 되돌린다.
  useEffect(() => {
    setWeeklyDraft(selectedId ? weeklyByWorker[selectedId] : undefined);
  }, [selectedId, weeklyByWorker]);

  const selectedWorker = workers.find((worker) => worker.id === selectedId);
  const blocks = useMemo(
    () => (selectedId ? blocksByWorker[selectedId] ?? [] : []),
    [selectedId, blocksByWorker],
  );
  const blockedDates = useMemo(
    () => new Set(blocks.filter((block) => block.startTime === undefined).map((block) => block.date)),
    [blocks],
  );
  const issues = findWeeklyWindowIssues(weeklyDraft);

  const persistBlocks = async (next: UnavailableBlock[]) => {
    if (!selectedId) return;
    setSaving(true);
    try {
      await saveMonthUnavailability(selectedId, monthKey, next);
      setBlocksByWorker((prev) => ({ ...prev, [selectedId]: next }));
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
    if (!selectedId || issues.length > 0) return;
    setSaving(true);
    try {
      await saveWeeklyAvailability(selectedId, weeklyDraft ?? {});
      setWeeklyByWorker((prev) => ({ ...prev, [selectedId]: weeklyDraft ?? {} }));
      toast.success("상시 가용성을 저장했습니다.");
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
    for (const [workerId, incoming] of byWorker) {
      const existing = blocksByWorker[workerId] ?? [];
      const seen = new Set(existing.map(blockKey));
      const merged = [...existing];
      for (const block of incoming) {
        if (seen.has(blockKey(block))) continue;
        seen.add(blockKey(block));
        merged.push(block);
      }
      merged.sort((a, b) => a.date.localeCompare(b.date));
      await saveMonthUnavailability(workerId, monthKey, merged);
      setBlocksByWorker((prev) => ({ ...prev, [workerId]: merged }));
    }
    toast.success(`${byWorker.size}명의 근무 불가 일정을 저장했습니다.`);
  }, [blocksByWorker, monthKey]);

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth() + 1);
  };

  return (
    <div className="space-y-4">
      <SettingsPanelHeader
        title="지원인력 가용성"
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
                        await clearMonthUnavailability(selectedId, monthKey);
                        setBlocksByWorker((prev) => ({ ...prev, [selectedId]: [] }));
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
                <WeeklyWindowsEditor
                  value={weeklyDraft}
                  onChange={setWeeklyDraft}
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
                  disabled={saving || issues.length > 0}
                  onClick={handleSaveWeekly}
                >
                  {saving ? "저장 중..." : "상시 가용성 저장"}
                </Button>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
