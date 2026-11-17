// src/features/settings/components/CoachAutoRosterPanel.tsx
// 주거코치 연차 자동배치 — 근무표 초안 + 연차 사용 날짜를 넣으면, 연차로 비는 근무를
// 같은 조(team) 안에서 주 52시간을 넘기지 않는 최소부하 코치에게 자동 배정 제안한다.
// 판정은 저장(서버)과 같아야 한다 — 달 경계 주는 앞뒤 달 근무까지 읽고, 적용은 삭제·저장을 한 요청으로 보낸다(A2-003).
"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  buildCoachBackfillPlan,
  coachBackfillAdjacentRanges,
} from "@/domain/coach/coachAutoRoster";
import { WEEKLY_WORK_LIMIT_MINUTES } from "@/domain/schedule/weeklyLimit";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { scheduleErrorMessage } from "@/domain/schedule/scheduleErrorMessage";
import {
  fetchHouseCoachShiftsForCoaches,
  saveHouseCoachShiftsBatch,
} from "@/services/house-coach.service";
import toast from "react-hot-toast";
import type { HouseCoachConfig, HouseCoachShift, Worker } from "@/types";
import { daysInMonth, pad2 } from "@/domain/shared/dateHelpers";
import { round1 } from "@/domain/shared/rounding";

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


function fmtMinutes(min: number): string {
  const h = round1(min / 60);
  return h % 1 === 0 ? `${h}h` : `${h.toFixed(1)}h`;
}

export function CoachAutoRosterPanel({ coaches, config, shifts, holidaySet, year, month, userUid, onClose }: Props) {
  const [leaveRequests, setLeaveRequests] = useState<Array<{ coachId: string; date: string }>>([]);
  const [pickCoach, setPickCoach] = useState<string>(coaches[0]?.id ?? "");
  const [pickDate, setPickDate] = useState<string>(`${year}-${pad2(month)}-01`);
  const [applying, setApplying] = useState(false);

  const nameOf = useMemo(() => new Map(coaches.map((c) => [c.id, c.name])), [coaches]);
  const coachParams = useMemo(() => config?.coachParams ?? {}, [config]);

  // 달 경계 주의 전월 말·익월 초 근무. 서버는 주 52시간을 저장 날짜가 속한 월~일 주 전체로 막으므로
  // 이번 달 근무만으로 계획하면 "계획은 통과, 저장은 거부"가 된다(A2-003). 패널을 열 때 한 번만 읽는다
  // — 코치들의 앞뒤 최대 7일씩(수십 건), 구독 아님. 코치 목록은 내용(id)으로만 다시 읽을지 정한다.
  const coachIdsKey = useMemo(() => coaches.map((c) => c.id).sort().join(","), [coaches]);
  const [adjacentShifts, setAdjacentShifts] = useState<HouseCoachShift[]>([]);
  const [adjacentState, setAdjacentState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let active = true;
    const coachIds = coachIdsKey.split(",").filter(Boolean);
    setAdjacentState("loading");
    Promise.all(
      coachBackfillAdjacentRanges(year, month).map(({ from, to }) => fetchHouseCoachShiftsForCoaches(coachIds, from, to)),
    )
      .then((parts) => {
        if (!active) return;
        setAdjacentShifts(parts.flat());
        setAdjacentState("ready");
      })
      .catch((error) => {
        console.error("연차 자동배치: 앞뒤 달 근무 조회 실패", error);
        if (active) setAdjacentState("failed");
      });
    return () => { active = false; };
  }, [coachIdsKey, year, month]);
  const planShifts = useMemo(() => [...shifts, ...adjacentShifts], [shifts, adjacentShifts]);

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
        shifts: planShifts,
        leaveRequests,
        coachParams,
        coaches: coaches.map((c) => ({ id: c.id, name: c.name })),
        holidaySet,
      }),
    [planShifts, leaveRequests, coachParams, coaches, holidaySet],
  );

  const handleApply = async () => {
    if (adjacentState !== "ready") return;
    if (leaveRequests.length === 0) { toast.error("연차 날짜를 먼저 추가하세요."); return; }
    if (plan.leaveMarkers.length === 0 && plan.assignments.length === 0) {
      toast.error("적용할 변경이 없습니다.");
      return;
    }
    // createdBy/updatedBy를 현재 사용자로 채운다.
    const stamp = <T extends { createdBy: string; updatedBy: string }>(item: T): T => ({
      ...item,
      createdBy: userUid,
      updatedBy: userUid,
    });
    const toSave = [...plan.leaveMarkers, ...plan.assignments].map(stamp);
    const deleteIds = plan.removals.map((s) => s.id);
    // 한 요청 상한을 넘기면 서버가 통째로 거부한다 — 나눠 보내면 다시 "삭제만 남는" 틈이 생기므로 미리 막는다.
    if (toSave.length + deleteIds.length > MAX_WRITE_BATCH_ITEMS) {
      toast.error(`한 번에 ${MAX_WRITE_BATCH_ITEMS}건까지 적용할 수 있습니다. 연차 날짜를 나눠 적용하세요.`);
      return;
    }
    setApplying(true);
    try {
      // 원래 근무 삭제와 연차 표시·대체 저장을 **한 요청(한 트랜잭션)**으로 보낸다. 예전에는 삭제를 먼저
      // 끝낸 뒤 저장해, 저장이 거부되면(주 52시간 등) 삭제만 남아 근무표에 빈칸이 생겼다(A2-003).
      // 저장을 먼저 하는 순서로는 못 바꾼다 — 연차 표시는 같은 날 원래 근무와 충돌(house-coach-day-conflict)한다.
      await saveHouseCoachShiftsBatch(toSave, { deleteIds });
      toast.success(
        `연차 자동배치를 적용했습니다. 대체 ${plan.assignments.length}건 · 연차 ${plan.leaveMarkers.length}건` +
        (plan.uncovered.length > 0 ? ` (빈칸 ${plan.uncovered.length}건)` : ""),
      );
      onClose();
    } catch (error) {
      // 한 트랜잭션이라 거부되면 아무것도 바뀌지 않는다 — 원래 근무가 그대로라는 것을 함께 알린다.
      toast.error(`${scheduleErrorMessage(error, "적용 중 오류가 발생했습니다")} 근무표는 바뀌지 않았습니다.`);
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
          연차 낸 코치의 근무를 <strong>같은 조 안에서</strong> 주 {WEEKLY_WORK_LIMIT_MINUTES / 60}시간을
          넘기지 않는 코치에게 자동 배정합니다(그 주 근무가 가장 적은 코치 우선).
        </p>

        {adjacentState === "loading" && (
          <p className="text-xs text-gray-400" role="status">달 경계 주의 앞뒤 달 근무를 확인하는 중...</p>
        )}
        {adjacentState === "failed" && (
          <p className="rounded-lg border border-red-300 bg-red-50 p-2.5 text-xs text-red-700" role="alert">
            앞뒤 달 근무를 불러오지 못해 달 경계 주의 주 {WEEKLY_WORK_LIMIT_MINUTES / 60}시간을 저장과 같게
            판정할 수 없습니다. 창을 닫았다가 다시 열어 주세요.
          </p>
        )}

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
              max={`${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`}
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
          <Button size="sm" onClick={handleApply} disabled={applying || adjacentState !== "ready" || leaveRequests.length === 0} className="flex-1">
            {applying ? "적용 중..." : "적용"}
          </Button>
        </div>
      </div>
    </div>
  );
}
