import { describe, it, expect } from "vitest";
import { IN_QUERY_CHUNK_SIZE, chunkForInQuery } from "./inQueryChunk";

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
