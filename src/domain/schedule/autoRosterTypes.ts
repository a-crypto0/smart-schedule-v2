// src/domain/schedule/autoRosterTypes.ts
// 자동 배치의 입출력 계약. 계산은 autoRosterPlan, 제약은 autoRosterConstraints에 있다.
//
// 설계에서 가장 중요한 결정: 만들지 **못한** 것도 이유와 함께 돌려준다(`skipped`).
// 사회복지사가 "왜 이 날은 안 채워졌지?"를 물을 수 없으면 결과를 믿지 못하고, 믿지 못하면
// 결국 손으로 다시 짠다. 채운 것보다 못 채운 이유가 더 자주 읽히는 화면이다.

import type { SoftDailyLimitHit } from "@/domain/schedule/dailyLimitWarning";
import type {
  Client,
  MonthAvailability,
  Pattern,
  Schedule,
  ScheduleWriteInput,
  UnitPrice,
  WeeklyWindows,
  Worker,
  WorkerAxisShift,
} from "@/types";
import type { VoucherKind } from "@/domain/voucher/voucherUsage";

/** 못 만든 이유. 화면이 사람이 읽을 문구로 옮긴다. */
export type SkipReason =
  | "overlap-worker"        // 그 인력이 그 시간에 이미 다른 근무
  | "overlap-client"        // 그 대상자가 그 시간에 이미 다른 근무
  | "daily-limit"           // 일 한도(시니어 3h 등) 초과
  | "annual-limit"          // 돌봄코치 연간 한도 초과
  | "budget-exhausted"      // 남은 월 배정으로는 못 넣음
  | "worker-unavailable"    // 인력 근무 불가(월별 불가 또는 상시 요일 밖)
  | "client-unavailable"    // 대상자 이용 가능 시간대 밖
  | "weekly-52h"            // 주 52시간 초과
  | "no-session-length"     // 1회 이용시간을 정할 근거가 없음(패턴·이력·입력값 모두 없음)
  | "no-worker"             // 배정 가능한 담당 인력이 없음
  | "locked";               // 잠긴 근무라 건드리지 않음

export interface SkippedItem {
  date: string;
  clientId: string;
  clientName: string;
  reason: SkipReason;
}

/** 만들 근무 1건 + 왜 만들었는지. */
export interface PlannedItem {
  write: ScheduleWriteInput;
  /** 화면에 그대로 보여줄 근거. "패턴 유지" · "잔여 채움(서울시)" · "○○ 대신" 등 */
  reason: string;
  /** 대체 배정이면 원래 담당 인력 — 사회복지사가 바뀐 것을 알아채야 한다. */
  replacedWorkerId?: string;
}

export interface BudgetDelta {
  clientId: string;
  clientName: string;
  kind: VoucherKind;
  label: string;
  unit: "hours" | "won";
  before: number;
  after: number;
  /** 그 달에 소멸하는 배정인가(이월되지 않는가). 채우는 순서를 정하는 근거다. */
  expiring: boolean;
}

export interface WeeklyWarning {
  workerId: string;
  workerName: string;
  weekKey: string;
  minutes: number;
}

/** 한 가지 제안(1안 또는 2안). */
export interface AutoRosterStage {
  additions: PlannedItem[];
  skipped: SkippedItem[];
  budgets: BudgetDelta[];
  weeklyWarnings: WeeklyWarning[];
  /** 소프트 일일 한도(활동지원 12h·방문형 8h) 초과 — 제안에 **남아 있는** 근무의 것만. */
  softLimitHits: SoftDailyLimitHit[];
}

export interface AutoRosterPlan {
  /** 1안 — 기존 패턴을 그대로 두고 빈 날짜만 채운다. */
  stage1: AutoRosterStage;
  /**
   * 2안 — 1안 뒤에도 **소멸 배정** 잔여가 임계치 이상일 때만 만든다.
   * 담당 인력이 안 되는 날 다른 인력으로 대체하는 것까지 포함한다.
   * 임계치를 두는 이유: 30분 잔여 때문에 근무 5건을 흔드는 제안은 아무도 쓰지 않는다.
   */
  stage2: AutoRosterStage | null;
}

export interface AutoRosterOptions {
  /**
   * 배정을 100% 소진하지 않고 남길 비율(0~1). 기본 0.02.
   * ⚠️ 가산은 서버가 근무자·하루 4시간 공유 캡으로 **재배분**하므로 여기 계산은 추정치다
   * (patternBudgetPlan도 같은 이유로 경고를 달고 있다). 여유 없이 가득 채우면 저장 후
   * 체계적으로 배정 초과가 난다.
   */
  budgetSafetyRatio?: number;
  /** 주 근로시간 상한(분). 기본 52시간. */
  weeklyLimitMinutes?: number;
  /** 2안을 만들 소멸 잔여 임계치(시간). 기본 4h. */
  stage2ThresholdHours?: number;
  /** 저장 메타용 시각(테스트 고정용). */
  now?: string;
}

export interface AutoRosterInput {
  year: number;
  /** 1~12 */
  month: number;
  clients: Client[];
  workers: Worker[];
  patterns: Pattern[];
  /** 이번 달 ±2일 근무(대상자 축) — 자정 분할 형제까지 포함해야 한다. */
  existingSchedules: Schedule[];
  /** 인력 축 근무 — 담당 밖 대상자의 것도 포함(`/api/schedules/by-workers`). */
  workerAxisShifts: WorkerAxisShift[];
  /** 연초~전월 근무 — 이월·돌봄코치 연간·1회 이용시간 유추용. */
  historySchedules: Schedule[];
  holidaySet: Set<string>;
  monthHolidayNames: string[];
  unitPrices: UnitPrice[];
  monthAvailability: MonthAvailability | undefined;
  weeklyByWorker: Record<string, WeeklyWindows>;
  /** 사람이 확정해 자동 배치가 건드리면 안 되는 근무 id. */
  lockedScheduleIds?: string[];
  options?: AutoRosterOptions;
}
