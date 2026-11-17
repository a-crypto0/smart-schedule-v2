// src/services/firestore-chunks.ts
// Firestore `in` 쿼리를 `chunkForInQuery`(10개씩 — rules get() 예산)로 나눠 거는 **구독**과 **일회성 조회** 한 벌.
//
// 근무(고른 대상자 축·지원인력 본인 축)·할 일·패턴 구독과 근무·주거코치 근무 조회가 같은 청크 루프를 각자 썼다
// (B2 중복 21·23·24). 리스너·조회 수는 청크 수(+ 덧붙인 쿼리)와 같고, 조건은 호출부의 `chunkQuery`가 전부 정한다 —
// ⚠️ 이 헬퍼는 조건을 더하지 않는다. 축 조건(staff·worker에게 `workerId`를 걸지 않는다 — 읽기 예산 규칙 2,
// 지원인력 할 일의 `visibleToWorkers == true`)은 호출부 책임이다. `chunked-queries.test.ts`가 쿼리 모양을 고정한다.
import {
  getDocs,
  onSnapshot,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";

interface ChunkedSubscription<T> {
  /** `in`에 넣을 값 전부 — 10개씩 나눈다. */
  values: string[];
  /** 청크 하나의 쿼리(`in` 조건과 축·기간 조건 모두). */
  chunkQuery: (chunk: string[]) => Query;
  /** 청크와 함께 들을 쿼리(센터 공통 할 일 `clientId == null`). */
  extraQueries?: Query[];
  toRow: (doc: QueryDocumentSnapshot) => T;
  /** 합친 뒤의 순서. 없으면 먼저 도착한 쿼리 순서로 잇는다. */
  arrange?: (rows: T[]) => T[];
  onRows: (rows: T[]) => void;
  /** 쿼리 하나가 실패할 때마다 — 나머지 쿼리는 계속 듣는다. */
  onError: (error: unknown) => void;
}

/**
 * 청크마다 리스너를 걸고, 어느 쿼리든 스냅샷이 오면 **그 쿼리의 결과만** 갈아 끼운 뒤 전체를 합쳐 넘긴다.
 * 걸 쿼리가 하나도 없으면(값도 덧붙인 쿼리도 없음) 리스너 없이 빈 목록을 바로 넘긴다 — 조건 없는 전체 구독으로 흐르지 않는다.
 */
export function subscribeInChunks<T>(options: ChunkedSubscription<T>): Unsubscribe {
  const queries = [...chunkForInQuery(options.values).map(options.chunkQuery), ...(options.extraQueries ?? [])];
  if (queries.length === 0) {
    options.onRows([]);
    return () => {};
  }
  // 쿼리별 마지막 결과. Map은 **처음 도착한** 순서를 지킨다 — 정렬 기준이 같은 행의 순서가 합치기 전과 같다.
  const latest = new Map<number, T[]>();
  const unsubscribes = queries.map((chunkQuery, index) => onSnapshot(chunkQuery, (snap) => {
    latest.set(index, snap.docs.map(options.toRow));
    const rows = [...latest.values()].flat();
    options.onRows(options.arrange ? options.arrange(rows) : rows);
  }, options.onError));
  return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
}

/** 청크마다 한 번 읽어 합친다(청크 순서). 값이 없으면 조회하지 않는다. `read`로 서버 강제 조회(`getDocsFromServer`)를 고른다. */
export async function getDocsInChunks<T>(
  values: string[],
  chunkQuery: (chunk: string[]) => Query,
  toRow: (doc: QueryDocumentSnapshot) => T,
  read: (query: Query) => Promise<QuerySnapshot> = getDocs,
): Promise<T[]> {
  const pages = await Promise.all(chunkForInQuery(values).map(async (chunk) => (await read(chunkQuery(chunk))).docs.map(toRow)));
  return pages.flat();
}
