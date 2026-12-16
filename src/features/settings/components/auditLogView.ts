// src/features/settings/components/auditLogView.ts
import type { AuditAction, AuditLog } from "@/domain/audit/auditLog";
import { houseCoachDayTypeLabel } from "@/constants";
import { round2 } from "@/domain/shared/rounding";
import { formatRoleLabels } from "@/domain/access/roles";
import { isLtcMonthlyLimitRow } from "@/domain/service/ltcMonthlyLimit";

const ACTION_LABELS: Record<AuditAction, string> = {
  "schedule.create": "근무 생성",
  "schedule.update": "근무 수정",
  "schedule.delete": "근무 삭제",
  "client.create": "대상자 생성",
  "client.update": "대상자 수정",
  "client.delete": "대상자 비활성화",
  "client.restore": "대상자 복구",
  "client.hardDelete": "대상자 완전 삭제",
  "todo.create": "할일 생성",
  "todo.update": "할일 수정",
  "todo.delete": "할일 삭제",
  "houseCoachShift.create": "주거코치 근무 생성",
  "houseCoachShift.update": "주거코치 근무 수정",
  "houseCoachShift.delete": "주거코치 근무 삭제",
  "pattern.create": "패턴 생성",
  "pattern.update": "패턴 수정",
  "pattern.delete": "패턴 삭제",
  "unitPrice.create": "단가 생성",
  "unitPrice.update": "단가 수정",
  "unitPrice.delete": "단가 삭제",
  "monthlyRate.update": "월별 시급 변경",
  "staffAttendance.create": "직원 근태 생성",
  "staffAttendance.update": "직원 근태 수정",
  "staffAttendance.delete": "직원 근태 삭제",
  "holiday.upsert": "공휴일 저장",
  "holiday.delete": "공휴일 삭제",
  "workerAvailability.month.update": "지원인력 근무 불가 일정 저장",
  "workerAvailability.weekly.update": "지원인력 상시 가용성 저장",
  "ai.parseAvailability": "근무 불가 자연어 해석",
  "ai.parseRoster": "근무표 조정 자연어 해석",
  "settings.holidayApiKey.update": "공휴일 API 키 변경",
  "settings.houseCoachConfig.update": "주거코치 근무 코드·급여 설정 변경",
  "settings.teamConfig.update": "팀 목록 변경",
  "settings.staffLeaveEntitlement.update": "연차 부여일수 변경",
  "admin.account.create": "계정 생성",
  "admin.account.update": "계정 수정",
  "admin.user.active.update": "계정 활성 상태 변경",
  "admin.password.reset": "비밀번호 초기화",
  "account.password.change": "비밀번호 변경",
  "user.signup.request": "회원가입 신청",
  "admin.signup.approve": "가입 승인",
  "admin.signup.reject": "가입 거절",
  "admin.data.reset": "데이터 초기화",
  "admin.data.reset.failed": "데이터 초기화 실패",
  "admin.schedule.recalc": "근무 다시 계산",
  "admin.retention.cleanup": "오래된 기록 정리",
  "system.migration.run": "운영 스크립트 일괄 수정",
  "scenario.create": "시나리오 생성",
  "scenario.update": "시나리오 수정",
  "scenario.delete": "시나리오 삭제",
};

/**
 * 빌더를 쓰기 전에 라우트가 직접 쓴 액션 이름 — 감사 로그는 2년 남으므로 옛 기록도 같은 라벨로 보인다.
 * `ai-roster-parse`(→ `ai.parseRoster`, A3-020).
 */
const LEGACY_ACTION_ALIASES: Record<string, AuditAction> = {
  "ai-roster-parse": "ai.parseRoster",
};

type PrefixOf<Action> = Action extends `${infer Resource}.${string}` ? Resource : never;
/** 기록 종류 — action의 첫 마디(`schedule.create` → `schedule`). */
type AuditResource = PrefixOf<AuditAction>;

/**
 * 변경 이력 거르기 — 기록 종류 전부(`Record<AuditResource, …>`라 action을 더하면 여기도 채워야 tsc가 통과한다, 설계 D5-06).
 * 표 선언 순서 = 선택지 순서.
 */
const AUDIT_RESOURCE_LABELS: Record<AuditResource, string> = {
  schedule: "근무",
  client: "대상자",
  todo: "할일",
  pattern: "패턴",
  scenario: "시나리오",
  houseCoachShift: "주거코치 근무",
  workerAvailability: "근무 불가",
  staffAttendance: "근태",
  holiday: "공휴일",
  unitPrice: "단가",
  monthlyRate: "월 시급",
  settings: "설정",
  ai: "AI 해석",
  admin: "계정/관리",
  account: "비밀번호 변경",
  user: "가입",
  system: "운영 스크립트",
};

export const AUDIT_RESOURCE_FILTERS: ReadonlyArray<{ value: AuditResource; label: string }> = (
  Object.entries(AUDIT_RESOURCE_LABELS) as Array<[AuditResource, string]>
).map(([value, label]) => ({ value, label }));

/** 기록이 고른 종류인가 — 빈 값은 전체. 첫 마디가 같아야 한다(`houseCoach`가 `houseCoachShift`를 잡지 않게). */
export function matchesAuditResource(action: string, resource: string): boolean {
  return resource === "" || action.startsWith(`${resource}.`);
}

export function formatAuditAction(action: string): string {
  return ACTION_LABELS[(LEGACY_ACTION_ALIASES[action] ?? action) as AuditAction] ?? action;
}

/** 계정 기록 — 역할을 바꾼 수정은 전·후 역할(설계 D4-04, 그 전 기록은 대표 역할만). */
function formatUserAdminSummary(s: Extract<AuditLog, { resource: "users" }>["summary"]): string {
  const roleChange = s.rolesBefore && s.rolesAfter
    ? `역할 ${formatRoleLabels(s.rolesBefore) || "없음"} → ${formatRoleLabels(s.rolesAfter) || "없음"}`
    : "";
  return [s.name, s.loginId, s.role, roleChange].filter(Boolean).join(" / ");
}

function formatSystemSummary(log: Extract<AuditLog, { resource: "system" }>): string {
  if (log.action === "system.migration.run") {
    const s = log.summary;
    return `문서 ${s.changedCount}건 (${s.fields.join("·")})${s.changeLogFile ? ` / 변경 전 값: ${s.changeLogFile}` : ""}`;
  }
  if (log.action === "admin.schedule.recalc") {
    const s = log.summary;
    const skipped = s.skippedCount > 0 ? ` · 그 사이 바뀌어 건너뜀 ${s.skippedCount}건` : "";
    const dates = s.dates ? `공휴일이 바뀐 ${s.dates.length}일(${s.from} ~ ${s.to})` : `${s.from} ~ ${s.to}`;
    const client = s.clientId ? ` ${s.clientName || "대상자"} 님만` : "";
    return `${dates}${client} ${s.services.join("·")} / 근무 ${s.changedCount}건${skipped}${s.incomplete ? " · 도중에 멈춤" : ""}`;
  }
  if (log.action === "admin.retention.cleanup") {
    const s = log.summary;
    return [
      `근무 불가 만료일 붙임 ${s.availabilityMonthsTagged}건`,
      `보존 기간 지난 달 지움 ${s.availabilityMonthsExpired}건`,
      `호출 제한 기록 ${s.staleRateLimitBuckets}건`,
      `옛 이월 캐시 ${s.legacyMonthlyUsageCaches}건`,
    ].join(" · ") + (s.incomplete ? " · 도중에 멈춤" : "");
  }
  if (log.action === "admin.data.reset.failed") {
    return `${log.summary.currentCollection ?? "시작 단계"} / 재개 필요 (${log.summary.operationId})`;
  }
  return `총 ${log.summary.totalDeleted}건 삭제`;
}

export function formatAuditSummary(log: AuditLog): string {
  if (log.resource === "schedules") {
    const s = log.summary;
    return `${s.date} ${s.clientName} ${s.service} ${s.workerName} ${s.startTime}-${s.endTime} ${s.hours}h${s.pairSupport ? " (2인 동시 지원)" : ""}${s.undo ? " (되돌림)" : ""}`;
  }
  if (log.resource === "clients") {
    const s = log.summary;
    return `${s.name} / 담당 ${s.assigneeCount ?? s.assignedStaffCount ?? 0}명 / 한도 ${s.serviceLimitKeys.length}개${s.isActive ? "" : " / 비활성"}`;
  }
  if (log.resource === "todos") {
    const s = log.summary;
    const scope = s.clientName || "센터 공통";
    return `${s.date} ${scope} ${s.content}${s.isDone ? " (완료)" : ""}`;
  }
  if (log.resource === "houseCoachShifts") {
    const s = log.summary;
    if (s.dayType && s.dayType !== "work") {
      const label = houseCoachDayTypeLabel(s.dayType);
      const education = typeof s.educationMinutes === "number" ? ` ${round2(s.educationMinutes / 60)}h` : "";
      return `${s.date} ${s.coachName} ${label}${education}`;
    }
    const code = s.shiftCode ? ` ${s.shiftCode}` : "";
    return `${s.date} ${s.coachName}${code} ${s.startTime}-${s.endTime}${s.isOvernightEnd ? " 익일" : ""}`;
  }
  if (log.resource === "patterns") {
    const s = log.summary;
    return `${s.clientName} ${s.service} ${s.workerName} ${s.startTime}-${s.endTime}`;
  }
  if (log.resource === "unitPrices") {
    const s = log.summary;
    if (isLtcMonthlyLimitRow(s)) return `${s.year} ${s.service} ${s.grade} ${s.basePrice.toLocaleString()}원`;
    return `${s.year} ${s.service} ${s.grade} ${s.minMinutes}-${s.maxMinutes}분 ${s.basePrice.toLocaleString()}원`;
  }
  if (log.resource === "monthlyRates") {
    const s = log.summary;
    const scopeLabel = s.scope === "payroll" ? "급여" : "자부담";
    return `${s.year}.${String(s.month).padStart(2, "0")} ${scopeLabel} 기본 ${s.defaultRate.toLocaleString()}원 / 개별 ${s.entryCount}건`;
  }
  if (log.resource === "staffAttendance") {
    const s = log.summary;
    return `${s.date} ${s.staffName} ${s.type}`;
  }
  if (log.resource === "holidays") {
    const s = log.summary;
    return `${s.date} ${s.name}${s.isManual ? " (수동)" : ""}${s.isAutoAdded ? " (자동 추가)" : ""}`;
  }
  if (log.resource === "workerAvailability") {
    const s = log.summary;
    if (s.monthKey !== undefined) return `${s.monthKey} ${s.workerId} 근무 불가 ${s.blockCount ?? 0}건`;
    if (s.weeklyUnset) return `${s.workerId} 상시 가용성 미설정(언제든 근무 가능)`;
    return `${s.workerId} 상시 가용성 ${s.weekdayCount ?? 0}개 요일`;
  }
  // ⚠️ 본문·이름·사유는 로그에 없다(의도). 규모만 보여준다.
  if (log.resource === "ai") {
    // 근무표 조정은 지시 수를 싣는다 — 옛 기록(`ai-roster-parse`)도 요약 모양이 같다.
    if (log.action === "ai.parseRoster" || LEGACY_ACTION_ALIASES[log.action] === "ai.parseRoster") {
      const s = log.summary as { inputLength: number; instructionCount: number };
      return `입력 ${s.inputLength}자 → 조정 지시 ${s.instructionCount}건`;
    }
    const s = log.summary as { inputLength: number; entryCount: number };
    return `입력 ${s.inputLength}자 → 해석 ${s.entryCount}건`;
  }
  if (log.resource === "settings") {
    const s = log.summary;
    if (s.key === "houseCoachConfig") {
      return `근무 코드 ${s.presetCount ?? 0}개 / 코치 파라미터 ${s.coachParamCount ?? 0}명`;
    }
    if (s.key === "teamConfig") {
      return `팀 ${s.teamCount ?? 0}개`;
    }
    if (s.key === "staffLeaveEntitlement") {
      return s.cleared ? `연차 부여 비움 (${s.staffId ?? ""})` : `연차 부여 ${s.days ?? "?"}일 (${s.staffId ?? ""})`;
    }
    return "holidayApiKey";
  }
  if (log.resource === "users") return formatUserAdminSummary(log.summary);
  if (log.resource === "system") return formatSystemSummary(log);
  if (log.resource === "scheduleScenarios") {
    const s = log.summary;
    return `${s.year}.${String(s.month).padStart(2, "0")} ${s.name} (근무 ${s.scheduleCount}건)`;
  }
  return "";
}

export function formatAuditTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}
