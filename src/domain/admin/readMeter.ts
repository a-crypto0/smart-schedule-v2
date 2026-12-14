// src/domain/admin/readMeter.ts
// 읽기 계측기(설계 D7-03 · E43)의 순수 규칙 — 서버 라우트와 브라우저 리스너가 하루 동안 읽은 수를 라벨별로 모아 `readMeter/{YYYY-MM-DD}`에 더한다.
// 하루는 무료 한도와 같은 태평양 자정 기준(`quotaDayKey`). 못 세는 몫(rules `get()`·30분 넘은 재연결의 재과금)은 Cloud Monitoring 총량에서
// 두 계측의 합을 뺀 나머지로 본다(`unmeteredReads`).

/** 인스턴스·탭이 모은 수를 보내는 간격. 쓰기는 인스턴스마다 이 간격에 1건 이하다. */
export const READ_METER_FLUSH_INTERVAL_MS = 5 * 60_000;

/** 같은 사람의 보고 간격 하한 — 탭 여럿·화면 떠남이 겹쳐도 몇 건이다. 브라우저는 그 안에 보내지 않고, 서버는 그 안의 거듭 보고를 버린다. */
export const READ_METER_MIN_REPORT_INTERVAL_MS = 20_000;

/** 브라우저가 한 번에 보내는 라벨 하나의 값 상한 — 잘못되거나 부풀린 보고가 하루 합을 흔들지 않게 자른다. */
export const BROWSER_METER_MAX_PER_LABEL = 20_000;

/**
 * 브라우저 리스너 라벨 — 서비스의 `listenMetered`가 붙이고 서버 보고 라우트가 이 목록 밖은 버린다.
 * 라벨은 '무엇을 듣는지'다(같은 라벨을 여러 화면이 쓰면 합쳐 센다). 새 리스너는 여기에 먼저 넣는다.
 */
export const BROWSER_METER_LABELS = [
  "auditLogs.recent",
  "clients.active",
  "clients.assigned",
  "clients.inactive",
  "clients.team",
  "directories.clients",
  "directories.workers",
  "holidayIndex.years",
  "holidays.range",
  "holidays.year",
  "houseCoachConfig",
  "houseCoachPayroll",
  "houseCoachShifts.month",
  "monthlyRates.month",
  "patterns.active",
  "patterns.all",
  "patterns.byClients",
  "scenarios.month",
  "scheduleVersions.byClients",
  "schedules.byClients",
  "schedules.byWorker",
  "schedules.dateRange",
  "staffAttendance.year",
  "staffLeaveEntitlements",
  "teamConfig",
  "todos.byClients",
  "todos.dateRange",
  "unitPrices.year",
  "users.adminAndStaff",
  "users.all",
  "users.pendingApproval",
  "users.staffAndWorkers",
  "users.workersFallback",
] as const;

export type BrowserMeterLabel = (typeof BROWSER_METER_LABELS)[number];

/** 리스너 하나의 몫 — 처음 서버에서 받은 결과 수(빈 결과도 1)와 그 뒤 서버가 보낸 바뀐 문서 수. 캐시에서 온 스냅샷은 세지 않는다. */
export interface ListenerReads {
  first: number;
  changes: number;
}

export type BrowserMeterReport = Partial<Record<BrowserMeterLabel, ListenerReads>>;

const LABEL_SET: ReadonlySet<string> = new Set(BROWSER_METER_LABELS);

function boundedCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(BROWSER_METER_MAX_PER_LABEL, Math.floor(value));
}

/**
 * 브라우저 보고 본문 `{ listeners: { 라벨: { first, changes } } }`를 읽는다 — 목록 밖 라벨·숫자가 아닌 값은 버리고 값마다 상한으로 자른다.
 * 남는 것이 없으면 null(보고 라우트는 아무것도 더하지 않는다).
 */
export function parseBrowserMeterReport(body: unknown): BrowserMeterReport | null {
  if (!body || typeof body !== "object") return null;
  const listeners = (body as { listeners?: unknown }).listeners;
  if (!listeners || typeof listeners !== "object" || Array.isArray(listeners)) return null;
  const report: BrowserMeterReport = {};
  for (const [label, value] of Object.entries(listeners as Record<string, unknown>)) {
    if (!LABEL_SET.has(label) || !value || typeof value !== "object") continue;
    const first = boundedCount((value as { first?: unknown }).first);
    const changes = boundedCount((value as { changes?: unknown }).changes);
    if (first + changes > 0) report[label as BrowserMeterLabel] = { first, changes };
  }
  return Object.keys(report).length > 0 ? report : null;
}

/**
 * 하루 계측 문서 `readMeter/{YYYY-MM-DD}`(태평양 날짜)의 저장 모양 — 서버 인스턴스가 5분마다 병합해 더한다(increment).
 * 사전 `docs/설계-체계/03-데이터사전-파생.md`가 이 타입과 맞는다.
 */
export interface ReadMeterDayDoc {
  /** `"메서드 경로"`(예: `"POST /api/schedules"`, 요청 밖은 `"(라우트 밖)"`) → 그날 Admin SDK 읽기 수. */
  server?: Record<string, number>;
  /** 리스너 라벨 → 처음·변경 수. */
  browser?: Record<string, ListenerReads>;
  /** 마지막으로 더한 시각(ISO) — 판정에 쓰지 않는다. */
  updatedAt: string;
}

/** 카드가 읽어 쓰는 모양 — 서버는 `"메서드 경로"` 키에 읽기 수, 브라우저는 라벨마다 처음·변경 수. */
export interface ReadMeterTotals {
  server: Record<string, number>;
  browser: Record<string, ListenerReads>;
}

export interface ReadMeterRow {
  key: string;
  reads: number;
}

/** 서버 라우트별 상위 — 많이 읽은 순(같으면 키 순). */
export function topServerRoutes(totals: ReadMeterTotals, limit: number): ReadMeterRow[] {
  return Object.entries(totals.server)
    .map(([key, reads]) => ({ key, reads }))
    .filter((row) => row.reads > 0)
    .sort((a, b) => b.reads - a.reads || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** 브라우저 리스너별 상위 — 처음 + 변경을 합친 읽기 순. */
export function topBrowserListeners(totals: ReadMeterTotals, limit: number): Array<ReadMeterRow & ListenerReads> {
  return Object.entries(totals.browser)
    .map(([key, value]) => ({ key, first: value.first, changes: value.changes, reads: value.first + value.changes }))
    .filter((row) => row.reads > 0)
    .sort((a, b) => b.reads - a.reads || a.key.localeCompare(b.key))
    .slice(0, limit);
}

export function meteredTotal(totals: ReadMeterTotals): { server: number; browser: number } {
  const server = Object.values(totals.server).reduce((total, reads) => total + reads, 0);
  const browser = Object.values(totals.browser).reduce((total, value) => total + value.first + value.changes, 0);
  return { server, browser };
}

/**
 * 못 센 몫 — Cloud Monitoring 오늘 총량 − 두 계측. rules `get()`, 30분 넘은 재연결의 리스너 재과금, 아직 보내지 않은 인스턴스·탭의 몫이 여기에 든다.
 * 계측이 총량보다 크면(시각이 어긋난 몇 분) 0.
 */
export function unmeteredReads(monitoringTotal: number, totals: ReadMeterTotals): number {
  const { server, browser } = meteredTotal(totals);
  return Math.max(0, monitoringTotal - server - browser);
}

/** `GET /api/admin/read-meter`의 응답 — 계측이 꺼진 배포(에뮬레이터·`READ_METER=0`)는 `disabled`. Monitoring을 못 받으면 총량·못 센 몫이 null. */
export type ReadMeterResponse =
  | { status: "disabled" }
  | {
      status: "ok";
      /** 태평양 날짜(`YYYY-MM-DD`) — 무료 한도의 하루. */
      date: string;
      metered: { server: number; browser: number };
      server: ReadMeterRow[];
      browser: Array<ReadMeterRow & ListenerReads>;
      monitoringTotal: number | null;
      unmetered: number | null;
    };
