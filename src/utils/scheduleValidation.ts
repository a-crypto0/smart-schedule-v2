// src/utils/scheduleValidation.ts
// 근무 저장 사전검증(겹침·일일 한도·돌봄코치 연간 한도·시니어 세션 소프트한도)을
// 한곳에 모은 순수 로직. 기존에 ScheduleModal.handleSave / UnifiedCalendar.handleDragEnd /
// api/schedules/route.ts 세 곳이 같은 헬퍼(overlap·workCalculation·scheduleMutation)를
// 각자 재배선하며 미세하게 갈라져 있던 것을 단일 계약으로 통합한다. 정본은 서버 route.
//
// 이 모듈은 계산에 필요한 값(effectiveHours·연간 사용량·세션 수 등)을 호출부가 이미
// 구한 상태로 받는다. calcWork/공휴일 조회 같은 부수효과·환경 의존은 호출부에 남겨
// 여기서는 순수하게 유지한다(테스트 용이). 각 검사는 개별로도, 합성 함수로도 쓸 수 있다.
import {
  checkClientOverlap,
  checkWorkerOverlap,
  type TimeSlot,
} from "./overlap";
import { getDailyLimitHours, isDailyLimitHard } from "./workCalculation";

/** 저장이 거부되는 하드 오류 코드 — 서버 route가 throw하는 코드와 동일하게 맞춘다. */
export type ScheduleHardErrorCode =
  | "schedule-overlap"
  | "daily-limit-exceeded"
  | "annual-limit-exceeded";

/** 저장은 진행하되 사용자에게 알리는 소프트 경고 코드. */
export type ScheduleWarningCode =
  | "daily-limit-warning"
  | "senior-session-warning";

export interface ScheduleIssue<Code extends string> {
  code: Code;
  /** 사용자에게 바로 보여줄 수 있는 한국어 문구. */
  message: string;
}

export type ScheduleHardError = ScheduleIssue<ScheduleHardErrorCode>;
export type ScheduleWarning = ScheduleIssue<ScheduleWarningCode>;

/** 검증 대상·기존 근무 공통 형태(overlap의 TimeSlot + 한도 계산용 hours). */
export interface ScheduleForValidation extends TimeSlot {
  hours?: number;
}

/** 겹침 검사 결과: 지원인력/대상자 어느 쪽이 겹쳤는지 함께 돌려준다. */
export interface OverlapCheckResult {
  hasOverlap: boolean;
  kind?: "worker" | "client";
  message: string;
}

/**
 * 지원인력·대상자 시간 겹침 검사.
 * 지원인력 겹침은 `extraWorkerSlots`(예: 본인 주거코치 근무)까지 함께 본다 —
 * 서버 route는 항상 포함한다. 클라이언트 사전검증은 상황에 따라 생략할 수 있다.
 */
export function checkScheduleOverlaps(
  candidate: TimeSlot,
  existing: TimeSlot[],
  extraWorkerSlots: TimeSlot[] = [],
): OverlapCheckResult {
  const worker = checkWorkerOverlap(candidate, [...existing, ...extraWorkerSlots]);
  if (worker.hasOverlap) return { hasOverlap: true, kind: "worker", message: worker.message };
  const client = checkClientOverlap(candidate, existing);
  if (client.hasOverlap) return { hasOverlap: true, kind: "client", message: client.message };
  return { hasOverlap: false, message: "" };
}

/**
 * 주거코치 근무를 지원인력 겹침 검사용 슬롯으로 변환한다.
 * 겸직(주거코치+지원인력) 이중배정 방지 — 같은 사람은 coachId==workerId로 겹침 판정,
 * 대상자는 sentinel("house-coach")로 두어 대상자 겹침에는 걸리지 않게 한다.
 * 서버 route(api/schedules)의 coachShiftSlots 매핑과 동일.
 */
export function houseCoachShiftToWorkerSlot(shift: {
  id?: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd?: boolean;
  coachId: string;
}): TimeSlot {
  return {
    date: shift.date,
    startTime: shift.startTime,
    endTime: shift.endTime,
    isOvernightEnd: shift.isOvernightEnd ?? false,
    workerId: shift.coachId,
    clientId: "house-coach",
    id: shift.id ? `coach:${shift.id}` : undefined,
  };
}

export interface DailyLimitCheckResult {
  /** 한도가 있고 초과했는가. */
  exceeded: boolean;
  /** 초과 시 이 서비스의 한도가 하드(차단)인가. */
  hard: boolean;
  limitHours?: number;
  currentHours: number;
  message: string;
}

/**
 * 같은 근무자·같은 날짜·같은 서비스의 기존 시간 합 + 신규 effectiveHours가
 * 서비스 일일 한도를 넘는지 검사. 한도가 없는 서비스는 항상 미초과.
 * candidate.id가 있으면(수정) 자기 자신은 합산에서 제외한다.
 */
export function checkDailyLimit(
  candidate: ScheduleForValidation,
  effectiveHours: number,
  existing: ScheduleForValidation[],
): DailyLimitCheckResult {
  const limitHours = getDailyLimitHours(candidate.service ?? "");
  if (limitHours === undefined) {
    return { exceeded: false, hard: false, currentHours: 0, message: "" };
  }
  const currentHours = existing
    .filter(
      (s) =>
        s.id !== candidate.id &&
        s.date === candidate.date &&
        s.workerId === candidate.workerId &&
        s.service === candidate.service,
    )
    .reduce((sum, s) => sum + (s.hours ?? 0), 0);
  const exceeded = currentHours + effectiveHours > limitHours;
  const hard = exceeded && isDailyLimitHard(candidate.service ?? "");
  return {
    exceeded,
    hard,
    limitHours,
    currentHours,
    message: exceeded
      ? `일일 ${limitHours}시간을 초과합니다. (현재 ${currentHours}시간 + 신규 ${effectiveHours.toFixed(1)}시간)`
      : "",
  };
}

export interface CareCoachAnnualInput {
  /** 대상자의 돌봄코치 연간 한도(시간). scheduleMutation.resolveCareCoachAnnualLimit로 구한 값. */
  annualLimit: number;
  /** candidate 제외, 해당 연도 이미 사용한 돌봄코치 시간. calcCareCoachUsedHours로 구한 값. */
  usedHours: number;
}

/**
 * 돌봄코치 연간 한도 초과 여부(하드). service가 "돌봄코치"가 아니면 항상 미초과.
 */
export function checkCareCoachAnnual(
  candidate: ScheduleForValidation,
  effectiveHours: number,
  input: CareCoachAnnualInput,
): { exceeded: boolean; remainingHours: number; message: string } {
  if (candidate.service !== "돌봄코치") {
    return { exceeded: false, remainingHours: input.annualLimit - input.usedHours, message: "" };
  }
  const remainingHours = input.annualLimit - input.usedHours;
  const exceeded = input.usedHours + effectiveHours > input.annualLimit;
  return {
    exceeded,
    remainingHours,
    message: exceeded
      ? `연간 한도 ${input.annualLimit}시간을 초과합니다. (남은 시간 ${remainingHours.toFixed(1)}시간)`
      : "",
  };
}

export interface SeniorSessionInput {
  /** candidate 제외, 이번 달 시니어 월-금 회차 수. workCalculation.getSeniorSessionCount로 구한 값. */
  sessionCount: number;
  /** 대상자 시니어 세션 한도(기본 20). */
  sessionLimit: number;
}

/**
 * 시니어 월-금 회차 소프트 한도. service가 "시니어"가 아니면 경고 없음.
 * 한도 이상이면 경고만 — 저장은 막지 않는다.
 */
export function checkSeniorSessionSoftLimit(
  candidate: ScheduleForValidation,
  input: SeniorSessionInput,
): { exceeded: boolean; message: string } {
  if (candidate.service !== "시니어") return { exceeded: false, message: "" };
  const exceeded = input.sessionCount >= input.sessionLimit;
  return {
    exceeded,
    message: exceeded
      ? `시니어 월-금 회차 한도(${input.sessionLimit}회) 도달했습니다. 필요시 조정 가능합니다.`
      : "",
  };
}

export interface ValidateScheduleInput {
  /** 신규/수정 근무. 수정이면 id를 채워 자기 자신을 검사에서 제외한다. */
  candidate: ScheduleForValidation;
  /** calcWork(...).effectiveHours — 호출부가 공휴일 세트로 미리 계산해 전달. */
  effectiveHours: number;
  /** 겹침·일일한도 검사에 쓰는 같은 창(같은 날짜 ±1일 등) 기존 근무. */
  existing: ScheduleForValidation[];
  /** 지원인력 겹침에만 추가로 포함할 슬롯(예: 본인 주거코치 근무). 서버는 항상 전달. */
  extraWorkerSlots?: TimeSlot[];
  /** 돌봄코치 연간 한도 검사를 켤 때만 전달. */
  careCoach?: CareCoachAnnualInput;
  /** 시니어 세션 소프트 경고를 켤 때만 전달. */
  senior?: SeniorSessionInput;
}

export interface ScheduleValidationResult {
  /** 하드 오류가 없으면 true(저장 가능). */
  ok: boolean;
  /** 첫 하드 오류(있으면 저장 차단). 서버 순서(겹침→일일→연간)로 판정. */
  hardError?: ScheduleHardError;
  /** 저장은 진행하되 사용자에게 알릴 경고들. */
  warnings: ScheduleWarning[];
}

/**
 * 근무 저장 사전검증 합성. 서버 route와 동일한 순서(겹침 → 일일 한도 → 연간 한도)로
 * 하드 오류를 판정하고, 소프트 한도(일일 soft·시니어 세션)는 경고로 모은다.
 * careCoach/senior는 호출부가 해당 검사를 켤 때만 전달한다(넘기지 않으면 그 검사 생략).
 */
export function validateSchedule(input: ValidateScheduleInput): ScheduleValidationResult {
  const { candidate, effectiveHours, existing, extraWorkerSlots = [], careCoach, senior } = input;
  const warnings: ScheduleWarning[] = [];

  const overlap = checkScheduleOverlaps(candidate, existing, extraWorkerSlots);
  if (overlap.hasOverlap) {
    return { ok: false, hardError: { code: "schedule-overlap", message: overlap.message }, warnings };
  }

  const daily = checkDailyLimit(candidate, effectiveHours, existing);
  if (daily.exceeded) {
    if (daily.hard) {
      return { ok: false, hardError: { code: "daily-limit-exceeded", message: daily.message }, warnings };
    }
    warnings.push({ code: "daily-limit-warning", message: daily.message });
  }

  if (careCoach) {
    const annual = checkCareCoachAnnual(candidate, effectiveHours, careCoach);
    if (annual.exceeded) {
      return { ok: false, hardError: { code: "annual-limit-exceeded", message: annual.message }, warnings };
    }
  }

  if (senior) {
    const seniorResult = checkSeniorSessionSoftLimit(candidate, senior);
    if (seniorResult.exceeded) {
      warnings.push({ code: "senior-session-warning", message: seniorResult.message });
    }
  }

  return { ok: true, warnings };
}
