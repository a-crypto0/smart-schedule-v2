// src/features/settings/components/CoachAutoRosterPanel.tsx
// 주거코치 연차 자동배치 — 근무표 초안 + 연차 사용 날짜를 넣으면, 연차로 비는 근무를
// 같은 조(team) 안에서 주 52시간을 넘기지 않는 최소부하 코치에게 자동 배정 제안한다.
"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { buildCoachBackfillPlan, COACH_WEEKLY_HOUR_LIMIT_MINUTES } from "@/domain/coach/coachAutoRoster";
import {
  deleteHouseCoachShiftsBatch,
  saveHouseCoachShiftsBatch,
} from "@/services/house-coach.service";
import toast from "react-hot-toast";
import type { HouseCoachConfig, HouseCoachShift, Worker } from "@/types";

interface Props {
  coaches: Worker[];
  config: HouseCoachConfig | null;
  shifts: HouseCoachShift[]; // 이번 달 기준 근무표
  holidaySet: Set<string>;
  year: number;
  month: number; // 1~12
  userUid: string;
  onClose: () => void;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function fmtMinutes(min: number): string {
  const h = Math.round((min / 60) * 10) / 10;
  return h % 1 === 0 ? `${h}h` : `${h.toFixed(1)}h`;
}

export function CoachAutoRosterPanel({ coaches, config, shifts, holidaySet, year, month, userUid, onClose }: Props) {
  const [leaveRequests, setLeaveRequests] = useState<Array<{ coachId: string; date: string }>>([]);
  const [pickCoach, setPickCoach] = useState<string>(coaches[0]?.id ?? "");
  const [pickDate, setPickDate] = useState<string>(`${year}-${pad2(month)}-01`);
  const [applying, setApplying] = useState(false);

  const nameOf = useMemo(() => new Map(coaches.map((c) => [c.id, c.name])), [coaches]);
  const coachParams = useMemo(() => config?.coachParams ?? {}, [config]);

  const addLeave = () => {
    if (!pickCoach || !pickDate) return;
    if (!pickDate.startsWith(`${year}-${pad2(month)}`)) {
      toast.error("이번 달 날짜만 추가할 수 있습니다.");
      return;
    }
    if (leaveRequests.some((r) => r.coachId === pickCoach && r.date === pickDate)) return;
    setLeaveRequests((prev) => [...prev, { coachId: pickCoach, date: pickDate }]
      .sort((a, b) => a.date.localeCompare(b.date) || a.coachId.localeCompare(b.coachId)));
  };

  const plan = useMemo(
    () =>
      buildCoachBackfillPlan({
        shifts,
        leaveRequests,
        coachParams,
        coaches: coaches.map((c) => ({ id: c.id, name: c.name })),
        holidaySet,
      }),
    [shifts, leaveRequests, coachParams, coaches, holidaySet],
  );

  const handleApply = async () => {
    if (leaveRequests.length === 0) { toast.error("연차 날짜를 먼저 추가하세요."); return; }
    if (plan.leaveMarkers.length === 0 && plan.assignments.length === 0) {
      toast.error("적용할 변경이 없습니다.");
      return;
    }
    setApplying(true);
    try {
      // createdBy/updatedBy를 현재 사용자로 채운다.
      const stamp = <T extends { createdBy: string; updatedBy: string }>(item: T): T => ({
        ...item,
        createdBy: userUid,
        updatedBy: userUid,
      });
      if (plan.removals.length > 0) {
        await deleteHouseCoachShiftsBatch(plan.removals.map((s) => s.id));
      }
      const toSave = [...plan.leaveMarkers, ...plan.assignments].map(stamp);
      if (toSave.length > 0) {
        await saveHouseCoachShiftsBatch(toSave);
      }
      toast.success(
        `연차 자동배치를 적용했습니다. 대체 ${plan.assignments.length}건 · 연차 ${plan.leaveMarkers.length}건` +
        (plan.uncovered.length > 0 ? ` (빈칸 ${plan.uncovered.length}건)` : ""),
      );
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "알 수 없는 오류";
      toast.error(`적용 중 오류: ${message}`);
    } finally {
      setApplying(false);
    }
  };

  const hasTeams = Object.values(coachParams).some((p) => p.teamId);

  return (
    <div className="fixed inset-y-0 right-0 w-96 max-w-[92vw] bg-white shadow-2xl border-l z-40 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h3 className="text-sm font-semibold text-gray-800">
          연차 자동배치 — {year}년 {month}월
        </h3>
        <button onClick={onClose} aria-label="닫기" className="w-11 h-11 -mr-2 flex items-center justify-center text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <p className="text-xs text-gray-500 leading-relaxed">
          연차 낸 코치의 근무를 <strong>같은 조 안에서</strong> 주 {COACH_WEEKLY_HOUR_LIMIT_MINUTES / 60}시간을
          넘기지 않는 코치에게 자동 배정합니다(그 주 근무가 가장 적은 코치 우선).
        </p>

        {!hasTeams && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800">
            코치별 <strong>조(팀)</strong>가 설정되지 않았습니다. 아래 &quot;코치별 급여 파라미터&quot;에서 조를 먼저 지정하세요.
          </div>
        )}

        {/* 연차 입력 */}
        <div className="rounded-lg border border-gray-200 p-3 space-y-2">
          <div className="flex gap-2">
            <select
              value={pickCoach}
              onChange={(e) => setPickCoach(e.target.value)}
              className="form-select flex-1 text-sm"
              aria-label="연차 코치"
            >
              {coaches.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              type="date"
              value={pickDate}
              min={`${year}-${pad2(month)}-01`}
              max={`${year}-${pad2(month)}-${pad2(new Date(year, month, 0).getDate())}`}
              onChange={(e) => setPickDate(e.target.value)}
              className="form-input flex-1 text-sm"
              aria-label="연차 날짜"
            />
          </div>
          <Button size="sm" variant="secondary" onClick={addLeave} className="w-full">연차 추가</Button>

          {leaveRequests.length > 0 && (
            <div className="divide-y divide-gray-100">
              {leaveRequests.map((r) => (
                <div key={`${r.coachId}|${r.date}`} className="flex items-center justify-between py-1 text-sm">
                  <span className="text-gray-700">{nameOf.get(r.coachId) ?? r.coachId} · {r.date.slice(5)}</span>
                  <button
                    className="text-xs text-red-500 hover:underline"
                    onClick={() => setLeaveRequests((prev) => prev.filter((x) => !(x.coachId === r.coachId && x.date === r.date)))}
                  >
                    제거
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 미리보기 */}
        {leaveRequests.length > 0 && (
          <div className="space-y-2">
            {plan.assignments.length > 0 && (
              <div className="rounded-lg border border-gray-200 p-2.5">
                <p className="text-xs font-semibold text-gray-700 mb-1">대체 배정 {plan.assignments.length}건</p>
                {plan.assignments.map((a, i) => (
                  <div key={i} className="text-xs text-gray-600 flex justify-between">
                    <span>{a.date.slice(5)} {a.startTime}~{a.endTime}</span>
                    <span className="text-green-600 font-medium">→ {a.coachName}</span>
                  </div>
                ))}
              </div>
            )}
            {plan.uncovered.length > 0 && (
              <div className="rounded-lg border border-red-300 bg-red-50 p-2.5">
                <p className="text-xs font-semibold text-red-700 mb-1">대체자 없음(빈칸) {plan.uncovered.length}건</p>
                {plan.uncovered.map((u, i) => (
                  <div key={i} className="text-xs text-red-600">
                    {u.date.slice(5)} {u.startTime}~{u.endTime} · {u.coachName} — {u.reason}
                  </div>
                ))}
              </div>
            )}
            {plan.weeklyWarnings.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5">
                <p className="text-xs font-semibold text-amber-700 mb-1">주 52시간 초과 경고</p>
                {plan.weeklyWarnings.map((w, i) => (
                  <div key={i} className="text-xs text-amber-700">
                    {w.coachName} · {w.weekKey.slice(5)} 주 {fmtMinutes(w.minutes)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="border-t px-4 py-3 space-y-2">
        <div className="text-xs text-gray-600 flex flex-wrap gap-x-3 gap-y-1">
          <span>대체: <strong className="text-green-600">{plan.assignments.length}건</strong></span>
          {plan.uncovered.length > 0 && <span>빈칸: <strong className="text-red-500">{plan.uncovered.length}건</strong></span>}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} className="flex-1">취소</Button>
          <Button size="sm" onClick={handleApply} disabled={applying || leaveRequests.length === 0} className="flex-1">
            {applying ? "적용 중..." : "적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}
