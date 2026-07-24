import { describe, expect, it } from "vitest";
import { formatAuditAction, formatAuditSummary } from "@/features/settings/components/auditLogView";
import type { AuditLog } from "@/domain/audit/auditLog";

describe("audit log view helpers", () => {
  it("formats schedule audit actions and summaries", () => {
    const log: AuditLog = {
      action: "schedule.create",
      actorUid: "staff-1",
      actorName: "Staff",
      actorRole: "staff",
      resource: "schedules",
      resourceId: "schedule-1",
      timestamp: "2026-06-05T03:00:00.000Z",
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
    };

    expect(formatAuditAction(log.action)).toBe("근무 생성");
    expect(formatAuditSummary(log)).toBe("2026-06-05 Client 활동지원 Worker 09:00-12:00 3h");
  });

  it("formats admin and data reset audit summaries", () => {
    expect(formatAuditAction("admin.password.reset")).toBe("비밀번호 초기화");
    expect(formatAuditSummary({
      action: "admin.data.reset",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "system",
      resourceId: "data-reset",
      timestamp: "2026-06-05T03:20:00.000Z",
      summary: {
        deletedCounts: { schedules: 12, todos: 3 },
        totalDeleted: 15,
      },
    })).toBe("총 15건 삭제");
  });

  it("formats unit price and staff attendance audit summaries", () => {
    expect(formatAuditAction("unitPrice.create")).toBe("단가 생성");
    expect(formatAuditSummary({
      action: "unitPrice.create",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "unitPrices",
      resourceId: "price-1",
      timestamp: "2026-06-05T03:50:00.000Z",
      summary: {
        year: 2026,
        service: "방문요양",
        grade: "1등급",
        minMinutes: 30,
        maxMinutes: 60,
        basePrice: 12000,
      },
    } as AuditLog)).toBe("2026 방문요양 1등급 30-60분 12,000원");

    expect(formatAuditAction("staffAttendance.delete")).toBe("직원 근태 삭제");
    expect(formatAuditSummary({
      action: "staffAttendance.delete",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "staffAttendance",
      resourceId: "attendance-1",
      timestamp: "2026-06-05T04:00:00.000Z",
      summary: {
        staffId: "staff-1",
        staffName: "Staff",
        date: "2026-06-05",
        type: "annual",
      },
    } as AuditLog)).toBe("2026-06-05 Staff annual");
  });

  it("formats announcement audit actions and summaries", () => {
    expect(formatAuditAction("announcement.send")).toBe("공지 발송");
    expect(formatAuditSummary({
      action: "announcement.send",
      actorUid: "staff-1",
      actorName: "Staff",
      actorRole: "staff",
      resource: "announcements",
      resourceId: "a-1",
      timestamp: "2026-07-24T01:00:00.000Z",
      summary: {
        title: "회의 안내",
        targetType: "client",
        clientId: "client-1",
        clientName: "홍길동",
        recipientCount: 3,
      },
    } as AuditLog)).toBe("홍길동 / 회의 안내 (3명)");
    expect(formatAuditSummary({
      action: "announcement.send",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "announcements",
      resourceId: "a-2",
      timestamp: "2026-07-24T02:00:00.000Z",
      summary: { title: "전체 공지", targetType: "center", recipientCount: 12 },
    } as AuditLog)).toBe("센터 전체 / 전체 공지 (12명)");
  });

  it("formats client audit actions and summaries", () => {
    expect(formatAuditAction("client.update")).toBe("대상자 수정");
    expect(formatAuditSummary({
      action: "client.update",
      actorUid: "staff-1",
      actorName: "Staff",
      actorRole: "staff",
      resource: "clients",
      resourceId: "client-1",
      timestamp: "2026-06-06T01:00:00.000Z",
      summary: {
        name: "Client",
        assignedStaffCount: 2,
        isActive: false,
        serviceLimitKeys: ["activeSupport", "careCoach"],
      },
    } as AuditLog)).toBe("Client / 담당 2명 / 한도 2개 / 비활성");
  });
});
