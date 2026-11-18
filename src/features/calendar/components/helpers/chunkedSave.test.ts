// src/features/calendar/components/helpers/chunkedSave.test.ts
// 150건 경계(A5-002) — 한 번에 들어가는 150건까지는 안내가 없고, 151건부터 나눠 저장한다고 알린다.
import { describe, expect, it } from "vitest";
import { chunkedSaveNotice, partialSaveMessage } from "./chunkedSave";

describe("chunkedSaveNotice", () => {
  it("150건 이하는 한 요청(한 트랜잭션)이라 안내하지 않는다", () => {
    expect(chunkedSaveNotice(0)).toBeNull();
    expect(chunkedSaveNotice(150)).toBeNull();
  });

  it("151건부터 몇 번에 나눠 저장하는지 알린다", () => {
    expect(chunkedSaveNotice(151)).toMatch(/^151건을 150건씩 2번에 나눠 저장합니다/);
    expect(chunkedSaveNotice(301)).toMatch(/^301건을 150건씩 3번에/);
    // 대상자별로 모아 보내므로 실패 때 남는 것은 날짜 앞부분이 아니라 먼저 보낸 대상자의 근무다(B4-001).
    expect(chunkedSaveNotice(151)).toContain("(대상자별로 모아서). 중간에 실패하면 먼저 보낸 대상자의 근무만 저장되고");
  });
});

describe("partialSaveMessage", () => {
  it("저장된 건수와 남은 건수, 사유를 함께 말한다", () => {
    expect(partialSaveMessage(150, 151, "schedule-overlap"))
      .toBe("151건 중 먼저 보낸 150건은 저장됐고 나머지 1건은 저장되지 않았습니다: schedule-overlap. 다시 누르면 저장되지 않은 근무만 이어서 저장합니다.");
  });
});
