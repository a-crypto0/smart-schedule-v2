// src/server/schedules/scheduleCacheBumps.ts
// 근무 문서를 바꾼 쓰기가 **같은 커밋에** 함께 올리는 캐시 무효화 — 계획(어느 문서를 몇 건)과 실행을 한 곳에.
//
// 근무 1건이 바뀌면 네 축이 함께 낡는다:
// - `reportSources/schedules-{YYYY-MM}` — 조직 월 게이트(급여·자부담·현황 이월). 대상자 맵을 함께 싣는다(`scheduleMonthGate`).
// - `reportSources/schedulesWorker-{workerId}-{YYYY-MM}` — 지원인력 본인 월 근무 캐시(`/mine`).
// - `reportSources/schedulesClient-{clientId}-{YYYY-MM}` — 대상자 월 근무 캐시(달력 `by-clients`).
// - `scheduleVersions/{clientId}` — 열려 있는 달력이 듣는 신호(월별 카운터 — `scheduleVersions`).
// 저장(POST)·삭제(DELETE)·마이그레이션(`scripts/lib/migrationRunner.ts`)이 이 넷을 따로 조립하던 것을 모았다(A3-040).
// 축을 늘리면 여기 하나만 고친다 — 예전 마이그레이션 헬퍼는 첫 축만 올려 달력이 옛 값을 줬다.
//
// ⚠️ 넘기는 근무는 저장 항목 + **수정 전 문서** + **가산 재배분으로 바뀐 형제**까지다. 빠지면 그 대상자·달의
//    캐시와 신호가 낡는다(수정으로 근무자·대상자·날짜가 바뀌었을 수 있고, 12/31 형제가 1/1 저장으로 바뀔 수 있다).
// ⚠️ 실행은 원본 쓰기와 **같은 transaction/batch**에서 한다 — 따로 두면 저장은 됐는데 화면이 갱신되지 않는다.
import type { Firestore, MergeSetWriter } from "@/server/firebase/firestore";
import {
  clientMonthSourceKeys,
  queueReportSourceBumps,
  workerMonthSourceKeys,
  type ReportSourceKind,
} from "@/server/cache/reportCache";
import { queueScheduleMonthGateBumps } from "@/server/cache/scheduleMonthGate";
import { queueScheduleVersionBumps } from "@/server/schedules/scheduleVersions";

/** 무효화에 필요한 근무의 세 축. 근무 문서·저장 입력을 그대로 넘겨도 된다. */
export interface ScheduleCacheBumpSource {
  clientId?: string | null;
  workerId?: string | null;
  date?: string | null;
}

/** 쓰기 1건. 조직 월·신호는 그 달·그 대상자의 근무를 함께 들고 있다(대상자 맵·월별 카운터를 만든다). */
export type ScheduleCacheBump =
  | { kind: "orgMonth"; month: string; entries: ScheduleCacheBumpSource[] }
  | { kind: "source"; source: ReportSourceKind; key: string }
  | { kind: "signal"; clientId: string; entries: ScheduleCacheBumpSource[] };

export interface ScheduleCacheBumpPlan {
  /** 항목 1개 = 쓰기 1건. 순서: 조직 월 → 근무자 월 → 대상자 월 → 추가 소스 → 신호(트랜잭션 안의 순서는 결과와 무관하다). */
  bumps: ScheduleCacheBump[];
  /** 조직 월 게이트를 올리는 달(처음 나온 순) — 저장·삭제 응답의 `affectedMonths`(브라우저 이월 캐시를 지울 달). */
  months: string[];
}

function hasMonth(date: string | null | undefined): date is string {
  return typeof date === "string" && date.length >= 7;
}

/**
 * 바뀐 근무들로 무효화 계획을 세운다. 같은 문서는 한 번만 쓴다.
 *
 * - 조직 월: 날짜가 있는 근무의 달마다 1건. 대상자 없는 근무가 섞인 달은 대상자 맵을 올리지 않는다(`scheduleMonthGate`).
 * - 근무자·대상자 월: 그 축과 날짜가 다 있는 근무만(`workerMonthSourceKeys`·`clientMonthSourceKeys`).
 * - 신호: 대상자마다 1건. 날짜 없는 근무만 있으면 월을 모르는 변경으로 올린다(`scheduleVersions`).
 * - `extraSources`: 같은 커밋에 함께 올릴 다른 소스(마이그레이션의 개명 캐시 등).
 */
export function planScheduleCacheBumps(
  sources: Iterable<ScheduleCacheBumpSource>,
  extraSources: Array<{ kind: ReportSourceKind; key: string }> = [],
): ScheduleCacheBumpPlan {
  const list = [...sources];
  const byMonth = new Map<string, ScheduleCacheBumpSource[]>();
  const byClient = new Map<string, ScheduleCacheBumpSource[]>();
  for (const entry of list) {
    if (hasMonth(entry.date)) {
      const month = entry.date.slice(0, 7);
      byMonth.set(month, [...(byMonth.get(month) ?? []), entry]);
    }
    if (entry.clientId) byClient.set(entry.clientId, [...(byClient.get(entry.clientId) ?? []), entry]);
  }

  const sourceBumps: ScheduleCacheBump[] = [];
  const seenSources = new Set<string>();
  const addSource = (source: ReportSourceKind, key: string) => {
    const id = `${source}-${key}`;
    if (key.length === 0 || seenSources.has(id)) return;
    seenSources.add(id);
    sourceBumps.push({ kind: "source", source, key });
  };
  workerMonthSourceKeys(list).forEach((key) => addSource("schedulesWorker", key));
  clientMonthSourceKeys(list).forEach((key) => addSource("schedulesClient", key));
  extraSources.forEach(({ kind, key }) => addSource(kind, key));

  return {
    bumps: [
      ...[...byMonth].map(([month, entries]) => ({ kind: "orgMonth" as const, month, entries })),
      ...sourceBumps,
      ...[...byClient].map(([clientId, entries]) => ({ kind: "signal" as const, clientId, entries })),
    ],
    months: [...byMonth.keys()],
  };
}

/**
 * 계획이 올리는 대상자-월 게이트(`schedulesClient`)의 키(`{대상자}-{YYYY-MM}`) — 저장·삭제 트랜잭션이 이 대상자-월 캐시를 고쳐 쓴다
 * (`clientMonthWriteThrough.ts`). 계획과 같은 목록이라 "올리는 게이트"와 "고쳐 쓸 캐시"가 갈라지지 않는다.
 */
export function bumpedClientMonthKeys(bumps: readonly ScheduleCacheBump[]): string[] {
  return bumps.flatMap((bump) => (bump.kind === "source" && bump.source === "schedulesClient" ? [bump.key] : []));
}

/** 이 계획(또는 그 일부)이 내는 쓰기 수 — 커밋 전 쓰기 상한 검사에 더한다. */
export function scheduleCacheBumpWrites(bumps: readonly ScheduleCacheBump[]): number {
  return bumps.length;
}

/**
 * 계획을 writer에 싣는다 — 항목 1개가 정확히 쓰기 1건이다(그래서 `scheduleCacheBumpWrites`가 실제 쓰기 수와 같다).
 * 일부만 넘겨도 된다(마이그레이션은 batch 상한에 맞춰 나눠 싣는다).
 */
export function queueScheduleCacheBumps(
  writer: MergeSetWriter,
  db: Firestore,
  bumps: Iterable<ScheduleCacheBump>,
  now: string,
): void {
  for (const bump of bumps) {
    if (bump.kind === "orgMonth") queueScheduleMonthGateBumps(writer, db, bump.entries, now);
    else if (bump.kind === "source") queueReportSourceBumps(writer, db, bump.source, [bump.key], now);
    else queueScheduleVersionBumps(writer, db, bump.entries, now);
  }
}
