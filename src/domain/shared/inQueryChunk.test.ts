// src/domain/shared/inQueryChunk.test.ts
import { describe, it, expect } from "vitest";
import { IN_QUERY_CHUNK_SIZE, RULES_CHECKED_IN_CHUNK_SIZE, RULES_QUERY_ACCESS_CALL_LIMIT, chunkForInQuery } from "./inQueryChunk";

describe("chunkForInQuery", () => {
  it("빈 배열은 빈 결과 — 조건 없는 전체 조회로 새지 않는다", () => {
    expect(chunkForInQuery([])).toEqual([]);
  });

  it("한도 이하는 한 덩어리로 유지한다", () => {
    const ids = ["a", "b", "c"];
    expect(chunkForInQuery(ids)).toEqual([ids]);
  });

  it("한도를 넘으면 IN_QUERY_CHUNK_SIZE 단위로 나눈다", () => {
    const ids = Array.from({ length: 23 }, (_, i) => `id${i}`);
    const chunks = chunkForInQuery(ids);

    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toHaveLength(IN_QUERY_CHUNK_SIZE);
    expect(chunks[1]).toHaveLength(IN_QUERY_CHUNK_SIZE);
    expect(chunks[2]).toHaveLength(3);
    // 원본 순서·전체 원소가 보존돼야 조회 결과가 빠지지 않는다.
    expect(chunks.flat()).toEqual(ids);
  });

  it("size를 직접 지정할 수 있다", () => {
    expect(chunkForInQuery(["a", "b", "c"], 2)).toEqual([["a", "b"], ["c"]]);
  });
});

// B5-024: rules가 `in` 값마다 대상자 문서를 get하고 사용자 문서를 한 번 더 get한다. Firestore 문서의 쿼리 요청
// 접근 호출 상한(10회)에 사용자 1 + 대상자 청크가 들어가야 한다 — 에뮬레이터는 20회까지 통과시켜 rules 테스트로는 못 잡는다.
describe("브라우저 rules 쿼리 청크(RULES_CHECKED_IN_CHUNK_SIZE)", () => {
  it("사용자 문서 1 + 청크의 대상자 문서가 쿼리 접근 호출 상한(10회) 안에 든다", () => {
    expect(RULES_QUERY_ACCESS_CALL_LIMIT).toBe(10);
    expect(1 + RULES_CHECKED_IN_CHUNK_SIZE).toBeLessThanOrEqual(RULES_QUERY_ACCESS_CALL_LIMIT);
    expect(RULES_CHECKED_IN_CHUNK_SIZE).toBe(9);
  });

  it("서버(Admin SDK — rules를 거치지 않는다)의 청크는 10개 그대로다", () => {
    expect(IN_QUERY_CHUNK_SIZE).toBe(10);
  });
});
