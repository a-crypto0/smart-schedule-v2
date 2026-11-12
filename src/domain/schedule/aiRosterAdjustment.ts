import { resolveDateSpecs } from "@/domain/availability/relativeDate";
import { recomputeScenarioSnapshot } from "@/domain/scenario/scenarioCalc";
import { buildWorkerWeeklyMinutes, checkCandidate } from "@/domain/schedule/autoRosterConstraints";
import type { AutoRosterInput } from "@/domain/schedule/autoRosterTypes";
import type { SoftDailyLimitHit } from "@/domain/schedule/dailyLimitWarning";
import { isScheduleLearningSource, validateScheduleInput } from "@/domain/schedule/scheduleValidation";
import { toMinutes } from "@/domain/schedule/timeMath";
import { carryBreak } from "@/domain/schedule/workCalculation";
import { mergeAnnualUsageContext } from "@/domain/schedule/monthlyUsage";
import { hasRole } from "@/domain/access/roles";
import { computeVouchers, costInVoucher, voucherKindOfService } from "@/domain/voucher/voucherUsage";
import { pad2 } from "@/domain/shared/dateHelpers";
import { validateRosterInstructionResult, type RosterInstruction } from "./rosterInstruction";
import type { Schedule, WorkerAxisShift } from "@/types";

export interface AiRosterChange {
  kind: "add" | "change" | "remove";
  before?: Schedule;
  after?: Schedule;
  sourceText: string;
}

export interface AiRosterAdjustmentPlan {
  snapshot: Schedule[];
  changes: AiRosterChange[];
  skipped: Array<{ date: string; clientId: string; reason: string }>;
  softLimitHits: SoftDailyLimitHit[];
}

const REASONS: Record<string, string> = {
  "overlap-worker": "지원인력의 다른 근무와 시간이 겹칩니다.",
  "overlap-client": "대상자의 다른 근무와 시간이 겹칩니다.",
  "worker-unavailable": "지원인력이 근무할 수 없는 시간입니다.",
  "client-unavailable": "대상자 이용 가능 시간대 밖입니다.",
  "daily-limit": "서비스 일일 한도를 넘습니다.",
  "annual-limit": "돌봄코치 연간 한도를 넘습니다.",
  "weekly-52h": "지원인력의 주간 근무시간 한도를 넘습니다.",
};

function toAxis(schedule: Schedule): WorkerAxisShift {
  return {
    id: schedule.id, date: schedule.date, workerId: schedule.workerId,
    service: schedule.service, startTime: schedule.startTime, endTime: schedule.endTime,
    isOvernightEnd: schedule.isOvernightEnd, hours: schedule.hours,
  };
}

function extendedTime(schedule: Schedule, extraMinutes: number): { endTime: string; isOvernightEnd: boolean } | null {
  const start = toMinutes(schedule.startTime);
  const end = toMinutes(schedule.endTime) + (schedule.isOvernightEnd ? 1440 : 0) + extraMinutes;
  if (end - start >= 1440) return null;
  return { endTime: `${pad2(Math.floor((end % 1440) / 60))}:${pad2(end % 60)}`, isOvernightEnd: end >= 1440 };
}

/** AI는 지시만 해석한다. 근무 변경은 실제 배정·시간·겹침 검사를 통과한 경우에만 초안에 담는다. */
export function buildAiRosterAdjustmentPlan(input: AutoRosterInput, rawInstructions: RosterInstruction[]): AiRosterAdjustmentPlan {
  const prefix = `${input.year}-${pad2(input.month)}-`;
  const clientsById = new Map(input.clients.map((client) => [client.id, client]));
  const workersById = new Map(input.workers.filter((worker) => worker.isActive && hasRole(worker, "worker")).map((worker) => [worker.id, worker]));
  const { instructions } = validateRosterInstructionResult(
    { instructions: rawInstructions, clarification: "" }, new Set(clientsById.keys()), new Set(workersById.keys()),
  );
  const inScope = (schedule: Schedule) => clientsById.has(schedule.clientId) && schedule.date.startsWith(prefix);
  let snapshot = input.existingSchedules.filter((schedule) => inScope(schedule) && !schedule.isPublicHolidaySession).map((schedule) => ({ ...schedule }));
  const fixed = input.existingSchedules.filter((schedule) => !inScope(schedule) && !schedule.isPublicHolidaySession);
  const axisById = new Map(input.workerAxisShifts.map((shift) => [shift.id, shift]));
  input.existingSchedules.filter(isScheduleLearningSource).forEach((schedule) => {
    if (!axisById.has(schedule.id)) axisById.set(schedule.id, toAxis(schedule));
  });
  const changes: AiRosterChange[] = [];
  const skipped: AiRosterAdjustmentPlan["skipped"] = [];
  const softLimitHits: SoftDailyLimitHit[] = [];
  const skip = (instruction: RosterInstruction, date: string, reason: string) => skipped.push({ date, clientId: instruction.clientId, reason });

  for (const instruction of instructions) {
    const client = clientsById.get(instruction.clientId)!;
    const dates = resolveDateSpecs(instruction.dates, input.year, input.month);
    if (dates.length === 0) { skip(instruction, `${input.year}-${pad2(input.month)}`, "요청한 날짜가 이 달에 없습니다."); continue; }
    for (const date of dates) {
      const targets = snapshot.filter((schedule) => schedule.date === date && schedule.clientId === client.id
        && schedule.service === instruction.service && (!instruction.workerId || schedule.workerId === instruction.workerId));
      if (instruction.action !== "add" && targets.length === 0) { skip(instruction, date, "변경할 근무가 없습니다."); continue; }
      // 여러 교대가 있으면 어느 근무를 늘릴지 알 수 없다. 인력을 명시한 요청으로 좁혀야 한다.
      if (instruction.action !== "add" && targets.length > 1) { skip(instruction, date, "해당 날짜에 여러 근무가 있습니다. 지원인력과 시간을 더 구체적으로 요청해주세요."); continue; }
      const before = instruction.action === "add" ? undefined : targets[0];
      if (before && input.lockedScheduleIds?.includes(before.id)) { skip(instruction, date, "확정된 근무라 변경하지 않았습니다."); continue; }
      if (instruction.action === "remove" && before) {
        snapshot = snapshot.filter((schedule) => schedule.id !== before.id);
        axisById.delete(before.id);
        changes.push({ kind: "remove", before, sourceText: instruction.sourceText });
        continue;
      }
      const remaining = snapshot.filter((schedule) => schedule.id !== before?.id);
      const knownForClient = new Set([
        ...(client.assignedStaffIds ?? []),
        ...input.patterns.filter((pattern) => pattern.clientId === client.id && pattern.isActive && pattern.service === instruction.service).map((pattern) => pattern.workerId),
        ...targets.map((schedule) => schedule.workerId),
      ].filter((id) => workersById.has(id)));
      const workerId = instruction.workerId ?? before?.workerId ?? (knownForClient.size === 1 ? [...knownForClient][0] : undefined);
      if (!workerId || !workersById.has(workerId)) { skip(instruction, date, "배정할 지원인력을 특정할 수 없습니다. 이름을 요청에 함께 적어주세요."); continue; }
      const extended = instruction.action === "extend" && before ? extendedTime(before, instruction.extraMinutes!) : undefined;
      if (extended === null) { skip(instruction, date, "연장하면 24시간 이상 근무가 됩니다."); continue; }
      // 월별 불가 정보는 선택한 달만 조회한다. 확인하지 못한 다음 달 시간은 제안하지 않는다.
      if (extended?.isOvernightEnd && Number(date.slice(-2)) === new Date(input.year, input.month, 0).getDate()) {
        skip(instruction, date, "다음 달까지 이어지는 연장은 다음 달 근무 가능 여부를 확인한 뒤 직접 조정해주세요."); continue;
      }
      let id = before?.id ?? `ai-draft-${changes.length}-${date}`;
      while (!before && snapshot.some((schedule) => schedule.id === id)) id += "-new";
      const proposed: Schedule = {
        ...(before ?? { createdAt: "", updatedAt: "", createdBy: "", updatedBy: "" }),
        id, date, clientId: client.id, clientName: client.name,
        service: instruction.service, workerId, workerName: workersById.get(workerId)!.name,
        startTime: instruction.action === "extend" ? before!.startTime : instruction.startTime!,
        endTime: extended?.endTime ?? instruction.endTime!,
        isOvernightEnd: extended?.isOvernightEnd ?? false,
        splitBonusAtMidnight: client.splitBonusAtMidnight ?? false,
        hours: 0, note: before?.note ?? "",
      };
      // 기존 근무의 지정 휴게는 바뀐 시간 안에 여전히 들어갈 때만 남긴다 — before를 펼쳐 실린 옛 값을 덮는다.
      const keptBreak = before ? carryBreak(before, { ...proposed, isOvernightEnd: proposed.isOvernightEnd === true }) : {};
      proposed.breakStart = keptBreak.breakStart;
      proposed.breakEnd = keptBreak.breakEnd;
      const calcInput = { ...proposed, isOvernightEnd: proposed.isOvernightEnd === true };
      try { validateScheduleInput(proposed); }
      catch { skip(instruction, date, "근무 날짜·시간이 올바르지 않습니다."); continue; }
      const axis = [...axisById.values()].filter((shift) => shift.id !== before?.id);
      const planned = [...fixed, ...remaining];
      const checked = checkCandidate(calcInput, {
        planned, workerAxis: axis, clientsById, holidaySet: input.holidaySet,
        monthAvailability: input.monthAvailability, weeklyByWorker: input.weeklyByWorker,
        careCoachAnnual: mergeAnnualUsageContext(input.historySchedules, planned),
        weeklyLimitMinutes: input.options?.weeklyLimitMinutes ?? 52 * 60,
      }, buildWorkerWeeklyMinutes(axis));
      if (!checked.ok || !checked.calc) { skip(instruction, date, REASONS[checked.reason ?? ""] ?? "근무 조건을 충족하지 못했습니다."); continue; }
      const allProposed = recomputeScenarioSnapshot([...planned, proposed], input.holidaySet);
      const next = allProposed.filter(inScope);
      const originalBudgets = computeVouchers(client, [...fixed, ...snapshot].filter((schedule) => schedule.clientId === client.id), input.historySchedules,
        input.year, input.month, prefix, input.monthHolidayNames, input.unitPrices, input.holidaySet);
      const kind = voucherKindOfService(proposed.service);
      if (kind && !originalBudgets.some((budget) => budget.kind === kind)) { skip(instruction, date, "해당 서비스의 바우처 배정이 없습니다."); continue; }
      if (kind === "ltc" && costInVoucher(kind, checked.calc, proposed.service, client, input.unitPrices, date, input.holidaySet) <= 0) {
        skip(instruction, date, "장기요양 단가가 없어 잔여 금액을 확인할 수 없습니다."); continue;
      }
      const nextBudgets = computeVouchers(client, allProposed.filter((schedule) => schedule.clientId === client.id), input.historySchedules,
        input.year, input.month, prefix, input.monthHolidayNames, input.unitPrices, input.holidaySet);
      if (nextBudgets.some((budget) => budget.remaining < -0.01
        && budget.used > (originalBudgets.find((original) => original.kind === budget.kind)?.used ?? 0) + 0.01)) {
        skip(instruction, date, "남은 바우처 배정을 초과합니다."); continue;
      }
      const after = next.find((schedule) => schedule.id === id)!;
      if (before && before.startTime === after.startTime && before.endTime === after.endTime
        && !!before.isOvernightEnd === !!after.isOvernightEnd && before.workerId === after.workerId) continue;
      snapshot = next;
      if (before) axisById.delete(before.id);
      axisById.set(after.id, toAxis(after));
      if (checked.softLimitHit) softLimitHits.push(checked.softLimitHit);
      changes.push({ kind: before ? "change" : "add", ...(before && { before }), after, sourceText: instruction.sourceText });
    }
  }
  // 근무 삭제 뒤에도 공유 가산 캡을 다시 계산해 검토 화면의 현황과 맞춘다.
  snapshot = recomputeScenarioSnapshot([...fixed, ...snapshot], input.holidaySet).filter(inScope);
  return { snapshot, changes: changes.map((change) => ({ ...change, ...(change.after && { after: snapshot.find((schedule) => schedule.id === change.after!.id) ?? change.after }) })), skipped, softLimitHits };
}
