// src/features/calendar/components/helpers/scheduleDisplay.test.ts
import { describe, expect, it } from "vitest";
import { getScheduleDisplayName, getScheduleNameMode } from "@/features/calendar/components/helpers/scheduleDisplay";

const schedule = { clientName: "김대상", workerName: "박지원" };

describe("getScheduleNameMode", () => {
  it("shows the client name to a worker-only user", () => {
    expect(getScheduleNameMode(true, 0)).toBe("client");
    expect(getScheduleNameMode(true, 3)).toBe("client");
  });

  it("shows the worker name when a single client is selected", () => {
    expect(getScheduleNameMode(false, 1)).toBe("worker");
  });

  it("shows both names for multi-client or unfiltered views", () => {
    expect(getScheduleNameMode(false, 0)).toBe("both");
    expect(getScheduleNameMode(false, 2)).toBe("both");
  });
});

describe("getScheduleDisplayName", () => {
  it("maps each mode to the right names", () => {
    expect(getScheduleDisplayName(schedule, "client")).toEqual({ primary: "김대상" });
    expect(getScheduleDisplayName(schedule, "worker")).toEqual({ primary: "박지원" });
    expect(getScheduleDisplayName(schedule, "both")).toEqual({ primary: "김대상", secondary: "박지원" });
  });
});
