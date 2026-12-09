// src/domain/access/clientDirectory.ts
// 대상자 **검색용 요약 문서**의 순수 헬퍼 — 서버(쓰기)와 검색 API(읽기)가 공유한다.
//
// 왜 만들었나: 주거코치는 대상자 명단을 가질 수 없다(firestore.rules에서 `clients` 접근을
// 뺐다). 대신 이름으로 검색해 하나씩 연다. 검색할 때마다 원본을 훑으면 활성 대상자 수만큼
// (≈100건) 읽히므로, **서버 전용 요약 문서 1건**에서 메모리 필터한다 — 검색 1회 = 읽기 1건.
//
// ⚠️ 이 문서는 **권한 판정에 쓰지 않는다.** 배정 해제가 늦게 반영될 수 있어서다.
// 어떤 대상자를 볼 수 있는지는 항상 원본 `clients` 문서로 판정한다.
import { DERIVED_DOC_COMPLETE_FIELD } from "@/domain/shared/holidayIndex";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import type { ISOTimestamp } from "@/types";

export const CLIENT_DIRECTORY_DOC_ID = "clients";

/** 검색 결과에 나가는 최소 정보. 금액·바우처·한도는 절대 담지 않는다. */
interface ClientDirectoryEntry {
  name: string;
  team?: string;
}

/** `directories/clients` 문서 — 모양·갱신은 `directories/workers`(`WorkerDirectoryDoc`)와 같다. 관리자만 읽는다. */
export interface ClientDirectoryDoc {
  entries: Record<string, ClientDirectoryEntry>;
  complete?: true;
  updatedAt: ISOTimestamp;
}

/**
 * 항목에서 **빠질 수 있는** 필드 — 증분 갱신이 지워야 할 키 목록(merge 깊은 병합 — `src/server/directory/entryMerge.ts`).
 */
export const CLIENT_DIRECTORY_OPTIONAL_FIELDS: readonly (keyof ClientDirectoryEntry)[] = ["team"];

interface ClientSearchResult extends ClientDirectoryEntry {
  id: string;
}

/**
 * 검색 API(`/api/clients/search`)가 받는 최소 질의 길이 — 서버와 검색창이 같은 값을 쓴다.
 * 1글자(성 하나·초성 하나)는 한 번에 대상자 상당수가 걸려, 주거코치가 몇 번의 질의로 전 명단을
 * 모을 수 있었다(A3-011·B5-004). 부분일치 검색이라 이것만으로 열거를 막지는 못하고, 사용자별
 * 호출 한도와 함께 **대량 열거를 어렵게** 한다. 아래 `searchClientDirectory`는 순수 매처라 길이를 보지 않는다.
 */
export const CLIENT_SEARCH_MIN_QUERY_LENGTH = 2;

type DirectorySource = { name?: unknown; team?: unknown; isActive?: unknown };

/** 요약에 들어갈 항목. `null`이면 빠져야 한다(비활성·삭제). */
export function clientDirectoryEntryOf(client: DirectorySource | undefined | null): ClientDirectoryEntry | null {
  if (!client || client.isActive !== true) return null;
  const name = typeof client.name === "string" ? client.name : "";
  return {
    name,
    ...(typeof client.team === "string" && client.team.length > 0 ? { team: client.team } : {}),
  };
}

/** 원본 목록 → 요약의 `entries` 맵. 전체 재작성이 쓴다. */
export function buildClientDirectoryEntries(
  clients: Array<{ id: string } & DirectorySource>,
): Record<string, ClientDirectoryEntry> {
  const entries: Record<string, ClientDirectoryEntry> = {};
  for (const client of clients) {
    const entry = clientDirectoryEntryOf(client);
    if (entry) entries[client.id] = entry;
  }
  return entries;
}

/**
 * 요약 → 이름·팀만 있는 활성 대상자 목록(이름순). 관리자 홈처럼 **이름만 쓰는** 화면용이다 —
 * 담당(`assignedStaffIds`)·한도·바우처 필드가 없으므로 그것을 쓰는 화면에 넘기면 안 된다.
 * 읽는 쪽(rules)은 관리자뿐이다(`firestore.rules`의 `directories`).
 */
export function clientDirectoryToNamedClients(
  data: { entries?: unknown } | undefined,
): Array<ClientSearchResult & { isActive: true }> {
  const entries = data?.entries;
  if (!entries || typeof entries !== "object") return [];
  return Object.entries(entries as Record<string, ClientDirectoryEntry>)
    .filter(([, entry]) => typeof entry?.name === "string")
    .map(([id, entry]) => ({ id, name: entry.name, isActive: true as const, ...(entry.team ? { team: entry.team } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

/** 원본 전체에서 만들어진 요약인지 — 증분 갱신으로만 생긴 조각은 채택하지 않는다. */
export function isCompleteClientDirectory(data: Record<string, unknown> | undefined): boolean {
  return data?.[DERIVED_DOC_COMPLETE_FIELD] === true;
}

/**
 * 이름으로 검색한다. 접두사가 아니라 **포함**으로 찾는다 — 한글 이름은 성을 빼고 기억하는
 * 경우가 흔해서 접두사만으로는 잘 안 걸린다. 자음만 입력하면 초성으로 찾는다
 * (`matchesNameQuery`). 결과는 이름순이고 `limit`까지만 돌려준다.
 *
 * ⚠️ 빈 질의는 여전히 빈 배열이다 — `matchesNameQuery`는 빈 검색어를 전부 통과시키므로
 * 아래 가드를 없애면 이 API가 센터 전 대상자 명단을 뱉는다(주거코치의 유일한 대상자 경로).
 */
export function searchClientDirectory(
  data: { entries?: unknown } | undefined,
  queryText: string,
  limit = 20,
): ClientSearchResult[] {
  const entries = data?.entries;
  const needle = queryText.trim().toLowerCase();
  if (!entries || typeof entries !== "object" || needle.length === 0) return [];
  return Object.entries(entries as Record<string, ClientDirectoryEntry>)
    .filter(([, entry]) => typeof entry?.name === "string" && matchesNameQuery(entry.name, needle))
    .map(([id, entry]) => ({ id, name: entry.name, ...(entry.team ? { team: entry.team } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name, "ko"))
    .slice(0, limit);
}
