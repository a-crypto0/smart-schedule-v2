import { describe, expect, it } from "vitest";
import {
  kstDateTimeToMs,
  kstDateOf,
  selectDueReminders,
  REMINDER_GRACE_MS,
  type ReminderCandidate,
} from "@/domain/notifications/reminderDispatch";

const MIN = 60 * 1000;

function candidate(overrides: Partial<ReminderCandidate>): ReminderCandidate {
  return {
    dispatchKey: "shift:s1:u1",
    type: "shift",
    eventId: "s1",
    uid: "u1",
    startMs: kstDateTimeToMs("2026-07-24", "09:00"),
    title: "근무 시작",
    body: "홍길동",
    url: "/calendar",
    leadMinutes: 10,
    enabled: true,
    ...overrides,
  };
}

describe("kstDateTimeToMs / kstDateOf", () => {
  it("treats date+time as KST (+9, no DST)", () => {
    // 2026-07-24 09:00 KST == 2026-07-24 00:00 UTC
    expect(kstDateTimeToMs("2026-07-24", "09:00")).toBe(Date.UTC(2026, 6, 24, 0, 0));
  });

  it("kstDateOf rolls to the KST calendar day", () => {
    // 2026-07-23 15:30 UTC == 2026-07-24 00:30 KST
    const ms = Date.UTC(2026, 6, 23, 15, 30);
    expect(kstDateOf(ms)).toBe("2026-07-24");
  });
});

describe("selectDueReminders", () => {
  const start = kstDateTimeToMs("2026-07-24", "09:00");

  it("fires exactly at start - leadMinutes", () => {
    const c = candidate({ leadMinutes: 10 });
    expect(selectDueReminders([c], start - 10 * MIN)).toHaveLength(1);
  });

  it("does not fire before the lead window opens", () => {
    const c = candidate({ leadMinutes: 10 });
    expect(selectDueReminders([c], start - 11 * MIN)).toHaveLength(0);
  });

  it("still fires slightly after start (within grace)", () => {
    const c = candidate({ leadMinutes: 10 });
    expect(selectDueReminders([c], start + REMINDER_GRACE_MS - 1)).toHaveLength(1);
  });

  it("stops firing once past the grace window", () => {
    const c = candidate({ leadMinutes: 10 });
    expect(selectDueReminders([c], start + REMINDER_GRACE_MS)).toHaveLength(0);
  });

  it("respects leadMinutes = 0 (fire at start)", () => {
    const c = candidate({ leadMinutes: 0 });
    expect(selectDueReminders([c], start - 1)).toHaveLength(0);
    expect(selectDueReminders([c], start)).toHaveLength(1);
  });

  it("skips candidates with the reminder type disabled", () => {
    const c = candidate({ enabled: false });
    expect(selectDueReminders([c], start - 10 * MIN)).toHaveLength(0);
  });
});
