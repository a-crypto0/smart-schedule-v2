// src/domain/schedule/scheduleRecalcApi.ts
// 관리 › 데이터 '근무 다시 계산'(`POST /api/admin/schedule-recalc`)의 요청·응답 모양 — 서버 라우트와 화면 서비스가 같은 타입을 쓴다.
// 시간 단위는 h, 날짜는 YYYY-MM-DD, 달은 YYYY-MM.
import type { ClientAnnualOverLimit, WorkerMonthlyOverCap } from "@/domain/schedule/careCoachLimitReport";

/**
 * 고칠 근무의 날짜 — 범위(관리 › 데이터: 이 날짜에 걸친 근무, 전날 밤 시작해 넘어온 근무 포함, 양 끝 포함) 또는 날짜 목록(공휴일 변경 —
 * 서버가 가까운 날짜끼리 묶어 범위마다 읽는다, `recalcRangesForDates`).
 */
export type ScheduleRecalcScope =
  | { from: string; to: string; dates?: undefined }
  | { dates: string[]; from?: undefined; to?: undefined };

export type ScheduleRecalcInput = ScheduleRecalcScope & {
  services: string[];
  /**
   * 이 대상자의 근무만(자정 분할 변경). 활동지원·자부담은 같은 인력의 다른 대상자 근무와 일 4h 캡을 나눠 가져, 그 몫이 바뀌면 함께 고친다.
   */
  clientId?: string;
};

export type ScheduleRecalcRequest = ScheduleRecalcInput & {
  /** 없거나 false면 미리 보기(읽기만) */
  apply?: boolean;
};

/** 미리 보기 목록에 싣는 근무 수 — 건수·서비스별 수는 전부 센다. */
export const SCHEDULE_RECALC_PREVIEW_ITEM_LIMIT = 200;

export interface ScheduleRecalcPreviewItem {
  id: string;
  date: string;
  service: string;
  clientName: string;
  workerName: string;
  startTime: string;
  endTime: string;
  hoursBefore: number;
  hoursAfter: number;
  bonusBefore: number;
  bonusAfter: number;
  /** 값은 그대로이고 근무에 남은 자정 분할 사본만 대상자 설정에 맞춘다 */
  splitOnly: boolean;
}

export interface ScheduleRecalcPreview {
  applied: false;
  /** 읽은 근무(앞뒤 여유 포함) */
  readCount: number;
  changeCount: number;
  byService: Record<string, number>;
  months: string[];
  /** 날짜·시작 시각 순으로 앞에서부터 `SCHEDULE_RECALC_PREVIEW_ITEM_LIMIT`건 */
  items: ScheduleRecalcPreviewItem[];
  /** 돌봄코치 한도 알림(설계 E41 — 고치지 않는다) */
  warnings: {
    workerMonthly: Array<WorkerMonthlyOverCap & { workerName: string }>;
    clientAnnual: Array<ClientAnnualOverLimit & { clientName: string }>;
    /** 알림을 계산하지 못했다 — 미리 보기는 그대로다 */
    failed: boolean;
    workerMonthlyLimitHours: number;
  };
}

export interface ScheduleRecalcResult {
  applied: true;
  /** 실행 때 다시 계획한 건수 */
  changeCount: number;
  updatedCount: number;
  /** 그 사이 누가 근무를 고쳐 쓰지 않은 근무 — 다시 실행하면 그때 값으로 고친다 */
  skippedCount: number;
  months: string[];
}
