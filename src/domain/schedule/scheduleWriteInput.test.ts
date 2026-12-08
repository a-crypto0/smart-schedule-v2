// src/domain/schedule/scheduleWriteInput.test.ts
// 화면이 보내는 근무 입력 — 쓰기 계약 필드만, 2인 동시 지원 표시는 다시 저장일 때만(A5-053).
import { describe, expect, it } from "vitest";
import { newScheduleWriteInput, resavedScheduleWriteInput, serviceChangedWriteInput } from "@/domain/schedule/scheduleWriteInput";
import type { Schedule } from "@/types";

const stored: Schedule = {
  id: "s1", date: "2026-08-10", clientId: "c1", clientName: "대상자", service: "활동지원", workerId: "w1", workerName: "인력",
  startTime: "22:00", endTime: "02:00", isOvernightEnd: true, pairSupport: true, hours: 3.5, bonusHours: 2, hasWarning: true,
  splitBonusAtMidnight: true, note: "메모", createdBy: "u", updatedBy: "u", createdAt: "t", updatedAt: "t",
};
const CONTRACT = ["clientId", "date", "endTime", "isOvernightEnd", "note", "service", "startTime", "workerId"];

describe("scheduleWriteInput", () => {
  it("새 근무는 쓰기 계약 필드만 싣고 2인 동시 지원 표시는 싣지 않는다", () => {
    const write = newScheduleWriteInput(stored, "2026-09-07");
    expect(Object.keys(write).sort()).toEqual(CONTRACT);
    expect(write).toMatchObject({ date: "2026-09-07", isOvernightEnd: true, note: "메모" });
  });

  it("다시 저장은 2인 동시 지원 표시를 그대로 싣는다 — 날짜를 주지 않으면 원래 날짜", () => {
    expect(resavedScheduleWriteInput(stored)).toEqual({ ...newScheduleWriteInput(stored, "2026-08-10"), pairSupport: true });
    expect(resavedScheduleWriteInput(stored, "2026-08-12").date).toBe("2026-08-12");
    expect(resavedScheduleWriteInput({ ...stored, pairSupport: false })).not.toHaveProperty("pairSupport");
  });

  it("메모 없는 옛 문서도 문자열로 보낸다(서버는 문자열만 받는다), 자정 넘김이 아니면 키를 싣지 않는다", () => {
    const legacy = { ...stored, note: undefined as unknown as string, isOvernightEnd: false };
    expect(newScheduleWriteInput(legacy, "2026-09-07")).toEqual({
      date: "2026-09-07", clientId: "c1", service: "활동지원", workerId: "w1", startTime: "22:00", endTime: "02:00", note: "",
    });
  });

  it("서비스만 바꿔 다시 저장하면 바꿀 서비스도 2인 지원이 될 때만 표시를 싣는다(A2-006)", () => {
    expect(serviceChangedWriteInput(stored, "자부담")).toEqual({ ...resavedScheduleWriteInput(stored), service: "자부담" });
    expect(serviceChangedWriteInput(stored, "돌봄코치").pairSupport).toBe(true);
    // 방문요양은 2인 지원이 없다 — 표시를 실으면 서버가 invalid-pair-support로 배치 전체를 거부한다.
    expect(serviceChangedWriteInput(stored, "방문요양")).toEqual({ ...newScheduleWriteInput(stored, "2026-08-10"), service: "방문요양" });
    expect(serviceChangedWriteInput({ ...stored, pairSupport: false }, "자부담")).not.toHaveProperty("pairSupport");
  });
});
