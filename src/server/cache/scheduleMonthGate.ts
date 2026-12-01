// src/server/cache/scheduleMonthGate.ts
// 조직 월 게이트(`reportSources/schedules-{YYYY-MM}`)에 **대상자별 버전 맵**을 함께 싣는다.
//
// 이 게이트는 근무 1건만 저장돼도 올라가므로, 그것만 보는 현황 이월 캐시(`monthlyUsage-*`)는
// 미스 때마다 그 달 근무 전체(≈6,000건)를 다시 읽었다(2026-10-15 한도 초과 조사의 B3).
// 맵이 있으면 캐시가 "그때의 대상자별 버전"을 함께 저장해 두고, 다음 미스에서
// **바뀐 대상자만** 다시 읽는다(대상자 1명 ≈62건).
//
// 문서 모양:
// - `version` — 그 달 근무가 바뀐 횟수(종전 그대로 — 급여·자부담은 이것만 본다).
// - `clients.{clientId}` — 그 대상자의 그 달 근무가 바뀐 횟수.
// - `trackedVersion` — 대상자 맵을 함께 올린 횟수. `version − trackedVersion`이 늘었다면 대상자를
//   모르는 변경(배포 전환 중 옛 코드의 저장, 대상자 없는 항목 등)이므로 읽는 쪽이 전체를 다시 계산한다.
//   신호 문서(`scheduleVersions`)의 `trackedVersion`과 같은 안전장치다.
//
// ⚠️ 이 게이트를 `queueReportSourceBumps("schedules", …)`로 올리는 쓰기를 새로 만들지 않는다 — 맵이 빠져 매번
// 전체 재계산이 된다(틀리지는 않지만 비싸다). 올리는 쪽은 `src/server/schedules/scheduleCacheBumps.ts` 한 벌이다.
import { FieldValue, type Firestore, type MergeSetWriter } from "@/server/firebase/firestore";
import { REPORT_SOURCES, sourceDocId } from "@/server/cache/reportCacheStore";

interface GateEntry {
  clientId?: string | null;
  date?: string | null;
}

/**
 * 원본 쓰기와 같은 transaction/batch에서 조직 월 게이트를 올린다 — 쓰기 수는 종전과 같다(월당 1건).
 *
 * 한 달에 대상자 없는 항목이 하나라도 섞이면 그 달은 맵을 올리지 않는다(= 대상자를 모르는 변경).
 * 보수적으로 전체 재계산 쪽으로 기울이는 것이다 — 맵이 변경을 놓치면 캐시가 조용히 낡는다.
 */
export function queueScheduleMonthGateBumps(
  writer: MergeSetWriter,
  db: Firestore,
  entries: Iterable<GateEntry>,
  now: string,
): void {
  const byMonth = new Map<string, { clientIds: Set<string>; untracked: boolean }>();
  for (const entry of entries) {
    if (typeof entry.date !== "string" || entry.date.length < 7) continue;
    const month = entry.date.slice(0, 7);
    const group = byMonth.get(month) ?? { clientIds: new Set<string>(), untracked: false };
    if (entry.clientId) group.clientIds.add(entry.clientId);
    else group.untracked = true;
    byMonth.set(month, group);
  }
  for (const [month, { clientIds, untracked }] of byMonth) {
    const tracked = !untracked && clientIds.size > 0;
    writer.set(
      db.collection(REPORT_SOURCES).doc(sourceDocId("schedules", month)),
      {
        version: FieldValue.increment(1),
        ...(tracked && {
          trackedVersion: FieldValue.increment(1),
          clients: Object.fromEntries([...clientIds].map((id) => [id, FieldValue.increment(1)])),
        }),
        updatedAt: now,
      },
      { merge: true },
    );
  }
}

/** 캐시에 함께 저장해 두는 게이트 상태. */
export interface ScheduleMonthGateSnapshot {
  /** `version − trackedVersion` — 대상자를 모르는 변경의 누적 수. */
  untracked: number;
  clients: Record<string, number>;
}

export function scheduleMonthGateOf(data: Record<string, unknown> | undefined): ScheduleMonthGateSnapshot {
  const version = typeof data?.version === "number" ? data.version : 0;
  const tracked = typeof data?.trackedVersion === "number" ? data.trackedVersion : 0;
  const clients: Record<string, number> = {};
  const raw = data?.clients;
  if (raw && typeof raw === "object") {
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "number") clients[id] = value;
    }
  }
  return { untracked: version - tracked, clients };
}

function isSnapshot(value: unknown): value is ScheduleMonthGateSnapshot {
  if (!value || typeof value !== "object") return false;
  const { untracked, clients } = value as Partial<ScheduleMonthGateSnapshot>;
  return typeof untracked === "number" && !!clients && typeof clients === "object";
}

/**
 * 캐시 시점 게이트(`cached`)와 지금 게이트(`current`)를 비교해 바뀐 대상자를 돌려준다.
 *
 * `null` = 대상자만으로는 알 수 없다(전체를 다시 계산해야 한다):
 * - 캐시에 게이트 상태가 없다(이 기능 이전에 만든 캐시 — 다음 재계산부터 생긴다),
 * - 게이트 문서 집합이 다르다(같은 캐시 id를 다른 창이 다른 범위로 계산한 경우),
 * - 대상자를 모르는 변경이 있었다(`untracked`가 달라졌다).
 */
export function changedClientsSince(
  cached: unknown,
  current: Record<string, ScheduleMonthGateSnapshot>,
): Set<string> | null {
  if (!cached || typeof cached !== "object") return null;
  const cachedGates = cached as Record<string, unknown>;
  const ids = Object.keys(current);
  if (ids.length !== Object.keys(cachedGates).length) return null;
  const changed = new Set<string>();
  for (const id of ids) {
    const before = cachedGates[id];
    if (!isSnapshot(before) || before.untracked !== current[id].untracked) return null;
    const after = current[id].clients;
    for (const clientId of new Set([...Object.keys(before.clients), ...Object.keys(after)])) {
      if ((before.clients[clientId] ?? 0) !== (after[clientId] ?? 0)) changed.add(clientId);
    }
  }
  return changed;
}
