import { describe, expect, it } from "vitest";
import {
  buildClientAuditLog,
  buildDataResetAuditLog,
  buildDataResetFailureAuditLog,
  buildHouseCoachShiftAuditLog,
  buildPatternAuditLog,
  buildScheduleAuditLog,
  buildStaffAttendanceAuditLog,
  buildTodoAuditLog,
  buildUnitPriceAuditLog,
  buildUserAdminAuditLog,
} from "@/domain/audit/auditLog";

describe("audit log builders", () => {
  it("builds a minimal schedule mutation audit log without freeform notes", () => {
    const log = buildScheduleAuditLog({
      action: "schedule.create",
      actor: { uid: "staff-1", name: "Staff", role: "staff" },
      schedule: {
        id: "schedule-1",
        date: "2026-06-05",
        clientId: "client-1",
        clientName: "Client",
        service: "활동지원",
        workerId: "worker-1",
        workerName: "Worker",
        startTime: "09:00",
        endTime: "12:00",
        hours: 3,
        note: "private note",
        createdBy: "staff-1",
        updatedBy: "staff-1",
        createdAt: "2026-06-05T03:00:00.000Z",
        updatedAt: "2026-06-05T03:00:00.000Z",
      },
      timestamp: "2026-06-05T03:00:00.000Z",
    });

    expect(log).toEqual({
      action: "schedule.create",
      actorUid: "staff-1",
      actorName: "Staff",
      actorRole: "staff",
      resource: "schedules",
      resourceId: "schedule-1",
      timestamp: "2026-06-05T03:00:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        date: "2026-06-05",
        clientId: "client-1",
        clientName: "Client",
        service: "활동지원",
        workerId: "worker-1",
        workerName: "Worker",
        startTime: "09:00",
        endTime: "12:00",
        hours: 3,
      },
    });
    expect(JSON.stringify(log)).not.toContain("private note");
  });

  it("builds schedule delete audit logs with the same safe summary", () => {
    const log = buildScheduleAuditLog({
      action: "schedule.delete",
      actor: { uid: "staff-1", name: "Staff", role: "staff" },
      schedule: {
        id: "schedule-1",
        date: "2026-06-05",
        clientId: "client-1",
        clientName: "Client",
        service: "활동지원",
        workerId: "worker-1",
        workerName: "Worker",
        startTime: "09:00",
        endTime: "12:00",
        hours: 3,
        note: "private note",
        createdBy: "staff-1",
        updatedBy: "staff-1",
        createdAt: "2026-06-05T03:00:00.000Z",
        updatedAt: "2026-06-05T03:00:00.000Z",
      },
      timestamp: "2026-06-05T03:05:00.000Z",
    });

    expect(log.action).toBe("schedule.delete");
    expect(log.resource).toBe("schedules");
    expect(log.resourceId).toBe("schedule-1");
    expect(log.summary).toEqual({
      date: "2026-06-05",
      clientId: "client-1",
      clientName: "Client",
      service: "활동지원",
      workerId: "worker-1",
      workerName: "Worker",
      startTime: "09:00",
      endTime: "12:00",
      hours: 3,
    });
    expect(JSON.stringify(log)).not.toContain("private note");
  });

  it("records the designated break window only when the schedule has one", () => {
    const schedule = {
      id: "schedule-2",
      date: "2026-06-05",
      clientId: "client-1",
      clientName: "Client",
      service: "돌봄코치",
      workerId: "worker-1",
      workerName: "Worker",
      startTime: "21:00",
      endTime: "06:00",
      isOvernightEnd: true,
      hours: 7,
      note: "",
      createdBy: "staff-1",
      updatedBy: "staff-1",
      createdAt: "2026-06-05T03:00:00.000Z",
      updatedAt: "2026-06-05T03:00:00.000Z",
    };
    const actor = { uid: "staff-1", name: "Staff", role: "staff" as const };
    const withBreak = buildScheduleAuditLog({
      action: "schedule.create", actor, timestamp: "2026-06-05T03:00:00.000Z",
      schedule: { ...schedule, breakStart: "01:00", breakEnd: "03:00" },
    });
    expect(withBreak.summary).toMatchObject({ breakStart: "01:00", breakEnd: "03:00" });
    const without = buildScheduleAuditLog({ action: "schedule.create", actor, timestamp: "2026-06-05T03:00:00.000Z", schedule });
    expect(without.summary).not.toHaveProperty("breakStart");
    expect(without.summary).not.toHaveProperty("breakEnd");
  });

  it("builds user admin audit logs without passwords", () => {
    const log = buildUserAdminAuditLog({
      action: "admin.password.reset",
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      target: {
        uid: "worker-1",
        loginId: "worker01",
        name: "Worker",
        role: "worker",
        email: "worker01@center.local",
        password: "secret-password",
        newPassword: "temporary-password",
      } as unknown as Parameters<typeof buildUserAdminAuditLog>[0]["target"],
      timestamp: "2026-06-05T03:10:00.000Z",
    });

    expect(log).toEqual({
      action: "admin.password.reset",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "users",
      resourceId: "worker-1",
      timestamp: "2026-06-05T03:10:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        loginId: "worker01",
        name: "Worker",
        role: "worker",
        email: "worker01@center.local",
      },
    });
    expect(JSON.stringify(log)).not.toContain("secret-password");
    expect(JSON.stringify(log)).not.toContain("temporary-password");
  });

  it("builds data reset audit logs with collection counts only", () => {
    const log = buildDataResetAuditLog({
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      deletedCounts: {
        schedules: 12,
        todos: 3,
      },
      timestamp: "2026-06-05T03:20:00.000Z",
    });

    expect(log).toEqual({
      action: "admin.data.reset",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "system",
      resourceId: "data-reset",
      timestamp: "2026-06-05T03:20:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        deletedCounts: {
          schedules: 12,
          todos: 3,
        },
        totalDeleted: 15,
      },
    });
  });

  it("builds resumable data reset failure audit logs without SDK details", () => {
    const log = buildDataResetFailureAuditLog({
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      operationId: "op-1",
      currentCollection: "schedules",
      error: "data-reset-failed",
      timestamp: "2026-06-05T03:20:00.000Z",
    });
    expect(log.action).toBe("admin.data.reset.failed");
    expect(log.summary).toEqual({
      operationId: "op-1",
      currentCollection: "schedules",
      error: "data-reset-failed",
    });
  });

  it("builds todo mutation audit logs with core task fields", () => {
    const log = buildTodoAuditLog({
      action: "todo.create",
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      todo: {
        id: "todo-1",
        date: "2026-06-05",
        clientId: null,
        clientName: "",
        content: "센터 회의",
        isDone: false,
        createdBy: "admin-1",
        updatedBy: "admin-1",
        createdAt: "2026-06-05T03:20:00.000Z",
        updatedAt: "2026-06-05T03:20:00.000Z",
      },
      timestamp: "2026-06-05T03:20:00.000Z",
    });

    expect(log).toEqual({
      action: "todo.create",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "todos",
      resourceId: "todo-1",
      timestamp: "2026-06-05T03:20:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        date: "2026-06-05",
        clientId: null,
        clientName: "",
        content: "센터 회의",
        isDone: false,
      },
    });
  });

  it("builds house coach shift mutation audit logs with shift timing", () => {
    const log = buildHouseCoachShiftAuditLog({
      action: "houseCoachShift.create",
      actor: { uid: "staff-1", name: "Staff", role: "staff" },
      shift: {
        id: "shift-1",
        coachId: "coach-1",
        coachName: "Coach",
        date: "2026-06-05",
        startTime: "20:00",
        endTime: "08:00",
        isOvernightEnd: true,
        breakMinutes: 60,
        note: "private note",
        createdBy: "staff-1",
        updatedBy: "staff-1",
        createdAt: "2026-06-05T03:30:00.000Z",
        updatedAt: "2026-06-05T03:30:00.000Z",
      },
      timestamp: "2026-06-05T03:30:00.000Z",
    });

    expect(log).toEqual({
      action: "houseCoachShift.create",
      actorUid: "staff-1",
      actorName: "Staff",
      actorRole: "staff",
      resource: "houseCoachShifts",
      resourceId: "shift-1",
      timestamp: "2026-06-05T03:30:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        coachId: "coach-1",
        coachName: "Coach",
        date: "2026-06-05",
        startTime: "20:00",
        endTime: "08:00",
        isOvernightEnd: true,
        breakMinutes: 60,
      },
    });
    expect(JSON.stringify(log)).not.toContain("private note");
  });

  it("builds pattern mutation audit logs without freeform notes", () => {
    const log = buildPatternAuditLog({
      action: "pattern.create",
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      pattern: {
        id: "pattern-1",
        clientId: "client-1",
        clientName: "Client",
        dayOfWeek: [1, 3],
        service: "활동지원",
        workerId: "worker-1",
        workerName: "Worker",
        startTime: "09:00",
        endTime: "12:00",
        skipHolidays: false,
        holidayPolicy: "only",
        note: "private note",
        isActive: true,
        createdAt: "2026-06-05T03:40:00.000Z",
      },
      timestamp: "2026-06-05T03:40:00.000Z",
    });

    expect(log).toEqual({
      action: "pattern.create",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "patterns",
      resourceId: "pattern-1",
      timestamp: "2026-06-05T03:40:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        clientId: "client-1",
        clientName: "Client",
        dayOfWeek: [1, 3],
        service: "활동지원",
        workerId: "worker-1",
        workerName: "Worker",
        startTime: "09:00",
        endTime: "12:00",
        skipHolidays: false,
        holidayPolicy: "only",
        isActive: true,
      },
    });
    expect(JSON.stringify(log)).not.toContain("private note");
  });

  it("builds unit price mutation audit logs with rate fields", () => {
    const log = buildUnitPriceAuditLog({
      action: "unitPrice.create",
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      unitPrice: {
        id: "price-1",
        year: 2026,
        service: "방문요양",
        grade: "1등급",
        minMinutes: 30,
        maxMinutes: 60,
        basePrice: 12000,
        createdAt: "2026-06-05T03:50:00.000Z",
        updatedAt: "2026-06-05T03:50:00.000Z",
      },
      timestamp: "2026-06-05T03:50:00.000Z",
    });

    expect(log).toEqual({
      action: "unitPrice.create",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "unitPrices",
      resourceId: "price-1",
      timestamp: "2026-06-05T03:50:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        year: 2026,
        service: "방문요양",
        grade: "1등급",
        minMinutes: 30,
        maxMinutes: 60,
        basePrice: 12000,
      },
    });
  });

  it("builds staff attendance mutation audit logs without freeform notes", () => {
    const log = buildStaffAttendanceAuditLog({
      action: "staffAttendance.create",
      actor: { uid: "admin-1", name: "Admin", role: "admin" },
      attendance: {
        id: "attendance-1",
        staffId: "staff-1",
        staffName: "Staff",
        date: "2026-06-05",
        type: "annual",
        note: "private note",
        createdBy: "admin-1",
        updatedBy: "admin-1",
        createdAt: "2026-06-05T04:00:00.000Z",
        updatedAt: "2026-06-05T04:00:00.000Z",
      },
      timestamp: "2026-06-05T04:00:00.000Z",
    });

    expect(log).toEqual({
      action: "staffAttendance.create",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "staffAttendance",
      resourceId: "attendance-1",
      timestamp: "2026-06-05T04:00:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        staffId: "staff-1",
        staffName: "Staff",
        date: "2026-06-05",
        type: "annual",
      },
    });
    expect(JSON.stringify(log)).not.toContain("private note");
  });

  it("builds client mutation audit logs with safe summary fields only", () => {
    const log = buildClientAuditLog({
      action: "client.update",
      actor: { uid: "staff-1", name: "Staff", role: "staff" },
      client: {
        id: "client-1",
        name: "Client",
        assignedStaffIds: ["staff-1", "worker-1"],
        isActive: true,
        createdAt: "2026-06-06T00:00:00.000Z",
        serviceLimits: { activeSupport: 40, careCoach: 12 },
        voucherPrivateValue: "secret memo",
      } as unknown as Parameters<typeof buildClientAuditLog>[0]["client"],
      timestamp: "2026-06-06T01:00:00.000Z",
    });

    expect(log).toEqual({
      action: "client.update",
      actorUid: "staff-1",
      actorName: "Staff",
      actorRole: "staff",
      resource: "clients",
      resourceId: "client-1",
      timestamp: "2026-06-06T01:00:00.000Z",
      expireAt: expect.any(Date),
      summary: {
        name: "Client",
        assignedStaffCount: 2,
        isActive: true,
        serviceLimitKeys: ["activeSupport", "careCoach"],
      },
    });
    expect(JSON.stringify(log)).not.toContain("secret memo");
    expect(JSON.stringify(log)).not.toContain("voucherPrivateValue");
  });
});
