// src/domain/audit/auditLog.ts
// 리소스별 감사 로그 빌더. 타입 정의는 auditLog.types.ts.
import type { Client, Holiday, HouseCoachShift, MonthlyRateSheet, Pattern, Schedule, StaffAttendance, Todo, UnitPrice } from "@/types";
import { auditEnvelope } from "@/domain/audit/auditEnvelope";
import type {
  AuditActor,
  AuditLog,
  ClientAuditAction,
  ClientAuditLog,
  DataResetAuditLog,
  DataResetFailureAuditLog,
  MigrationAuditLog,
  ScheduleRecalcAuditLog,
  RetentionCleanupAuditLog,
  HolidayAuditAction,
  HolidayAuditLog,
  HouseCoachShiftAuditAction,
  HouseCoachShiftAuditLog,
  MonthlyRateAuditLog,
  PatternAuditAction,
  PatternAuditLog,
  ScenarioAuditAction,
  ScenarioAuditLog,
  ScheduleAuditAction,
  AiParseAuditLog,
  AiRosterParseAuditLog,
  SettingsAuditLog,
  WorkerAvailabilityAuditAction,
  WorkerAvailabilityAuditLog,
  StaffAttendanceAuditAction,
  StaffAttendanceAuditLog,
  TodoAuditAction,
  TodoAuditLog,
  UnitPriceAuditAction,
  UnitPriceAuditLog,
  UserAdminAuditAction,
  UserAdminAuditLog,
} from "@/domain/audit/auditLog.types";

// 타입은 여기서 재노출한다 — 소비처(서버 라우트 20여 곳)의 진입점은 계속 `auditLog`다.
export * from "@/domain/audit/auditLog.types";

export function buildScheduleAuditLog({
  action,
  actor,
  schedule,
  timestamp,
  undo,
}: {
  action: ScheduleAuditAction;
  actor: AuditActor;
  schedule: Schedule;
  timestamp: string;
  /** 되돌림 저장(설계 D4-04) — 근무 문서에는 없고 기록에만 남는다. */
  undo?: boolean;
}): AuditLog {
  return {
    ...auditEnvelope(action, actor, schedule.id, timestamp),
    resource: "schedules",
    summary: {
      date: schedule.date,
      clientId: schedule.clientId,
      clientName: schedule.clientName,
      service: schedule.service,
      workerId: schedule.workerId,
      workerName: schedule.workerName,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      hours: schedule.hours,
      ...(schedule.pairSupport && { pairSupport: true as const }),
      ...(undo && { undo: true as const }),
    },
  };
}

export function buildClientAuditLog({
  action,
  actor,
  client,
  timestamp,
}: {
  action: ClientAuditAction;
  actor: AuditActor;
  client: Client;
  timestamp: string;
}): ClientAuditLog {
  return {
    ...auditEnvelope(action, actor, client.id, timestamp),
    resource: "clients",
    summary: {
      name: client.name,
      assignedStaffCount: Array.isArray(client.assignedStaffIds) ? client.assignedStaffIds.length : 0,
      isActive: client.isActive,
      serviceLimitKeys: Object.keys(client.serviceLimits ?? {}),
    },
  };
}

export function buildTodoAuditLog({
  action,
  actor,
  todo,
  timestamp,
}: {
  action: TodoAuditAction;
  actor: AuditActor;
  todo: Todo;
  timestamp: string;
}): TodoAuditLog {
  return {
    ...auditEnvelope(action, actor, todo.id, timestamp),
    resource: "todos",
    summary: {
      date: todo.date,
      clientId: todo.clientId,
      clientName: todo.clientName,
      content: todo.content,
      isDone: todo.isDone,
      // 공개 범위를 넓히면 사회복지사의 메모가 지원인력에게 열린다 — 누가 열었는지 남긴다(B5-013).
      visibleToWorkers: todo.visibleToWorkers === true,
    },
  };
}

export function buildHouseCoachShiftAuditLog({
  action,
  actor,
  shift,
  timestamp,
}: {
  action: HouseCoachShiftAuditAction;
  actor: AuditActor;
  shift: HouseCoachShift;
  timestamp: string;
}): HouseCoachShiftAuditLog {
  return {
    ...auditEnvelope(action, actor, shift.id, timestamp),
    resource: "houseCoachShifts",
    summary: {
      coachId: shift.coachId,
      coachName: shift.coachName,
      date: shift.date,
      ...(shift.dayType && shift.dayType !== "work" && { dayType: shift.dayType }),
      ...(typeof shift.shiftCode === "string" && { shiftCode: shift.shiftCode }),
      startTime: shift.startTime,
      endTime: shift.endTime,
      isOvernightEnd: shift.isOvernightEnd,
      ...(typeof shift.breakMinutes === "number" && { breakMinutes: shift.breakMinutes }),
      ...(typeof shift.nightBreakMinutes === "number" && { nightBreakMinutes: shift.nightBreakMinutes }),
      ...(typeof shift.educationMinutes === "number" && { educationMinutes: shift.educationMinutes }),
    },
  };
}

export function buildPatternAuditLog({
  action,
  actor,
  pattern,
  timestamp,
}: {
  action: PatternAuditAction;
  actor: AuditActor;
  pattern: Pattern;
  timestamp: string;
}): PatternAuditLog {
  return {
    ...auditEnvelope(action, actor, pattern.id, timestamp),
    resource: "patterns",
    summary: {
      clientId: pattern.clientId,
      clientName: pattern.clientName,
      dayOfWeek: pattern.dayOfWeek,
      service: pattern.service,
      workerId: pattern.workerId,
      workerName: pattern.workerName,
      startTime: pattern.startTime,
      endTime: pattern.endTime,
      ...(pattern.holidayPolicy && { holidayPolicy: pattern.holidayPolicy }),
      isActive: pattern.isActive,
    },
  };
}

export function buildUnitPriceAuditLog({
  action,
  actor,
  unitPrice,
  timestamp,
}: {
  action: UnitPriceAuditAction;
  actor: AuditActor;
  unitPrice: UnitPrice;
  timestamp: string;
}): UnitPriceAuditLog {
  return {
    ...auditEnvelope(action, actor, unitPrice.id, timestamp),
    resource: "unitPrices",
    summary: {
      year: unitPrice.year,
      service: unitPrice.service,
      grade: unitPrice.grade,
      minMinutes: unitPrice.minMinutes,
      maxMinutes: unitPrice.maxMinutes,
      basePrice: unitPrice.basePrice,
    },
  };
}

export function buildMonthlyRateAuditLog({
  actor,
  sheet,
  timestamp,
}: {
  actor: AuditActor;
  sheet: MonthlyRateSheet;
  timestamp: string;
}): MonthlyRateAuditLog {
  return {
    ...auditEnvelope("monthlyRate.update", actor, sheet.id, timestamp),
    resource: "monthlyRates",
    summary: {
      scope: sheet.scope,
      year: sheet.year,
      month: sheet.month,
      defaultRate: sheet.defaultRate,
      entryCount: Object.keys(sheet.rates).length,
    },
  };
}

export function buildStaffAttendanceAuditLog({
  action,
  actor,
  attendance,
  timestamp,
}: {
  action: StaffAttendanceAuditAction;
  actor: AuditActor;
  attendance: StaffAttendance;
  timestamp: string;
}): StaffAttendanceAuditLog {
  return {
    ...auditEnvelope(action, actor, attendance.id, timestamp),
    resource: "staffAttendance",
    summary: {
      staffId: attendance.staffId,
      staffName: attendance.staffName,
      date: attendance.date,
      type: attendance.type,
    },
  };
}

export function buildHolidayAuditLog({
  action,
  actor,
  holiday,
  timestamp,
}: {
  action: HolidayAuditAction;
  actor: AuditActor;
  holiday: Holiday;
  timestamp: string;
}): HolidayAuditLog {
  return {
    ...auditEnvelope(action, actor, holiday.date, timestamp),
    resource: "holidays",
    summary: {
      date: holiday.date,
      name: holiday.name,
      ...(holiday.isManual && { isManual: true }),
      ...(holiday.isAutoAdded && { isAutoAdded: true }),
    },
  };
}

export function buildHolidayApiKeyAuditLog({
  actor,
  timestamp,
}: {
  actor: AuditActor;
  timestamp: string;
}): SettingsAuditLog {
  return {
    ...auditEnvelope("settings.holidayApiKey.update", actor, "apiConfig", timestamp),
    resource: "settings",
    summary: {
      key: "holidayApiKey",
    },
  };
}

export function buildTeamConfigAuditLog({
  actor,
  timestamp,
  teamCount,
}: {
  actor: AuditActor;
  timestamp: string;
  teamCount: number;
}): SettingsAuditLog {
  return {
    ...auditEnvelope("settings.teamConfig.update", actor, "teamConfig", timestamp),
    resource: "settings",
    summary: {
      key: "teamConfig",
      teamCount,
    },
  };
}

export function buildHouseCoachConfigAuditLog({
  actor,
  timestamp,
  presetCount,
  coachParamCount,
}: {
  actor: AuditActor;
  timestamp: string;
  presetCount: number;
  coachParamCount: number;
}): SettingsAuditLog {
  return {
    ...auditEnvelope("settings.houseCoachConfig.update", actor, "houseCoachConfig", timestamp),
    resource: "settings",
    summary: {
      key: "houseCoachConfig",
      presetCount,
      coachParamCount,
    },
  };
}

/**
 * 지원인력 가용성 변경 로그.
 * ⚠️ 불가 사유(reason)와 날짜 목록은 담지 않는다 — 감사 로그는 2년 보관에 admin 열람이라,
 * 건강 관련 사유가 그대로 쌓이면 안 된다. "언제 누가 몇 건으로 바꿨나"까지만 남긴다.
 */
export function buildWorkerAvailabilityAuditLog({
  action,
  actor,
  workerId,
  monthKey,
  blockCount,
  weekdayCount,
  weeklyUnset,
  timestamp,
}: {
  action: WorkerAvailabilityAuditAction;
  actor: AuditActor;
  workerId: string;
  monthKey?: string;
  blockCount?: number;
  weekdayCount?: number;
  weeklyUnset?: true;
  timestamp: string;
}): WorkerAvailabilityAuditLog {
  return {
    ...auditEnvelope(action, actor, monthKey ?? "weekly", timestamp),
    resource: "workerAvailability",
    summary: {
      workerId,
      ...(monthKey !== undefined && { monthKey }),
      ...(blockCount !== undefined && { blockCount }),
      ...(weekdayCount !== undefined && { weekdayCount }),
      ...(weeklyUnset && { weeklyUnset }),
    },
  };
}

/**
 * 자연어 해석 호출 로그.
 * ⚠️ 붙여넣은 본문·인력 이름·사유는 담지 않는다. 남기면 감사 로그가 민감정보 저장소가 된다.
 */
export function buildAiParseAuditLog({
  actor,
  inputLength,
  entryCount,
  timestamp,
}: {
  actor: AuditActor;
  inputLength: number;
  entryCount: number;
  timestamp: string;
}): AiParseAuditLog {
  return {
    ...auditEnvelope("ai.parseAvailability", actor, "parse-availability", timestamp),
    resource: "ai",
    summary: { inputLength, entryCount },
  };
}

/**
 * 근무표 조정 요청 해석 호출 로그(`/api/ai/parse-roster`).
 * ⚠️ 요청 문장·대상자·인력 이름은 담지 않는다 — 규모(글자 수·지시 수)만.
 */
export function buildAiRosterParseAuditLog({
  actor,
  inputLength,
  instructionCount,
  timestamp,
}: {
  actor: AuditActor;
  inputLength: number;
  instructionCount: number;
  timestamp: string;
}): AiRosterParseAuditLog {
  return {
    ...auditEnvelope("ai.parseRoster", actor, "parse-roster", timestamp),
    resource: "ai",
    summary: { inputLength, instructionCount },
  };
}

export function buildStaffLeaveEntitlementAuditLog({
  actor,
  staffId,
  days,
  timestamp,
}: {
  actor: AuditActor;
  staffId: string;
  /** null = 비우기(키 삭제 — 설계 D4-02 ③). */
  days: number | null;
  timestamp: string;
}): SettingsAuditLog {
  return {
    ...auditEnvelope("settings.staffLeaveEntitlement.update", actor, "staffLeaveEntitlements", timestamp),
    resource: "settings",
    summary: { key: "staffLeaveEntitlement", staffId, ...(days === null ? { cleared: true as const } : { days }) },
  };
}

export function buildUserAdminAuditLog({
  action,
  actor,
  target,
  timestamp,
  roles,
}: {
  action: UserAdminAuditAction;
  actor: AuditActor;
  target: {
    uid: string;
    loginId?: unknown;
    name?: unknown;
    role?: unknown;
    email?: unknown;
    isActive?: unknown;
  };
  timestamp: string;
  /** 역할을 고친 요청의 전·후 역할 목록 — 집합이 달라졌을 때만 싣는다(설계 D4-04 — 대표 역할 하나로는 겸직을 더하고 뺀 것이 안 보였다). */
  roles?: { before: readonly string[]; after: readonly string[] };
}): UserAdminAuditLog {
  return {
    ...auditEnvelope(action, actor, target.uid, timestamp),
    resource: "users",
    summary: {
      ...(typeof target.loginId === "string" && { loginId: target.loginId }),
      ...(typeof target.name === "string" && { name: target.name }),
      ...(typeof target.role === "string" && { role: target.role }),
      ...(typeof target.email === "string" && { email: target.email }),
      ...(typeof target.isActive === "boolean" && { isActive: target.isActive }),
      ...(roles && (roles.before.length !== roles.after.length || roles.before.some((role) => !roles.after.includes(role))) && {
        rolesBefore: [...roles.before],
        rolesAfter: [...roles.after],
      }),
    },
  };
}

export function buildScenarioAuditLog({
  action,
  actor,
  scenario,
  timestamp,
}: {
  action: ScenarioAuditAction;
  actor: AuditActor;
  scenario: { id: string; name: string; year: number; month: number; scheduleCount: number };
  timestamp: string;
}): ScenarioAuditLog {
  return {
    ...auditEnvelope(action, actor, scenario.id, timestamp),
    resource: "scheduleScenarios",
    summary: {
      name: scenario.name,
      year: scenario.year,
      month: scenario.month,
      scheduleCount: scenario.scheduleCount,
    },
  };
}

export function buildDataResetAuditLog({
  actor,
  deletedCounts,
  timestamp,
}: {
  actor: AuditActor;
  deletedCounts: Record<string, number>;
  timestamp: string;
}): DataResetAuditLog {
  return {
    ...auditEnvelope("admin.data.reset", actor, "data-reset", timestamp),
    resource: "system",
    summary: {
      deletedCounts,
      totalDeleted: Object.values(deletedCounts).reduce((sum, count) => sum + count, 0),
    },
  };
}

export function buildDataResetFailureAuditLog({
  actor,
  operationId,
  currentCollection,
  error,
  timestamp,
}: {
  actor: AuditActor;
  operationId: string;
  currentCollection?: string;
  error: string;
  timestamp: string;
}): DataResetFailureAuditLog {
  return {
    ...auditEnvelope("admin.data.reset.failed", actor, "data-reset", timestamp),
    resource: "system",
    summary: {
      operationId,
      ...(currentCollection && { currentCollection }),
      error,
    },
  };
}

/** '근무 다시 계산' 실행 요약 — 커밋한 근무가 있을 때만 남긴다(`src/server/routes/admin/schedule-recalc.ts`). */
export function buildScheduleRecalcAuditLog(
  actor: AuditActor,
  { incomplete, ...summary }: Omit<ScheduleRecalcAuditLog["summary"], "incomplete"> & { incomplete: boolean },
  timestamp: string,
): ScheduleRecalcAuditLog {
  return {
    ...auditEnvelope("admin.schedule.recalc", actor, "schedule-recalc", timestamp),
    resource: "system",
    summary: {
      ...summary,
      services: [...summary.services],
      ...(summary.dates && { dates: [...summary.dates] }),
      ...(incomplete && { incomplete: true as const }),
    },
  };
}

/** '오래된 기록 정리' 실행 요약 — 바꾼 문서가 있을 때만 남긴다(`src/server/routes/admin/retention.ts`). */
export function buildRetentionCleanupAuditLog(
  actor: AuditActor,
  { incomplete, ...counts }: Omit<RetentionCleanupAuditLog["summary"], "incomplete"> & { incomplete: boolean },
  timestamp: string,
): RetentionCleanupAuditLog {
  return {
    ...auditEnvelope("admin.retention.cleanup", actor, "retention-cleanup", timestamp),
    resource: "system",
    summary: { ...counts, ...(incomplete && { incomplete: true as const }) },
  };
}

/** 운영 스크립트 실행 요약 — 바뀐 문서가 있을 때만 남긴다(scripts/lib/migrationRunner.ts). */
export function buildMigrationAuditLog({
  migration,
  changedCount,
  fields,
  changeLogFile,
  timestamp,
}: {
  migration: string;
  changedCount: number;
  fields: string[];
  changeLogFile: string | null;
  timestamp: string;
}): MigrationAuditLog {
  return {
    ...auditEnvelope("system.migration.run", { uid: "system:migration", name: "운영 스크립트", role: "system" }, migration, timestamp),
    resource: "system",
    summary: { changedCount, fields: [...fields].sort(), changeLogFile },
  };
}
