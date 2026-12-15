// src/features/settings/components/auditLogView.test.ts
import { describe, expect, it } from "vitest";
import {
  AUDIT_RESOURCE_FILTERS,
  formatAuditAction,
  formatAuditSummary,
  matchesAuditResource,
} from "@/features/settings/components/auditLogView";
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
    // 2인 동시 지원은 예외라 변경 이력에서 눈에 띄어야 한다
    expect(formatAuditSummary({ ...log, summary: { ...log.summary, pairSupport: true } }))
      .toBe("2026-06-05 Client 활동지원 Worker 09:00-12:00 3h (2인 동시 지원)");
    // 지운 근무를 되돌린 저장은 새 근무와 구분된다(설계 D4-04)
    expect(formatAuditSummary({ ...log, summary: { ...log.summary, undo: true } }))
      .toBe("2026-06-05 Client 활동지원 Worker 09:00-12:00 3h (되돌림)");
  });

  it("대상자 지움·복구·완전 삭제와 역할 변경 전·후를 구분해 보인다(설계 D4-04)", () => {
    expect(formatAuditAction("client.delete")).toBe("대상자 비활성화");
    expect(formatAuditAction("client.restore")).toBe("대상자 복구");
    expect(formatAuditAction("client.hardDelete")).toBe("대상자 완전 삭제");
    const account: AuditLog = {
      action: "admin.account.update",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "users",
      resourceId: "u1",
      timestamp: "2026-06-05T03:20:00.000Z",
      summary: { name: "겸직", role: "coach", rolesBefore: ["coach", "worker"], rolesAfter: ["coach"] },
    };
    expect(formatAuditSummary(account)).toBe("겸직 / coach / 역할 주거코치·지원인력 → 주거코치");
    // 이 표시 전의 기록은 대표 역할만 있다
    expect(formatAuditSummary({ ...account, summary: { name: "겸직", role: "coach" } })).toBe("겸직 / coach");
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

  it("근무 다시 계산은 범위·서비스·고친 건수와 건너뛴·멈춘 표시를 보인다", () => {
    expect(formatAuditAction("admin.schedule.recalc")).toBe("근무 다시 계산");
    const log = {
      action: "admin.schedule.recalc" as const,
      actorUid: "admin-1",
      actorName: "관리자",
      actorRole: "admin",
      resource: "system" as const,
      resourceId: "schedule-recalc" as const,
      timestamp: "2026-12-08T07:08:09.000Z",
      summary: { from: "2026-12-01", to: "2026-12-31", services: ["돌봄코치", "일용근로"], changedCount: 12, skippedCount: 0 },
    };
    expect(formatAuditSummary(log)).toBe("2026-12-01 ~ 2026-12-31 돌봄코치·일용근로 / 근무 12건");
    expect(formatAuditSummary({ ...log, summary: { ...log.summary, skippedCount: 3, incomplete: true } }))
      .toBe("2026-12-01 ~ 2026-12-31 돌봄코치·일용근로 / 근무 12건 · 그 사이 바뀌어 건너뜀 3건 · 도중에 멈춤");
    // 공휴일 변경 뒤 바뀐 날짜만, 자정 분할 변경 뒤 대상자 한 명만(설계 E32).
    expect(formatAuditSummary({ ...log, summary: { ...log.summary, from: "2026-12-24", to: "2026-12-25", dates: ["2026-12-24", "2026-12-25"] } }))
      .toBe("공휴일이 바뀐 2일(2026-12-24 ~ 2026-12-25) 돌봄코치·일용근로 / 근무 12건");
    expect(formatAuditSummary({ ...log, summary: { ...log.summary, clientId: "c1", clientName: "김민수" } }))
      .toBe("2026-12-01 ~ 2026-12-31 김민수 님만 돌봄코치·일용근로 / 근무 12건");
  });

  it("운영 스크립트 일괄 수정은 고친 문서 수·필드·변경 전 값 파일 이름을 보인다", () => {
    expect(formatAuditAction("system.migration.run")).toBe("운영 스크립트 일괄 수정");
    expect(formatAuditSummary({
      action: "system.migration.run",
      actorUid: "system:migration",
      actorName: "운영 스크립트",
      actorRole: "system",
      resource: "system",
      resourceId: "migrate:recalc-surcharge-break",
      timestamp: "2026-11-25T07:08:09.000Z",
      summary: { changedCount: 4, fields: ["bonusHours", "hours"], changeLogFile: "migrate-recalc-surcharge-break-2026-11-25T07-08-09.jsonl" },
    })).toBe("문서 4건 (bonusHours·hours) / 변경 전 값: migrate-recalc-surcharge-break-2026-11-25T07-08-09.jsonl");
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

    const entitlement = {
      action: "settings.staffLeaveEntitlement.update",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "settings",
      resourceId: "staffLeaveEntitlements",
      timestamp: "2026-06-05T04:10:00.000Z",
      summary: { key: "staffLeaveEntitlement", staffId: "staff-1", days: 15 },
    } as AuditLog;
    expect(formatAuditSummary(entitlement)).toBe("연차 부여 15일 (staff-1)");
    // 비우기(설계 D4-02 ③)는 일수 대신 '비움'
    expect(formatAuditSummary({ ...entitlement, summary: { key: "staffLeaveEntitlement", staffId: "staff-1", cleared: true } } as AuditLog))
      .toBe("연차 부여 비움 (staff-1)");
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
        assigneeCount: 2,
        isActive: false,
        serviceLimitKeys: ["activeSupport", "careCoach"],
      },
    } as AuditLog)).toBe("Client / 담당 2명 / 한도 2개 / 비활성");
  });

  it("설계 U38 전 기록의 담당 수(assignedStaffCount)도 읽는다 — 변경 이력은 초기화로 지워지지 않는다", () => {
    expect(formatAuditSummary({
      action: "client.update",
      actorUid: "u1",
      actorName: "U1",
      actorRole: "admin",
      resource: "clients",
      resourceId: "client-1",
      timestamp: "2026-06-06T01:00:00.000Z",
      summary: { name: "Client", assignedStaffCount: 3, isActive: true, serviceLimitKeys: [] },
    } as unknown as AuditLog)).toBe("Client / 담당 3명 / 한도 0개");
  });

  it("상시 가용성 해제를 '0개 요일'(모든 요일 불가)과 구분해 보여준다", () => {
    const base = {
      action: "workerAvailability.weekly.update",
      actorUid: "admin-1",
      actorName: "Admin",
      actorRole: "admin",
      resource: "workerAvailability",
      resourceId: "weekly",
      timestamp: "2026-11-03T01:00:00.000Z",
    } as const;
    expect(formatAuditSummary({ ...base, summary: { workerId: "w1", weeklyUnset: true } }))
      .toBe("w1 상시 가용성 미설정(언제든 근무 가능)");
    expect(formatAuditSummary({ ...base, summary: { workerId: "w1", weekdayCount: 0 } }))
      .toBe("w1 상시 가용성 0개 요일");
  });

  it("AI 해석 로그는 종류마다 제 건수를 보여준다 — 근무표 조정이 'undefined건'으로 나오던 것(A3-020)", () => {
    const base = {
      actorUid: "staff-1", actorName: "Staff", actorRole: "staff", resource: "ai", timestamp: "2026-11-17T01:00:00.000Z",
    } as const;
    expect(formatAuditAction("ai.parseRoster")).toBe("근무표 조정 자연어 해석");
    expect(formatAuditSummary({
      ...base, action: "ai.parseRoster", resourceId: "parse-roster", summary: { inputLength: 18, instructionCount: 2 },
    } as AuditLog)).toBe("입력 18자 → 조정 지시 2건");
    expect(formatAuditSummary({
      ...base, action: "ai.parseAvailability", resourceId: "parse-availability", summary: { inputLength: 40, entryCount: 3 },
    } as AuditLog)).toBe("입력 40자 → 해석 3건");
    // 빌더를 쓰기 전 기록(액션 `ai-roster-parse`)도 같은 문구로 — 감사 로그는 2년 남는다.
    const legacy = { ...base, action: "ai-roster-parse", resourceId: "parse-roster", summary: { inputLength: 18, instructionCount: 2 } };
    expect(formatAuditAction(legacy.action)).toBe("근무표 조정 자연어 해석");
    expect(formatAuditSummary(legacy as unknown as AuditLog)).toBe("입력 18자 → 조정 지시 2건");
  });

  it("거르기가 기록 종류 전부를 덮는다 — 첫 마디가 같아야 걸린다(설계 D5-06)", () => {
    expect(AUDIT_RESOURCE_FILTERS.map((filter) => filter.value)).toEqual([
      "schedule", "client", "todo", "pattern", "scenario", "houseCoachShift", "workerAvailability", "staffAttendance",
      "holiday", "unitPrice", "monthlyRate", "settings", "ai", "admin", "account", "user", "system",
    ]);
    expect(matchesAuditResource("houseCoachShift.create", "houseCoachShift")).toBe(true);
    expect(matchesAuditResource("houseCoachShift.create", "houseCoach")).toBe(false);
    expect(matchesAuditResource("system.migration.run", "system")).toBe(true);
    expect(matchesAuditResource("scenario.update", "")).toBe(true);
    expect(matchesAuditResource("schedule.update", "scenario")).toBe(false);
  });
});
