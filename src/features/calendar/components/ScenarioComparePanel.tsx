// src/features/calendar/components/ScenarioComparePanel.tsx
// 원본(실제 근무표) ↔ 시나리오 비교 드로어. 대상자별 실근무/가산 시간과 건수를 좌(원본)/우(시나리오)로
// 나란히 보여주고 차이를 강조한다. 한도 대비 배정/사용/잔여는 배너의 "현황"(시나리오 반영)에서 확인.
"use client";
import { useMemo } from "react";
import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import type { Client, Schedule, ScenarioSchedule } from "@/types";
import { round2 } from "@/domain/shared/rounding";

interface Totals { hours: number; bonus: number; count: number; }

function aggregate(schedules: Array<Schedule | ScenarioSchedule>, monthPrefix: string): Map<string, Totals> {
  const map = new Map<string, Totals>();
  for (const s of schedules) {
    if (!s.date.startsWith(monthPrefix)) continue;
    const cur = map.get(s.clientId) ?? { hours: 0, bonus: 0, count: 0 };
    cur.hours += s.hours ?? 0;
    cur.bonus += s.bonusHours ?? 0;
    cur.count += 1;
    map.set(s.clientId, cur);
  }
  return map;
}

const fmt = (n: number) => round2(n).toString();

function Delta({ before, after }: { before: number; after: number }) {
  const diff = round2(after - before);
  if (diff === 0) return <span className="text-gray-400">—</span>;
  const positive = diff > 0;
  return (
    <span className={positive ? "text-green-600" : "text-red-600"}>
      {positive ? "+" : ""}{fmt(diff)}
    </span>
  );
}

interface Props {
  year: number;
  month: number;
  monthPrefix: string;
  original: Schedule[];
  snapshot: ScenarioSchedule[];
  clients: Client[];
  onClose: () => void;
}

export function ScenarioComparePanel({ year, month, monthPrefix, original, snapshot, clients, onClose }: Props) {
  const diff = useMemo(
    () => buildScenarioDiff(
      original.filter((s) => s.date.startsWith(monthPrefix)),
      snapshot.filter((s) => s.date.startsWith(monthPrefix)),
    ),
    [original, snapshot, monthPrefix],
  );

  const rows = useMemo(() => {
    const before = aggregate(original, monthPrefix);
    const after = aggregate(snapshot, monthPrefix);
    const clientIds = new Set<string>([...before.keys(), ...after.keys()]);
    const nameById = new Map(clients.map((c) => [c.id, c.name]));
    return [...clientIds]
      // 볼 수 없는 대상자는 아예 행에서 제외한다. 예전에는 이름을 못 찾으면 Firestore
      // 문서 ID를 그대로 표시해, 담당 밖 대상자의 존재와 월 합계 시간이 노출됐다.
      .filter((id) => nameById.has(id))
      .map((id) => ({
        id,
        name: nameById.get(id)!,
        before: before.get(id) ?? { hours: 0, bonus: 0, count: 0 },
        after: after.get(id) ?? { hours: 0, bonus: 0, count: 0 },
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [original, snapshot, monthPrefix, clients]);

  const totalBefore = rows.reduce((s, r) => s + r.before.hours + r.before.bonus, 0);
  const totalAfter = rows.reduce((s, r) => s + r.after.hours + r.after.bonus, 0);

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-[28rem] max-w-[94vw] flex-col border-l bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-800">원본 ↔ 시나리오 비교 — {year}년 {month}월</h3>
        <button onClick={onClose} aria-label="닫기" className="-mr-2 flex h-11 w-11 items-center justify-center text-lg leading-none text-gray-400 hover:text-gray-600">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 추가/삭제/유지 요약 */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-xs">
          <span>추가 <strong className="text-green-600">{diff.added.length}건</strong></span>
          <span>삭제 <strong className="text-red-600">{diff.removed.length}건</strong></span>
          <span>유지 <strong className="text-gray-700">{diff.keptCount}건</strong></span>
        </div>

        {/* 대상자별 시간 비교 */}
        <div className="overflow-hidden rounded-lg border border-gray-200">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">대상자</th>
                <th className="px-2 py-1.5 text-right font-medium">원본</th>
                <th className="px-2 py-1.5 text-right font-medium">시나리오</th>
                <th className="px-2 py-1.5 text-right font-medium">차이</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.length === 0 ? (
                <tr><td colSpan={4} className="px-2 py-6 text-center text-gray-400">표시할 근무가 없습니다.</td></tr>
              ) : (
                rows.map((r) => {
                  const beforeTotal = r.before.hours + r.before.bonus;
                  const afterTotal = r.after.hours + r.after.bonus;
                  return (
                    <tr key={r.id}>
                      <td className="px-2 py-1.5">
                        <div className="font-medium text-gray-800">{r.name}</div>
                        <div className="text-[11px] text-gray-400">{r.before.count} → {r.after.count}건</div>
                      </td>
                      <td className="px-2 py-1.5 text-right text-gray-600">{fmt(beforeTotal)}h</td>
                      <td className="px-2 py-1.5 text-right text-gray-800">{fmt(afterTotal)}h</td>
                      <td className="px-2 py-1.5 text-right font-medium"><Delta before={beforeTotal} after={afterTotal} /></td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot className="border-t border-gray-200 bg-gray-50 font-medium text-gray-800">
                <tr>
                  <td className="px-2 py-1.5">합계 (실근무+가산)</td>
                  <td className="px-2 py-1.5 text-right">{fmt(totalBefore)}h</td>
                  <td className="px-2 py-1.5 text-right">{fmt(totalAfter)}h</td>
                  <td className="px-2 py-1.5 text-right"><Delta before={totalBefore} after={totalAfter} /></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <p className="text-[11px] leading-relaxed text-gray-400">
          시간은 시작일 기준 실근무+가산 합계입니다. 대상자별 한도 대비 배정·사용·잔여는 배너 오른쪽 <strong>‘현황’</strong>에서
          시나리오 기준으로 확인할 수 있습니다.
        </p>
      </div>
    </div>
  );
}
