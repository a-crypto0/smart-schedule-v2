// src/domain/shared/documentId.test.ts
import { describe, expect, it } from "vitest";
import { isValidEntityId, isValidFirestoreDocumentId, MAX_ENTITY_ID_LENGTH } from "@/domain/shared/documentId";

describe("document id validation", () => {
  it("rejects Firestore-reserved or path-like document IDs from API inputs", () => {
    expect(isValidFirestoreDocumentId("client-1")).toBe(true);
    expect(isValidFirestoreDocumentId("__reserved__")).toBe(false);
    expect(isValidFirestoreDocumentId("client/child")).toBe(false);
    expect(isValidFirestoreDocumentId("")).toBe(false);
  });

  it("조회 id는 문서 id 규칙에 길이 상한과 `.`/`..`를 더해 거른다(B5-006)", () => {
    expect(isValidEntityId("Xy12abCD34efGH56ijKL")).toBe(true); // 자동 id(20자)
    expect(isValidEntityId("u".repeat(MAX_ENTITY_ID_LENGTH))).toBe(true); // Auth uid 상한
    expect(isValidEntityId("u".repeat(MAX_ENTITY_ID_LENGTH + 1))).toBe(false);
    expect(isValidEntityId("x".repeat(2000))).toBe(false);
    for (const bad of ["a/b", "a/b/c", ".", "..", "__name__", ""]) expect(isValidEntityId(bad)).toBe(false);
  });
});
