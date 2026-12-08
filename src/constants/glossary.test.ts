// src/constants/glossary.test.ts
import { describe, it, expect } from "vitest";
import { SERVICES } from "./index";
import { GLOSSARY, GLOSSARY_ORDER, SERVICE_DESCRIPTIONS } from "./glossary";

// 앱에서 InfoTip(termKey=...)로 실제 참조하는 용어 키. 새 참조를 추가하면 여기에도 반영해
// glossary 누락으로 팝오버가 조용히 사라지는 것을 방지한다.
const REFERENCED_TERM_KEYS = [
  "가산", "이월", "바우처", "한도", "확장형", "등급", "연간풀", "두명지원", "근무불가",
] as const;

describe("glossary", () => {
  it("모든 서비스에 한 줄 설명이 있다", () => {
    for (const s of SERVICES) {
      expect(SERVICE_DESCRIPTIONS[s], `${s} 설명 누락`).toBeTruthy();
    }
  });

  it("SERVICE_DESCRIPTIONS에 서비스 외 잉여 키가 없다", () => {
    expect(Object.keys(SERVICE_DESCRIPTIONS).sort()).toEqual([...SERVICES].sort());
  });

  it("GLOSSARY_ORDER의 모든 키가 GLOSSARY에 존재한다", () => {
    for (const k of GLOSSARY_ORDER) {
      expect(GLOSSARY[k], `${k} 항목 누락`).toBeTruthy();
    }
  });

  it("모든 GLOSSARY 항목이 term/def를 갖는다", () => {
    for (const [key, entry] of Object.entries(GLOSSARY)) {
      expect(entry.term, `${key}.term`).toBeTruthy();
      expect(entry.def.length, `${key}.def 너무 짧음`).toBeGreaterThan(10);
    }
  });

  it("확장형 설명은 입력한 시간이 아니라 그 해 정해진 시간을 복지부에서 뺀다고 안내한다(A2-002)", () => {
    // 예전 문구('입력한 확장형 시간만큼 활동지원 한도에서 차감')대로 이용 시간을 넣은 운영자는
    // 현황 표의 20h 차감을 오류로 읽는다. 업무 결정(2026-11-10)과 같은 규칙을 안내해야 한다.
    for (const text of [GLOSSARY["확장형"].def, SERVICE_DESCRIPTIONS["주간활동"]]) {
      expect(text).toContain("복지부");
      expect(text).toContain("그 해 정해진 시간");
      expect(text).not.toMatch(/확장형 시간만큼|활동지원 한도에서 차감/);
    }
    expect(GLOSSARY["확장형"].def).toContain("이용 시간과는 무관");
  });

  it("InfoTip이 참조하는 용어 키가 모두 정의돼 있다", () => {
    for (const k of REFERENCED_TERM_KEYS) {
      expect(GLOSSARY[k], `${k} 참조되나 미정의`).toBeTruthy();
    }
  });
});
