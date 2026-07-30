import type { Announcement, Client, Holiday, HouseCoachShift, MonthlyRateSheet, Pattern, Schedule, StaffAttendance, Todo, UnitPrice } from "@/types";

export type ScheduleAuditAction = "schedule.create" | "schedule.update" | "schedule.delete";
export type ClientAuditAction = "client.create" | "client.update" | "client.delete";
export type TodoAuditAction = "todo.create" | "todo.update" | "todo.delete";
export type HouseCoachShiftAuditAction =
  | "houseCoachShift.create"
  | "houseCoachShift.update"
  | "houseCoachShift.delete";
export type PatternAuditAction = "pattern.create" | "pattern.update" | "pattern.delete";
export type UnitPriceAuditAction = "unitPrice.create" | "unitPrice.update" | "unitPrice.delete";
export type MonthlyRateAuditAction = "monthlyRate.update";
export type StaffAttendanceAuditAction =
  | "staffAttendance.create"
  | "staffAttendance.update"
  | "staffAttendance.delete";
export type HolidayAuditAction = "holiday.upsert" | "holiday.delete";
export type SettingsAuditAction =
  | "settings.holidayApiKey.update"
  | "settings.houseCoachConfig.update"
  | "settings.teamConfig.update"
  | "settings.staffLeaveEntitlement.update";
export type UserAdminAuditAction =
  | "admin.account.create"
  | "admin.account.update"
  | "admin.user.active.update"
  | "admin.password.reset"
  | "account.password.change"
  | "user.signup.request"
  | "admin.signup.approve"
  | "admin.signup.reject";
export type SystemAdminAuditAction = "admin.data.reset" | "admin.data.reset.failed";
export type AnnouncementAuditAction = "announcement.send";
export type AuditAction =
  | ScheduleAuditAction
  | ClientAuditAction
  | TodoAuditAction
  | HouseCoachShiftAuditAction
  | PatternAuditAction
  | UnitPriceAuditAction
  | MonthlyRateAuditAction
  | StaffAttendanceAuditAction
  | HolidayAuditAction
  | SettingsAuditAction
  | UserAdminAuditAction
  | SystemAdminAuditAction
  | AnnouncementAuditAction;

export interface AuditActor {
  uid: string;
  name: string;
  role: string;
}

/** 감사 로그 보존 기간(일). Firestore TTL 정책의 `expireAt` 필드 계산에 사용. */
export const AUDIT_LOG_RETENTION_DAYS = 730;

/**
 * 감사 로그 만료 시각(timestamp + 보존기간). Admin SDK가 Firestore Timestamp로 저장하며,
 * `expireAt`에 TTL 정책을 걸면 보존기간 경과 로그가 자동 삭제된다(저장 1 GiB 한도 대비).
 * 보존 기간/정책 적용 여부는 운영(법적 보존요건)에 맞춰 결정한다.
 */
export function auditLogExpireAt(timestamp: string): Date {
  return new Date(new Date(timestamp).getTime() + AUDIT_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

interface AuditLogBase {
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  resource: string;
  resourceId: string;
  timestamp: string;
  expireAt?: Date;
}

export interface ScheduleAuditLog extends AuditLogBase {
  action: ScheduleAuditAction;
  resource: "schedules";
  summary: {
    date: string;
    clientId: string;
    clientName: string;
    service: string;
    workerId: string;
    workerName: string;
    startTime: string;
    endTime: string;
    hours: number;
  };
}

export interface ClientAuditLog extends AuditLogBase {
  action: ClientAuditAction;
  resource: "clients";
  summary: {
    name: string;
    assignedStaffCount: number;
    isActive: boolean;
    serviceLimitKeys: string[];
  };
}

export interface TodoAuditLog extends AuditLogBase {
  action: TodoAuditAction;
  resource: "todos";
  summary: {
    date: string;
    clientId: string | null;
    clientName: string;
    content: string;
    isDone: boolean;
  };
}

export interface HouseCoachShiftAuditLog extends AuditLogBase {
  action: HouseCoachShiftAuditAction;
  resource: "houseCoachShifts";
  summary: {
    coachId: string;
    coachName: string;
    date: string;
    dayType?: string;    // work 외 마커(주휴/연차/교육·회의)만 기록
    shiftCode?: string;
    startTime: string;
    endTime: string;
    isOvernightEnd: boolean;
    breakMinutes?: number;
    nightBreakMinutes?: number;
    educationMinutes?: number;
  };
}

export interface PatternAuditLog extends AuditLogBase {
  action: PatternAuditAction;
  resource: "patterns";
  summary: {
    clientId: string;
    clientName: string;
    dayOfWeek: number[];
    service: string;
    workerId: string;
    workerName: string;
    startTime: string;
    endTime: string;
    skipHolidays: boolean;
    holidayPolicy?: Pattern["holidayPolicy"];
    isActive: boolean;
  };
}

export interface UnitPriceAuditLog extends AuditLogBase {
  action: UnitPriceAuditAction;
  resource: "unitPrices";
  summary: {
    year: number;
    service: string;
    grade: string;
    minMinutes: number;
    maxMinutes: number;
    basePrice: number;
  };
}

export interface MonthlyRateAuditLog extends AuditLogBase {
  action: MonthlyRateAuditAction;
  resource: "monthlyRates";
  summary: {
    scope: string;
    year: number;
    month: number;
    defaultRate: number;
    entryCount: number;
  };
}

export interface StaffAttendanceAuditLog extends AuditLogBase {
  action: StaffAttendanceAuditAction;
  resource: "staffAttendance";
  summary: {
    staffId: string;
    staffName: string;
    date: string;
    type: string;
  };
}

export interface HolidayAuditLog extends AuditLogBase {
  action: HolidayAuditAction;
  resource: "holidays";
  summary: {
    date: string;
    name: string;
    isManual?: boolean;
  };
}

export interface SettingsAuditLog extends AuditLogBase {
  action: SettingsAuditAction;
  resource: "settings";
  summary: {
    key: "holidayApiKey" | "houseCoachConfig" | "teamConfig" | "staffLeaveEntitlement";
    presetCount?: number;
    coachParamCount?: number;
    teamCount?: number;
    staffId?: string;
    days?: number;
  };
}

export interface UserAdminAuditLog extends AuditLogBase {
  action: UserAdminAuditAction;
  resource: "users";
  summary: {
    loginId?: string;
    name?: string;
    role?: string;
    email?: string;
    isActive?: boolean;
  };
}

export interface DataResetAuditLog extends AuditLogBase {
  action: "admin.data.reset";
  resource: "system";
  resourceId: "data-reset";
  summary: {
    deletedCounts: Record<string, number>;
    totalDeleted: number;
  };
}

export interface DataResetFailureAuditLog extends AuditLogBase {
  action: "admin.data.reset.failed";
  resource: "system";
  resourceId: "data-reset";
  summary: {
    operationId: string;
    currentCollection?: string;
    error: string;
  };
}

export interface AnnouncementAuditLog extends AuditLogBase {
  action: AnnouncementAuditAction;
  resource: "announcements";
  summary: {
    title: string;
    targetType: "client" | "center";
    clientId?: string;
    clientName?: string;
    recipientCount: number;
  };
}

export type AuditLog =
  | ScheduleAuditLog
  | ClientAuditLog
  | TodoAuditLog
  | HouseCoachShiftAuditLog
  | PatternAuditLog
  | UnitPriceAuditLog
  | MonthlyRateAuditLog
  | StaffAttendanceAuditLog
  | HolidayAuditLog
  | SettingsAuditLog
  | UserAdminAuditLog
  | DataResetAuditLog
  | DataResetFailureAuditLog
  | AnnouncementAuditLog;

export function buildScheduleAuditLog({
  action,
  actor,
  schedule,
  timestamp,
}: {
  action: ScheduleAuditAction;
  actor: AuditActor;
  schedule: Schedule;
  timestamp: string;
}): AuditLog {
  return {
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "schedules",
    resourceId: schedule.id,
    timestamp,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "clients",
    resourceId: client.id,
    timestamp,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "todos",
    resourceId: todo.id,
    timestamp,
    summary: {
      date: todo.date,
      clientId: todo.clientId,
      clientName: todo.clientName,
      content: todo.content,
      isDone: todo.isDone,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "houseCoachShifts",
    resourceId: shift.id,
    timestamp,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "patterns",
    resourceId: pattern.id,
    timestamp,
    summary: {
      clientId: pattern.clientId,
      clientName: pattern.clientName,
      dayOfWeek: pattern.dayOfWeek,
      service: pattern.service,
      workerId: pattern.workerId,
      workerName: pattern.workerName,
      startTime: pattern.startTime,
      endTime: pattern.endTime,
      skipHolidays: pattern.skipHolidays,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "unitPrices",
    resourceId: unitPrice.id,
    timestamp,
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
    action: "monthlyRate.update",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "monthlyRates",
    resourceId: sheet.id,
    timestamp,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "staffAttendance",
    resourceId: attendance.id,
    timestamp,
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
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "holidays",
    resourceId: holiday.date,
    timestamp,
    summary: {
      date: holiday.date,
      name: holiday.name,
      ...(holiday.isManual && { isManual: true }),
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
    action: "settings.holidayApiKey.update",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "settings",
    resourceId: "apiConfig",
    timestamp,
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
    action: "settings.teamConfig.update",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "settings",
    resourceId: "teamConfig",
    timestamp,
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
    action: "settings.houseCoachConfig.update",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "settings",
    resourceId: "houseCoachConfig",
    timestamp,
    summary: {
      key: "houseCoachConfig",
      presetCount,
      coachParamCount,
    },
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
  days: number;
  timestamp: string;
}): SettingsAuditLog {
  return {
    action: "settings.staffLeaveEntitlement.update",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "settings",
    resourceId: "staffLeaveEntitlements",
    timestamp,
    summary: {
      key: "staffLeaveEntitlement",
      staffId,
      days,
    },
  };
}

export function buildUserAdminAuditLog({
  action,
  actor,
  target,
  timestamp,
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
}): UserAdminAuditLog {
  return {
    action,
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "users",
    resourceId: target.uid,
    timestamp,
    summary: {
      ...(typeof target.loginId === "string" && { loginId: target.loginId }),
      ...(typeof target.name === "string" && { name: target.name }),
      ...(typeof target.role === "string" && { role: target.role }),
      ...(typeof target.email === "string" && { email: target.email }),
      ...(typeof target.isActive === "boolean" && { isActive: target.isActive }),
    },
  };
}

export function buildAnnouncementAuditLog({
  actor,
  announcement,
  timestamp,
}: {
  actor: AuditActor;
  announcement: Announcement;
  timestamp: string;
}): AnnouncementAuditLog {
  return {
    action: "announcement.send",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "announcements",
    resourceId: announcement.id,
    timestamp,
    summary: {
      title: announcement.title,
      targetType: announcement.targetType,
      ...(announcement.clientId && { clientId: announcement.clientId }),
      ...(announcement.clientName && { clientName: announcement.clientName }),
      recipientCount: announcement.recipientUids.length,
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
    action: "admin.data.reset",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "system",
    resourceId: "data-reset",
    timestamp,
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
    action: "admin.data.reset.failed",
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    expireAt: auditLogExpireAt(timestamp),
    resource: "system",
    resourceId: "data-reset",
    timestamp,
    summary: {
      operationId,
      ...(currentCollection && { currentCollection }),
      error,
    },
  };
}
