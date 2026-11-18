// src/features/calendar/components/helpers/chunkedSave.test.ts
// 150건 경계(A5-002) — 한 번에 들어가는 150건까지는 안내가 없고, 151건부터 나눠 저장한다고 알린다. 실제로 나가는 순서(대상자별·날짜순)와
// 쓰기 상한(480)에 걸릴 묶음은 서비스와 같은 계획(`planChunkedSave`)으로 말한다(B4-001 리뷰 반영).
import { describe, expect, it } from "vitest";
import { chunkedSaveNotice, partialSaveMessage } from "./chunkedSave";

const outline = (total: number, grouped: boolean, overWriteCapChunks: number[] = []) => ({
  items: Array.from({ length: total }, (_, index) => index), grouped, overWriteCapChunks,
});

describe("chunkedSaveNotice", () => {
  it("150건 이하는 한 요청(한 트랜잭션)이라 안내하지 않는다", () => {
    expect(chunkedSaveNotice(outline(0, false))).toBeNull();
    expect(chunkedSaveNotice(outline(150, false))).toBeNull();
  });

  it("151건부터 몇 번에 나눠 저장하는지 알린다 — 대상자별로 모아 보낼 때와 날짜순 그대로일 때 실패 때 남는 것이 다르다", () => {
    expect(chunkedSaveNotice(outline(151, true))).toMatch(/^151건을 150건씩 2번에 나눠 저장합니다/);
    expect(chunkedSaveNotice(outline(301, true))).toMatch(/^301건을 150건씩 3번에/);
    // 대상자별로 모아 보내므로 실패 때 남는 것은 날짜 앞부분이 아니라 먼저 보낸 대상자의 근무다(B4-001).
    expect(chunkedSaveNotice(outline(151, true))).toContain("(대상자별로 모아서). 중간에 실패하면 먼저 보낸 대상자의 근무만 저장되고");
    // 묶음순이 서버 읽기를 늘리면 날짜순 그대로 나간다 — "대상자별로"라고 하지 않는다.
    const dateOrder = chunkedSaveNotice(outline(151, false));
    expect(dateOrder).toContain("(날짜순으로). 중간에 실패하면 먼저 보낸 근무만 저장되고");
    expect(dateOrder).not.toContain("대상자별");
  });

  it("쓰기 상한에 걸릴 묶음이 있으면 몇 번째인지와 함께 대상자를 나눠 적용하라고 한다 — 150건 이하 한 요청도", () => {
    expect(chunkedSaveNotice(outline(450, false, [1, 2])))
      .toBe("450건을 150건씩 3번에 나눠 저장합니다(날짜순으로). 중간에 실패하면 먼저 보낸 근무만 저장되고, 다시 누르면 저장되지 않은 근무만 이어서 저장합니다. "
        + "⚠️ 1·2번째 묶음에 대상자·지원인력이 많아 한 번에 저장할 수 있는 양을 넘어 거부될 수 있습니다 — 대상자를 30명 이하로 나눠 적용하세요.");
    expect(chunkedSaveNotice(outline(900, false, [1, 2, 3, 4]))).toContain("⚠️ 1·2·3번째 묶음 등에 대상자·지원인력이 많아");
    expect(chunkedSaveNotice(outline(150, false, [1])))
      .toBe("⚠️ 저장할 근무에 대상자·지원인력이 많아 한 번에 저장할 수 있는 양을 넘어 거부될 수 있습니다 — 대상자를 30명 이하로 나눠 적용하세요.");
  });
});

describe("partialSaveMessage", () => {
  it("저장된 건수와 남은 건수, 사유를 함께 말한다", () => {
    expect(partialSaveMessage(150, 151, "schedule-overlap"))
      .toBe("151건 중 먼저 보낸 150건은 저장됐고 나머지 1건은 저장되지 않았습니다: schedule-overlap. 다시 누르면 저장되지 않은 근무만 이어서 저장합니다.");
  });
});
