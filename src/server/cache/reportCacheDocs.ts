// src/server/cache/reportCacheDocs.ts
// 보고서 캐시(`reportCaches/*`)와 캐시 게이트(`reportSources/*`) 문서의 저장 모양(설계 D2-01).
// 사전 `docs/설계-체계/03-데이터사전-파생.md`의 필드 표가 이 타입들과 대조된다 — 필드를 늘리면 사전도 함께 고친다.
import type { PayrollSummary } from "@/domain/payroll/payroll";
import type { SelfPaySummary } from "@/domain/payroll/selfPay";
import type { MonthlyUsageEntry } from "@/domain/schedule/monthlyUsage";
import type { ISOTimestamp, Schedule } from "@/types";

/** `reportSources/{kind}-{key}` — 원본이 바뀐 커밋 수. **문서가 없으면 0**이다. 증가만 한다(`FieldValue.increment`). */
export interface ReportSourceDoc {
  version: number;
  updatedAt: ISOTimestamp;
}

/**
 * `reportSources/schedules-{YYYY-MM}` — 조직 월 게이트. 대상자 맵을 함께 싣는다
 * (모양·안전장치의 정본: `src/server/cache/scheduleMonthGate.ts` 머리 주석).
 */
export interface ScheduleMonthGateDoc extends ReportSourceDoc {
  /** 대상자 맵을 함께 올린 횟수 — `version − trackedVersion`이 대상자를 모르는 변경 수. */
  trackedVersion?: number;
  clients?: Record<string, number>;
}

/** 월 사용량 캐시에 함께 저장해 두는 조직 월 게이트 상태. */
export interface ScheduleMonthGateSnapshot {
  /** `version − trackedVersion` — 대상자를 모르는 변경의 누적 수. */
  untracked: number;
  clients: Record<string, number>;
}

/** `reportCaches/{id}` — 모든 캐시 문서가 함께 갖는 필드. 계산 **전**에 읽은 게이트를 찍고, 지금 게이트와 같을 때만 쓴다. */
export interface ReportCacheDocBase {
  scope: "payroll" | "selfPay" | "clientMonth" | "workerMonth" | "monthlyUsage";
  year: number;
  month: number;
  /** 본문 모양의 판 — 다르면 미스(캐시마다 상수 — `src/server/cache/reportCache.ts`·`src/server/cache/monthlyUsageCache.ts`). */
  schemaVersion: number;
  /** 게이트 id → 계산 전에 읽은 버전. 키 집합·값이 모두 같아야 히트다. */
  sourceVersions: Record<string, number>;
  computedAt: ISOTimestamp;
}

/** `reportCaches/payroll-{YYYY-MM}` — 급여 요약. 1 MiB를 넘으면 쓰기를 건너뛴다(오류 아님). */
export interface PayrollCacheDoc extends ReportCacheDocBase {
  scope: "payroll";
  summary: PayrollSummary;
}

/** `reportCaches/selfPay-{YYYY-MM}` — 자부담 요약. */
export interface SelfPayCacheDoc extends ReportCacheDocBase {
  scope: "selfPay";
  summary: SelfPaySummary;
}

/** `reportCaches/clientMonth-{clientId}-{YYYY-MM}` — 대상자-월 근무(그 달 ±1일). 빌더와 write-through가 같은 모양을 쓴다. */
export interface ClientMonthCacheDoc extends ReportCacheDocBase {
  scope: "clientMonth";
  clientId: string;
  schedules: Schedule[];
}

/** `reportCaches/workerMonth-{uid}-{YYYY-MM}` — 근무자-월 근무(그 달 ±1일). */
export interface WorkerMonthCacheDoc extends ReportCacheDocBase {
  scope: "workerMonth";
  workerId: string;
  schedules: Schedule[];
}

/** `reportCaches/monthlyUsage-{YYYY-MM}` — 그 달 대상자·서비스별 사용량(현황 이월). */
export interface MonthlyUsageCacheDoc extends ReportCacheDocBase {
  scope: "monthlyUsage";
  entries: MonthlyUsageEntry[];
  /** 계산 때의 조직 월 게이트 — 다음 미스에서 바뀐 대상자만 다시 읽는다. 이 기능 이전 캐시에는 없다(전체 재계산). */
  gates?: Record<string, ScheduleMonthGateSnapshot>;
  /** 운영 확인용 — 이 캐시를 어떻게 만들었나(전체 재계산이 잦으면 게이트 증가 누락을 의심한다). */
  recompute: { mode: "clients"; clients: number } | { mode: "full" };
}

export type ReportCacheDoc = PayrollCacheDoc | SelfPayCacheDoc | ClientMonthCacheDoc | WorkerMonthCacheDoc | MonthlyUsageCacheDoc;
