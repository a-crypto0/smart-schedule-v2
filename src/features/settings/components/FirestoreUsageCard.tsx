// src/features/settings/components/FirestoreUsageCard.tsx
// 관리 › 시스템 › 데이터 `/settings/data` — 오늘(한도 하루 기준) Firestore 읽기량. 무료 한도 50,000 대비 얼마나 썼는지,
// 언제 풀리는지, 어느 시간에 몰렸는지를 보여준다. 시간대 막대는 원인 추적용이다
// (몇 분 사이에 튀었으면 단발 대형 조회, 업무 시간 내내 올랐으면 반복 요청).
"use client";
import { useAuth } from "@/lib/auth-context";
import { useFirestoreUsage } from "@/features/settings/hooks/useFirestoreUsage";
import {
  FIRESTORE_FREE_READS_PER_DAY,
  FIRESTORE_FREE_WRITES_PER_DAY,
  FIRESTORE_READ_WARN_THRESHOLD,
  formatKoreanHour,
  formatKoreanTime,
  readQuotaLevel,
  type FirestoreUsageResponse,
  type FirestoreUsageUnavailableReason,
  type HourlyUsage,
  type ReadQuotaLevel,
} from "@/domain/shared/firestoreQuota";

const number = new Intl.NumberFormat("ko-KR");

const LEVEL_STYLE: Record<ReadQuotaLevel, { label: string; icon: string; chip: string; fill: string }> = {
  ok: { label: "여유", icon: "✓", chip: "bg-success/15 text-foreground", fill: "bg-primary" },
  warn: { label: "주의", icon: "!", chip: "bg-warning/20 text-foreground", fill: "bg-warning" },
  over: { label: "한도 초과", icon: "✕", chip: "bg-destructive/15 text-foreground", fill: "bg-destructive" },
};

const UNAVAILABLE_MESSAGE: Record<Exclude<FirestoreUsageUnavailableReason, "not-configured">, string> = {
  permission:
    "읽기량을 보려면 Firebase 서비스 계정에 Monitoring 뷰어 역할이 필요합니다. Google Cloud 콘솔 → IAM에서 " +
    "Vercel에 등록된 서비스 계정(firebase-adminsdk-…)에 \"Monitoring 뷰어\" 역할을 추가한 뒤 새로고침하세요.",
  "api-disabled":
    "Google Cloud 콘솔에서 이 프로젝트의 Cloud Monitoring API를 사용 설정하면 표시됩니다.",
  "billing-required":
    "이 프로젝트에서는 Cloud Monitoring 조회가 허용되지 않습니다. Firebase 콘솔 → Firestore → 사용량 탭에서 확인하세요.",
  error: "읽기량을 불러오지 못했습니다. 잠시 뒤 새로고침하세요.",
};

function remainingText(resetIso: string, now: Date): string {
  const minutes = Math.max(0, Math.round((Date.parse(resetIso) - now.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}시간 ${minutes % 60}분 뒤` : `${minutes}분 뒤`;
}

function RefreshButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      aria-label="읽기량 새로고침"
      className="shrink-0 inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg border border-border text-muted-foreground hover:bg-muted disabled:opacity-50 transition-colors"
    >
      <svg className={`size-4 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
      </svg>
    </button>
  );
}

/** 시간대별 읽기 막대 — 한 가지 색, 높이만 값. 막대 칸 전체가 마우스 대상이다. */
function HourlyBars({ hourly }: { hourly: HourlyUsage[] }) {
  const max = Math.max(1, ...hourly.map((hour) => hour.count));
  const peak = hourly.reduce<HourlyUsage | null>((best, hour) => (hour.count > (best?.count ?? 0) ? hour : best), null);
  return (
    <div className="space-y-1.5">
      <div className="flex h-16 items-end gap-[2px]" aria-hidden>
        {hourly.map((hour) => (
          <div key={hour.start} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t-[4px] bg-primary/70 group-hover:bg-primary"
              style={{ height: hour.count > 0 ? `${Math.max(4, (hour.count / max) * 100)}%` : 0 }}
            />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow border border-border group-hover:block">
              {formatKoreanHour(hour.start)} · {number.format(hour.count)}건
            </span>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground" aria-hidden>
        <span>{formatKoreanHour(hourly[0].start)}</span>
        <span>지금</span>
      </div>
      {peak && (
        <p className="text-sm text-muted-foreground">
          가장 많은 시간 <span className="font-medium text-foreground">{formatKoreanHour(peak.start)}</span>
          {" · "}{number.format(peak.count)}건
        </p>
      )}
      <table className="sr-only">
        <caption>시간대별 Firestore 읽기</caption>
        <thead><tr><th scope="col">시간</th><th scope="col">읽기</th></tr></thead>
        <tbody>
          {hourly.map((hour) => (
            <tr key={hour.start}><td>{formatKoreanHour(hour.start)}</td><td>{hour.count}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UsageBody({ usage }: { usage: Extract<FirestoreUsageResponse, { status: "ok" }> }) {
  const total = usage.reads.total;
  const level = readQuotaLevel(total);
  const style = LEVEL_STYLE[level];
  const percent = Math.round((total / FIRESTORE_FREE_READS_PER_DAY) * 100);
  const fillPercent = Math.min(100, (total / FIRESTORE_FREE_READS_PER_DAY) * 100);
  const warnPercent = (FIRESTORE_READ_WARN_THRESHOLD / FIRESTORE_FREE_READS_PER_DAY) * 100;
  const now = new Date(usage.fetchedAt);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-3xl font-bold tabular-nums text-foreground">{number.format(total)}</span>
        <span className="text-sm text-muted-foreground">
          / {number.format(FIRESTORE_FREE_READS_PER_DAY)} ({percent}%)
        </span>
        <span className={`ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-medium ${style.chip}`}>
          <span aria-hidden>{style.icon}</span>{style.label}
        </span>
      </div>
      <div
        className="relative h-2.5 rounded-full bg-muted"
        role="meter"
        aria-label="오늘 읽기 / 무료 한도"
        aria-valuemin={0}
        aria-valuemax={FIRESTORE_FREE_READS_PER_DAY}
        aria-valuenow={Math.min(total, FIRESTORE_FREE_READS_PER_DAY)}
      >
        <div className={`h-full rounded-full ${style.fill}`} style={{ width: `${fillPercent}%` }} />
        {/* 경보선 35,000 */}
        <div className="absolute inset-y-[-3px] w-[2px] bg-foreground/40" style={{ left: `${warnPercent}%` }} aria-hidden />
      </div>
      <p className="text-sm text-muted-foreground">
        {formatKoreanTime(usage.nextReset)}에 초기화({remainingText(usage.nextReset, now)})
        {usage.writes && (
          <> · 쓰기 {number.format(usage.writes.total)} / {number.format(FIRESTORE_FREE_WRITES_PER_DAY)}</>
        )}
      </p>
      <HourlyBars hourly={usage.reads.hourly} />
      <p className="text-xs text-muted-foreground">
        Cloud Monitoring 기준이라 몇 분 늦게 반영됩니다 · {formatKoreanTime(usage.fetchedAt)} 조회
      </p>
    </div>
  );
}

export function FirestoreUsageCard() {
  const { user, isAdmin } = useAuth();
  const admin = !!user && isAdmin();
  const { usage, loading, failed, refresh } = useFirestoreUsage(admin);

  if (!admin) return null;
  // 에뮬레이터·자격증명 없는 환경에는 Monitoring이 없다 — 카드 자체를 띄우지 않는다.
  if (usage?.status === "unavailable" && usage.reason === "not-configured") return null;

  const unavailable = failed ? "error" : usage?.status === "unavailable" ? usage.reason : null;

  return (
    <section className="rounded-xl border border-border/60 bg-card px-4 py-4 space-y-3" aria-labelledby="firestore-usage-title">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="firestore-usage-title" className="text-base font-semibold text-foreground">오늘 Firestore 읽기</h2>
          <p className="text-xs text-muted-foreground">무료 한도는 매일 오후 4시(서머타임 해제 기간 5시)에 초기화됩니다</p>
        </div>
        <RefreshButton loading={loading} onClick={refresh} />
      </div>
      {unavailable && unavailable !== "not-configured" ? (
        <p className="text-sm text-muted-foreground">{UNAVAILABLE_MESSAGE[unavailable]}</p>
      ) : usage?.status === "ok" ? (
        <UsageBody usage={usage} />
      ) : (
        <div className="h-24 animate-pulse rounded-lg bg-muted" role="status" aria-label="읽기량 불러오는 중" />
      )}
    </section>
  );
}
