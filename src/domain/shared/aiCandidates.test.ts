// src/domain/shared/aiCandidates.test.ts
import { describe, expect, it } from "vitest";
import { aliasCandidates, candidatesMentionedIn } from "@/domain/shared/aiCandidates";

const people = [
  { id: "u1", name: "김영희" },
  { id: "u2", name: "박철수" },
  { id: "u3", name: "이준" },
  { id: "u4", name: "남궁민수" },
  { id: "u5", name: " " },
];

describe("candidatesMentionedIn — 글에 이름이 나온 후보만", () => {
  it("성명이 나오면 고른다", () => {
    expect(candidatesMentionedIn("김영희 15일 병원", people).map((p) => p.id)).toEqual(["u1"]);
  });

  it("세 글자 이상 이름은 성을 뺀 이름만 나와도 고른다", () => {
    expect(candidatesMentionedIn("철수 선생님 오후만 가능", people).map((p) => p.id)).toEqual(["u2"]);
    expect(candidatesMentionedIn("궁민수 쌤 안 돼요", people).map((p) => p.id)).toEqual(["u4"]);
  });

  it("띄어쓰기는 보지 않는다", () => {
    expect(candidatesMentionedIn("김 영희 선생님", people).map((p) => p.id)).toEqual(["u1"]);
  });

  it("두 글자 이름은 성명이 나와야 고른다", () => {
    expect(candidatesMentionedIn("준 선생님", people)).toEqual([]);
    expect(candidatesMentionedIn("이준 선생님", people).map((p) => p.id)).toEqual(["u3"]);
  });

  it("아무 이름도 없으면 빈 명단이다 — 빈 이름은 늘 빠진다", () => {
    expect(candidatesMentionedIn("셋째 주 화요일은 오후만 가능해요", people)).toEqual([]);
  });

  it("받은 항목 모양 그대로 돌려준다(다른 필드는 부르는 쪽이 뺀다)", () => {
    const withExtra = [{ id: "u1", name: "김영희", memo: "x" }];
    expect(candidatesMentionedIn("김영희", withExtra)).toEqual(withExtra);
  });
});

describe("aliasCandidates — 실제 id 대신 가명", () => {
  it("접두사 + 순번 가명과 이름만 보내고 가명으로 실제 id를 되찾는다", () => {
    const named = aliasCandidates("w", [{ id: "uid-a", name: "김영희" }, { id: "uid-b", name: "박철수" }]);
    expect(named.sent).toEqual([{ id: "w1", name: "김영희" }, { id: "w2", name: "박철수" }]);
    expect([...named.aliases]).toEqual(["w1", "w2"]);
    expect(named.realId("w2")).toBe("uid-b");
  });

  it("보내지 않은 가명·실제 id는 되돌리지 않는다", () => {
    const named = aliasCandidates("c", [{ id: "doc-1", name: "김지원" }]);
    expect(named.realId("c2")).toBeNull();
    expect(named.realId("doc-1")).toBeNull();
  });

  it("빈 명단이면 가명도 없다", () => {
    const named = aliasCandidates("w", []);
    expect(named.sent).toEqual([]);
    expect(named.aliases.size).toBe(0);
  });
});
