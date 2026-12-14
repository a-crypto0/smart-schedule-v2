// src/services/read-meter-report.ts
// 브라우저 읽기 계측(설계 D7-03 · E43)의 보내는 쪽 — `listenMetered`(`src/services/read-meter.ts`)가 센 몫을 라벨마다 모아 5분마다와
// 화면을 떠날 때 `POST /api/read-meter`로 보낸다. 서버는 토큰만 보고(Firestore 0) 서버 계측과 함께 하루 문서에 더한다.
// ⚠️ 앱 틀(루트 레이아웃)이 부르므로 Firestore를 import하지 않는다 — 첫 로드에 Firestore SDK가 실린다(U01, `src/architecture/initial-load.test.ts`).
import {
  BROWSER_METER_MAX_PER_LABEL,
  READ_METER_FLUSH_INTERVAL_MS,
  READ_METER_MIN_REPORT_INTERVAL_MS,
  type BrowserMeterLabel,
  type ListenerReads,
} from "@/domain/admin/readMeter";
import { authedFetch } from "./api-client";

/**
 * 보내기 — 에뮬레이터(e2e, `lib/firebase`의 `USE_FIREBASE_EMULATOR`와 같은 변수)와 `NEXT_PUBLIC_READ_METER=0` 빌드는 세기만 하고 보내지 않는다.
 * 빌드 때 박히는 값이라 부를 때 읽는다(`lib/firebase`를 import하면 그 모듈을 흉내 내는 테스트마다 이 이름을 넣어야 한다).
 */
function reportingEnabled(): boolean {
  return process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR !== "1" && process.env.NEXT_PUBLIC_READ_METER !== "0";
}

const pending = new Map<BrowserMeterLabel, ListenerReads>();
let reporting = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lastReportAt = 0;

/** 리스너가 받은 몫을 더한다 — 라벨마다 `BROWSER_METER_MAX_PER_LABEL`에서 멈춘다(보내지 못해 쌓여도). */
export function recordListenerReads(label: BrowserMeterLabel, part: keyof ListenerReads, count: number): void {
  if (!(count > 0)) return;
  const current = pending.get(label) ?? { first: 0, changes: 0 };
  current[part] = Math.min(BROWSER_METER_MAX_PER_LABEL, current[part] + count);
  pending.set(label, current);
  if (reporting && !flushTimer) flushTimer = setTimeout(() => void flushReadMeter(), READ_METER_FLUSH_INTERVAL_MS);
}

/**
 * 모은 몫을 보낸다. 실패하면 되돌려 다음에 싣는다. `force`가 없으면 마지막 보고 뒤 `READ_METER_MIN_REPORT_INTERVAL_MS` 안에는
 * 보내지 않는다(서버도 그 안의 거듭 보고는 버린다).
 */
export async function flushReadMeter({ force = false }: { force?: boolean } = {}): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (pending.size === 0) return;
  const now = Date.now();
  if (!force && now - lastReportAt < READ_METER_MIN_REPORT_INTERVAL_MS) {
    flushTimer = setTimeout(() => void flushReadMeter(), READ_METER_MIN_REPORT_INTERVAL_MS - (now - lastReportAt));
    return;
  }
  const listeners = Object.fromEntries(pending);
  pending.clear();
  lastReportAt = now;
  try {
    const response = await authedFetch("/api/read-meter", { method: "POST", json: { listeners }, keepalive: true });
    if (!response.ok) throw new Error(`read-meter-${response.status}`);
  } catch {
    // 로그아웃한 뒤·오프라인이면 잃어도 된다 — 다음 보고에 한 번만 다시 싣는다(되풀이 실패로 쌓이지 않게 상한은 `recordListenerReads`가 자른다).
    for (const [label, value] of Object.entries(listeners) as Array<[BrowserMeterLabel, ListenerReads]>) {
      recordListenerReads(label, "first", value.first);
      recordListenerReads(label, "changes", value.changes);
    }
  }
}

/**
 * 보내기를 시작한다 — 앱 틀(`features/app-shell/AppProviders.tsx`)이 한 번 부른다.
 * 화면이 가려지거나(탭 전환·창 닫기) 떠날 때 바로 보낸다 — 닫히는 페이지에서도 가도록 `keepalive`.
 */
export function startReadMeterReporting(enabled = reportingEnabled()): () => void {
  if (!enabled || reporting || typeof window === "undefined") return () => {};
  reporting = true;
  const onHidden = () => {
    if (document.visibilityState === "hidden") void flushReadMeter();
  };
  const onPageHide = () => void flushReadMeter({ force: true });
  document.addEventListener("visibilitychange", onHidden);
  window.addEventListener("pagehide", onPageHide);
  if (pending.size > 0) flushTimer = setTimeout(() => void flushReadMeter(), READ_METER_FLUSH_INTERVAL_MS);
  return () => {
    reporting = false;
    document.removeEventListener("visibilitychange", onHidden);
    window.removeEventListener("pagehide", onPageHide);
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
  };
}

/** 테스트용 — 모은 몫을 들여다보고 비운다. */
export function takePendingBrowserMeterForTest(): Partial<Record<BrowserMeterLabel, ListenerReads>> {
  const snapshot = Object.fromEntries([...pending].map(([label, value]) => [label, { ...value }]));
  pending.clear();
  lastReportAt = 0;
  return snapshot;
}
