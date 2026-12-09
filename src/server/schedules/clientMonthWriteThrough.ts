// src/server/schedules/clientMonthWriteThrough.ts
// 근무 저장·삭제 트랜잭션이 대상자-월 캐시(`reportCaches/clientMonth-{대상자}-{YYYY-MM}`)를 **무효화하는 대신 고쳐 쓰는** write-through
// (3-4 3-b ② · B4 P03 · 계획 5.5).
//
// 왜: 저장하면 그 대상자-월 게이트(`reportSources/schedulesClient-*`)가 올라 캐시가 낡고, 신호를 받은 저장자 달력이 곧장 다시 요청해
// 그 대상자의 한 달(≈35~60건)을 원본에서 다시 읽었다 — 저장할 때마다. 트랜잭션은 이미 최종 근무(새 근무·수정 — 대상자·날짜가 바뀐
// 것 포함 — ·가산 재배분된 형제·지운 근무)를 알고 있으므로, 관여한 대상자-월 캐시를 함께 읽어 그 근무만 고쳐 쓰고 올라갈 게이트 값을
// 찍는다. 다음 요청은 캐시 히트다(게이트 3 + 캐시 1).
//
// 언제 고쳐 쓰나 — 아래가 **모두** 맞을 때만. 하나라도 아니면 지금처럼 게이트만 올라 무효화된다(다음 요청이 다시 계산한다):
//  - 관여한 대상자-월 — 이 요청이 저장·삭제하는 근무와 그 수정 전 모습의 (대상자, 시작일의 달) — 이 `WRITE_THROUGH_MAX_CLIENT_MONTHS`
//    이하다. 넘으면(대상자가 많은 일괄 청크) 캐시도 게이트도 읽지 않는다 — 읽기를 늘리지 않는다. 가산만 바뀐 **다른 대상자의 형제**는
//    고쳐 쓸 후보에 넣지 않는다(드물다 — 같은 근무자·같은 날 두 서비스가 가산 일 4h를 나눌 때뿐이고, 넣으면 읽기 수가 재배분 결과에 달려
//    일괄 비용 셈과 어긋난다). 그 캐시는 무효화된다. 같은 대상자-월 안의 형제는 고친 캐시에 그 최종 값으로 들어간다.
//  - 캐시 문서가 있고 스키마가 같고, 찍힌 게이트 값이 **트랜잭션 안에서 읽은** 지금 게이트와 같다(맞는 캐시). 다른 쓰기(마이그레이션·
//    write-through를 하지 않은 저장)가 게이트를 올렸으면 이미 낡은 캐시라 그대로 둔다.
//  - 고친 근무 목록이 `WRITE_THROUGH_MAX_CACHE_BYTES` 이하다(1 MiB 문서 한도보다 훨씬 아래 — 넘는 문서를 쓰면 커밋 전체가 실패한다).
//  - 커밋 전 쓰기 상한(`MAX_SCHEDULE_TRANSACTION_WRITES`)에 남은 몫이 있다 — 고친 캐시 1건 = 쓰기 1건. 모자라면 남은 캐시는 무효화만
//    한다(write-through 때문에 409가 새로 나지 않는다).
//
// 왜 안전한가: 캐시 빌더는 게이트를 먼저 읽고 근무를 조회해 그 게이트 값으로 찍는다. 모든 근무 쓰기는 같은 커밋에서 그 근무의
// (대상자, 시작일의 달) 게이트를 올리므로 "찍힌 값 = 지금 게이트"면 캐시 범위(그 달 ±1일)의 근무는 그 뒤로 바뀌지 않았다. 여기에 이
// 트랜잭션의 최종 근무를 반영하면 커밋 뒤의 원본과 같고, 찍는 값은 커밋 뒤의 게이트 값(읽은 값 + 이 커밋이 올리는 1)이다. 캐시·게이트를
// 트랜잭션 안에서 읽었으므로 커밋 전에 누가 그것을 바꾸면 트랜잭션이 다시 돈다. 빌더가 뒤늦게 옛 근무로 덮어써도 옛 게이트 값으로
// 찍히므로 다음 요청은 미스일 뿐 틀리지 않는다.
//
// 모양은 빌더가 쓰는 문서와 같다(`clientMonthCachePayload`) — 주거코치 축소본 같은 열람 범위는 지금처럼 읽을 때(by-clients) 정한다.
// 근무자-월 캐시(`workerMonth-*`)는 하지 않는다 — 저장 직후 다시 받는 화면이 없어(지원인력이 다음에 열 때만) 저장마다 읽기만 는다.
// 다른 쓰기(마이그레이션·스크립트 — `bumpScheduleCacheSources`)는 무효화만 한다.
import type { DocumentData, Firestore, Transaction } from "@/server/firebase/firestore";
import {
  CLIENT_MONTH_CACHE_SCHEMA_VERSION,
  clientMonthCacheId,
  clientMonthCachePayload,
  clientMonthSourceKeys,
  monthContextRange,
  monthContextSourceIds,
} from "@/server/cache/reportCache";
import { REPORT_CACHES, REPORT_SOURCES, sourceDocId, versionOf, versionsMatch } from "@/server/cache/reportCacheStore";
import { WRITE_THROUGH_MAX_CLIENT_MONTHS } from "@/domain/schedule/scheduleMutation";
import type { ClientMonthCacheDoc } from "@/server/cache/reportCacheDocs";
import type { Schedule } from "@/types";

/**
 * 고쳐 쓸 근무 목록의 상한(JSON UTF-8 바이트). Firestore 문서 한도는 1 MiB이고 크기 셈(필드 이름·문자열 + 1, 숫자 8)이 JSON보다 커도
 * 두 배 안이다. 대상자 1명의 한 달은 보통 수십 KB라 닿지 않는다. 넘으면 무효화만 — 빌더는 쓰다 실패해도 결과를 돌려주지만 트랜잭션은
 * 커밋 전체가 실패하기 때문이다. 상한 8건 × 256 KiB도 트랜잭션 요청 한도(10 MiB) 안이다.
 */
export const WRITE_THROUGH_MAX_CACHE_BYTES = 256 * 1024;

/** 트랜잭션 안에서 읽은 맞는 캐시 1건 — 지금 담은 근무와 지금 게이트 값. */
export interface FreshClientMonthCache {
  clientId: string;
  year: number;
  month: number;
  schedules: Schedule[];
  /** 캐시의 게이트(전월·당월·익월) — 트랜잭션 안에서 읽은 값(없는 문서는 0). */
  gates: Record<string, number>;
}

/** 고쳐 쓸 캐시 1건 = 쓰기 1건. */
export interface ClientMonthCachePatch {
  cacheId: string;
  payload: ClientMonthCacheDoc;
}

/** `schedulesClient` 키(`{대상자}-{YYYY-MM}`) → 대상자·연·월. 키는 `clientMonthSourceKeys`가 근무 시작일의 앞 7자로 만든다. */
function parseClientMonthKey(key: string): { clientId: string; year: number; month: number } {
  return { clientId: key.slice(0, -8), year: Number(key.slice(-7, -3)), month: Number(key.slice(-2)) };
}

function isClientMonthCache(data: DocumentData | undefined): data is { schedules: Schedule[]; sourceVersions: unknown } {
  return Array.isArray(data?.schedules) && data?.schemaVersion === CLIENT_MONTH_CACHE_SCHEMA_VERSION;
}

/**
 * 읽기 단계(쓰기 전) — 관여한 대상자-월 캐시 문서를 읽고, 있는 캐시의 게이트를 읽어 **맞는 캐시만** 돌려준다.
 * 관여한 대상자-월이 상한을 넘으면 아무것도 읽지 않는다. 캐시가 하나도 없으면 게이트를 읽지 않는다(없는 문서 읽기도 1건이다).
 */
export async function readFreshClientMonthCaches(
  transaction: Transaction,
  db: Firestore,
  clientMonthKeys: readonly string[],
): Promise<FreshClientMonthCache[]> {
  if (clientMonthKeys.length === 0 || clientMonthKeys.length > WRITE_THROUGH_MAX_CLIENT_MONTHS) return [];
  const targets = clientMonthKeys.map(parseClientMonthKey);
  const cacheSnaps = await transaction.getAll(
    ...targets.map(({ clientId, year, month }) => db.collection(REPORT_CACHES).doc(clientMonthCacheId(clientId, year, month))),
  );
  const existing = targets.flatMap((target, index) => {
    const data = cacheSnaps[index].data();
    return isClientMonthCache(data) ? [{ ...target, cached: data }] : [];
  });
  if (existing.length === 0) return [];
  const gateIdsOf = ({ clientId, year, month }: { clientId: string; year: number; month: number }) =>
    monthContextSourceIds("schedulesClient", clientId, year, month);
  const gateIds = [...new Set(existing.flatMap(gateIdsOf))];
  const gateSnaps = await transaction.getAll(...gateIds.map((id) => db.collection(REPORT_SOURCES).doc(id)));
  const gateValues = new Map(gateIds.map((id, index) => [id, versionOf(gateSnaps[index].data())]));
  return existing.flatMap(({ cached, ...target }) => {
    const gates = Object.fromEntries(gateIdsOf(target).map((id) => [id, gateValues.get(id) ?? 0]));
    return versionsMatch(gates, cached.sourceVersions) ? [{ ...target, schedules: cached.schedules, gates }] : [];
  });
}

/** Firestore 조회 순서 — 범위 필드(날짜) 오름차순, 같으면 문서 id(코드 단위 순 — 자동 id는 ASCII라 UTF-8 바이트 순과 같다). */
function compareScheduleOrder(left: Schedule, right: Schedule): number {
  if (left.date !== right.date) return left.date < right.date ? -1 : 1;
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
}

/**
 * 캐시가 담은 근무에 이 트랜잭션의 최종 근무를 반영한다 — 바뀐 근무(`finals`의 id)는 빼고, 최종 모습이 이 캐시의 조회 조건(그 대상자 ·
 * 그 달 ±1일)에 드는 것만 다시 넣는다. 수정으로 다른 대상자·다른 달로 옮겨 간 근무는 빠지고, 지운 근무(`null`)도 빠진다. 결과 순서는
 * 빌더 조회와 같다.
 */
export function patchClientMonthSchedules(
  cached: readonly Schedule[],
  finals: ReadonlyMap<string, Schedule | null>,
  clientId: string,
  range: { from: string; to: string },
): Schedule[] {
  const kept = cached.filter((schedule) => !finals.has(schedule.id));
  const added = [...finals.values()].filter((schedule): schedule is Schedule =>
    schedule !== null && schedule.clientId === clientId && schedule.date >= range.from && schedule.date <= range.to);
  return [...kept, ...added].sort(compareScheduleOrder);
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/**
 * 계획(순수) — 맞는 캐시마다 고친 문서를 만든다. 찍는 게이트 값 = 읽은 값 + (이 커밋이 그 게이트를 올리면 1). 쓰기 몫(`writeBudget`)만큼만
 * 고치고(캐시 순서대로), 근무 목록이 크기 상한을 넘는 캐시는 건너뛴다 — 고치지 않은 캐시는 게이트가 올라 무효화된다.
 */
export function planClientMonthCachePatches(
  caches: readonly FreshClientMonthCache[],
  finals: ReadonlyMap<string, Schedule | null>,
  bumpedClientMonthKeys: readonly string[],
  writeBudget: number,
  now: string,
): ClientMonthCachePatch[] {
  const bumpedGates = new Set(bumpedClientMonthKeys.map((key) => sourceDocId("schedulesClient", key)));
  const patches: ClientMonthCachePatch[] = [];
  for (const cache of caches) {
    if (patches.length >= writeBudget) break;
    const schedules = patchClientMonthSchedules(cache.schedules, finals, cache.clientId, monthContextRange(cache.year, cache.month));
    if (utf8Length(JSON.stringify(schedules)) > WRITE_THROUGH_MAX_CACHE_BYTES) continue;
    const sourceVersions = Object.fromEntries(
      Object.entries(cache.gates).map(([id, version]) => [id, version + (bumpedGates.has(id) ? 1 : 0)]),
    );
    patches.push({
      cacheId: clientMonthCacheId(cache.clientId, cache.year, cache.month),
      payload: clientMonthCachePayload(cache.clientId, cache.year, cache.month, schedules, sourceVersions, now),
    });
  }
  return patches;
}

/**
 * 읽기 + 계획 — 라우트가 **모든 쓰기 전에**, 커밋 전 쓰기 수를 세기 전에 부른다(`writeBudget` = 상한 − 나머지 쓰기).
 *  - `sources`: 이 요청이 저장·삭제하는 근무와 수정 전 문서 — 고쳐 쓸 후보 대상자-월(`clientMonthSourceKeys` — 게이트 키와 같은 규칙).
 *  - `bumpedClientMonthKeys`: 이 커밋이 올리는 `schedulesClient` 게이트의 키(무효화 계획) — 찍을 게이트 값을 정한다.
 *  - `finals`: 이 트랜잭션이 바꾸는 근무의 커밋 뒤 모습(지우면 `null`) — 저장 문서·형제 갱신과 같은 값이어야 한다.
 */
export async function prepareClientMonthWriteThrough(
  transaction: Transaction,
  db: Firestore,
  input: {
    sources: Iterable<{ clientId?: string | null; date?: string | null }>;
    bumpedClientMonthKeys: readonly string[];
    finals: ReadonlyMap<string, Schedule | null>;
    writeBudget: number;
    now: string;
  },
): Promise<ClientMonthCachePatch[]> {
  if (input.writeBudget <= 0) return [];
  const caches = await readFreshClientMonthCaches(transaction, db, clientMonthSourceKeys(input.sources));
  return planClientMonthCachePatches(caches, input.finals, input.bumpedClientMonthKeys, input.writeBudget, input.now);
}

/** 쓰기 단계 — 고친 캐시를 통째로 쓴다(빌더의 `writeCache`와 같은 set). 게이트 증가(`queueScheduleCacheBumps`)와 같은 커밋이어야 한다. */
export function queueClientMonthCachePatches(
  transaction: Transaction,
  db: Firestore,
  patches: readonly ClientMonthCachePatch[],
): void {
  for (const patch of patches) transaction.set(db.collection(REPORT_CACHES).doc(patch.cacheId), patch.payload);
}
