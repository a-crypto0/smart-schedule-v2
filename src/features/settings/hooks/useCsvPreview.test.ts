// src/features/settings/hooks/useCsvPreview.test.ts
import { describe, expect, it } from "vitest";
import { subjectParticle } from "@/features/settings/hooks/useCsvPreview";

describe("subjectParticle", () => {
  // 세 화면의 성공 토스트를 하나로 합치면서 조사를 계산으로 바꿨다.
  // 문구가 예전과 글자까지 같은지 여기서 고정한다.
  it("matches the wording the three CSV screens used before unification", () => {
    expect(`3개의 계정${subjectParticle("계정")} 준비되었습니다.`).toBe("3개의 계정이 준비되었습니다.");
    expect(`3개의 대상자${subjectParticle("대상자")} 준비되었습니다.`).toBe("3개의 대상자가 준비되었습니다.");
    expect(`3개의 패턴${subjectParticle("패턴")} 준비되었습니다.`).toBe("3개의 패턴이 준비되었습니다.");
  });

  it("picks 이 after a final consonant and 가 without one", () => {
    expect(subjectParticle("근무")).toBe("가");   // 받침 없음
    expect(subjectParticle("할일")).toBe("이");   // ㄹ 받침
  });

  it("falls back to 가 for non-Hangul labels (받침 판정 불가)", () => {
    expect(subjectParticle("CSV")).toBe("가");
  });
});
