// src/domain/client/clientMutation.ts
import type { Client, UserRole } from "@/types";
import { isValidPeriodYear, MAX_NAME_LENGTH } from "@/domain/shared/inputLimits";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { normalizeWeeklyWindows } from "@/domain/availability/availability";
import { sanitizeTeamName } from "@/domain/team/teamConfig";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { staffClientMutationError } from "@/domain/access/permissions";
import { hasAnyRole } from "@/domain/access/roles";
import { countsSessions, isServiceName } from "@/domain/service/serviceRegistry";
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";
import { activitySupportVoucherTotal, isActivitySupportFund } from "@/domain/client/activitySupportFunds";

const CLIENT_SERVICE_SETTING_FIELDS = [
  "serviceLimits",
  "activitySupportVoucher",
  "activitySupportCarryoverStartMonth",
  "activitySupportCarryoverStartYear",
  "activitySupportInitialCarryover",
  "activitySupportLunarHolidayExtraHours",
  "dayActivityExtendedHours",
  "longTermCareGrade",
  "longTermCareDaycareBonus",
  "careCoachAnnualLimit",
  "splitBonusAtMidnight",
  // 이용 가능 시간대는 담당 사회복지사가 대상자를 만나며 파악하는 값이라 서비스 설정으로 둔다.
  "availableWindows",
  "defaultSessionHours",
] as const;

const CLIENT_DELETE_FIELDS = [
  "activitySupportVoucher",
  // 이월 시작월·시작연도는 예전에 이 목록에 없어 **한 번 설정하면 영원히 지울 수 없었다.**
  "activitySupportCarryoverStartMonth",
  "activitySupportCarryoverStartYear",
  "activitySupportInitialCarryover",
  "activitySupportLunarHolidayExtraHours",
  "dayActivityExtendedHours",
  "longTermCareGrade",
  "longTermCareDaycareBonus",
  "careCoachAnnualLimit",
  "splitBonusAtMidnight",
  "team",
  // ⚠️ 빈 값은 키를 지워야 한다. 남겨두면 "제약 없음"이 아니라 "빈 제약"이 돼
  //    그 대상자가 어느 요일에도 배정 불가가 된다(availability.ts의 판정 규칙).
  "availableWindows",
  "defaultSessionHours",
] as const;

// 옛 `시니어SessionLimit`은 받지 않는다(400 `invalid-client-field`) — 시니어 회차 한도의 정본은 `serviceLimits.시니어` 하나다(설계 D1-03).
// 옛 `longTermCareMonthlyAmount`(대상자별 요양급여 월 한도)도 받지 않는다 — 한도는 단가표의 등급별 월 한도액이다(사용자 결정 2026-12-16).
const CLIENT_ADMIN_MUTATION_FIELDS = [
  "name",
  "assigneeIds",
  "isActive",
  "team",
  ...CLIENT_SERVICE_SETTING_FIELDS,
] as const;

const STAFF_FIELD_SET = new Set<string>(CLIENT_SERVICE_SETTING_FIELDS);
const DELETE_FIELD_SET = new Set<string>(CLIENT_DELETE_FIELDS);
const ADMIN_FIELD_SET = new Set<string>(CLIENT_ADMIN_MUTATION_FIELDS);

export interface ClientMutationInput {
  id?: string;
  data: Partial<Client>;
  deleteFields: string[];
}

export function assertClientBatchSize(size: number): void {
  if (size < 1 || size > MAX_WRITE_BATCH_ITEMS) {
    throw new Error("invalid-client-batch");
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertFiniteNonNegative(value: unknown): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("invalid-client-input");
  }
}

function sanitizeServiceLimits(value: unknown): Record<string, number> {
  if (!isPlainObject(value)) throw new Error("invalid-client-input");
  const result: Record<string, number> = {};
  Object.entries(value).forEach(([service, limit]) => {
    if (!isServiceName(service)) throw new Error("invalid-client-input");
    assertFiniteNonNegative(limit);
    if (countsSessions(service) && !Number.isInteger(limit)) throw new Error("invalid-client-input");
    result[service] = limit;
  });
  return result;
}

function sanitizeVoucher(value: unknown): Client["activitySupportVoucher"] {
  if (!isPlainObject(value)) throw new Error("invalid-client-input");
  const result: NonNullable<Client["activitySupportVoucher"]> = {};
  Object.entries(value).forEach(([key, hours]) => {
    if (!isActivitySupportFund(key)) throw new Error("invalid-client-input");
    assertFiniteNonNegative(hours);
    result[key] = hours;
  });
  return result;
}

function sanitizeString(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > MAX_NAME_LENGTH) {
    throw new Error("invalid-client-input");
  }
  return value.trim();
}

function sanitizeAssigneeIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.some((uid) => typeof uid !== "string" || !isValidFirestoreDocumentId(uid))
  ) {
    throw new Error("invalid-client-input");
  }
  return [...new Set(value)];
}

function sanitizeClientData(value: unknown): Partial<Client> {
  if (!isPlainObject(value)) throw new Error("invalid-client-input");
  const result: Partial<Client> = {};

  Object.entries(value).forEach(([field, fieldValue]) => {
    if (!ADMIN_FIELD_SET.has(field)) throw new Error("invalid-client-field");

    switch (field) {
      case "name":
        result.name = sanitizeString(fieldValue);
        break;
      case "assigneeIds":
        result.assigneeIds = sanitizeAssigneeIds(fieldValue);
        break;
      case "isActive":
        if (typeof fieldValue !== "boolean") throw new Error("invalid-client-input");
        result.isActive = fieldValue;
        break;
      case "serviceLimits":
        result.serviceLimits = sanitizeServiceLimits(fieldValue);
        break;
      case "activitySupportVoucher":
        result.activitySupportVoucher = sanitizeVoucher(fieldValue);
        break;
      case "availableWindows":
        // 검증은 인력 가용성 라우트와 같은 함수를 쓴다 — 두 벌로 두면 한쪽만 느슨해진다.
        result.availableWindows = normalizeWeeklyWindows(fieldValue, "invalid-client-input");
        break;
      case "defaultSessionHours":
        assertFiniteNonNegative(fieldValue);
        if (fieldValue <= 0 || fieldValue > 24) throw new Error("invalid-client-input");
        result.defaultSessionHours = fieldValue;
        break;
      case "activitySupportCarryoverStartMonth":
        if (typeof fieldValue !== "number" || !Number.isInteger(fieldValue) || fieldValue < 1 || fieldValue > 12) {
          throw new Error("invalid-client-input");
        }
        result.activitySupportCarryoverStartMonth = fieldValue;
        break;
      case "activitySupportCarryoverStartYear":
        if (!isValidPeriodYear(fieldValue)) {
          throw new Error("invalid-client-input");
        }
        result.activitySupportCarryoverStartYear = fieldValue;
        break;
      case "activitySupportInitialCarryover":
        assertFiniteNonNegative(fieldValue);
        result.activitySupportInitialCarryover = fieldValue;
        break;
      case "activitySupportLunarHolidayExtraHours":
        assertFiniteNonNegative(fieldValue);
        result.activitySupportLunarHolidayExtraHours = fieldValue;
        break;
      case "dayActivityExtendedHours":
        assertFiniteNonNegative(fieldValue);
        result.dayActivityExtendedHours = fieldValue;
        break;
      case "longTermCareGrade":
        result.longTermCareGrade = sanitizeString(fieldValue);
        break;
      case "longTermCareDaycareBonus":
        // `true`만 저장한다 — 해제는 키 삭제(설계 D1-01). 월 한도액은 대상자가 아니라 단가표의 등급별 한도액이다(ltcMonthlyLimit).
        if (fieldValue !== true) throw new Error("invalid-client-input");
        result.longTermCareDaycareBonus = true;
        break;
      case "careCoachAnnualLimit":
        assertFiniteNonNegative(fieldValue);
        result.careCoachAnnualLimit = fieldValue;
        break;
      case "splitBonusAtMidnight":
        if (typeof fieldValue !== "boolean") throw new Error("invalid-client-input");
        result.splitBonusAtMidnight = fieldValue;
        break;
      case "team": {
        const team = sanitizeTeamName(fieldValue);
        if (team === undefined) throw new Error("invalid-client-input");
        result.team = team;
        break;
      }
    }
  });

  return result;
}

function normalizeDeleteFields(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((field) => typeof field !== "string")) {
    throw new Error("invalid-client-input");
  }
  return [...new Set(value)];
}

export function normalizeClientMutationInput(value: unknown): ClientMutationInput {
  if (!isPlainObject(value)) throw new Error("invalid-client-input");
  const id = value.id;
  if (id !== undefined && (typeof id !== "string" || !isValidFirestoreDocumentId(id))) {
    throw new Error("invalid-client-input");
  }

  const data = sanitizeClientData(value.data);
  const deleteFields = normalizeDeleteFields(value.deleteFields);
  deleteFields.forEach((field) => {
    if (!DELETE_FIELD_SET.has(field) || Object.hasOwn(data, field)) {
      throw new Error("invalid-client-field");
    }
  });

  return {
    ...(typeof id === "string" && { id }),
    data,
    deleteFields,
  };
}

export function assertClientMutationAllowed(input: ClientMutationInput, role: "admin" | "staff"): void {
  if (role === "staff" && !input.id) throw new Error("admin-required");
  const allowed = role === "admin" ? ADMIN_FIELD_SET : STAFF_FIELD_SET;
  [...Object.keys(input.data), ...input.deleteFields].forEach((field) => {
    if (!allowed.has(field)) throw new Error("invalid-client-field");
  });
}

/**
 * 이미 있는 대상자를 고쳐도 되는가 — 사회복지사는 `staffClientMutationError` 그대로: 범위(담당) 밖이면 없는 대상자도 403 `unassigned-client`
 * (설계 D3-05 — 지웠는지·있는지 드러나지 않는다), 담당인데 지웠으면 404 `client-not-found`(사용자 결정 2026-11-25). 관리자는 없으면
 * `client-not-found`이고 지운 대상자도 고친다(다시 활성으로 돌리기·정리).
 */
export function assertStaffCanMutateClient(
  editor: { uid: string; role: "admin" | "staff" },
  client: Client | undefined,
): void {
  if (editor.role === "admin" && !client) throw new Error("client-not-found");
  const blocked = staffClientMutationError(editor, client);
  if (blocked) throw new Error(blocked);
}

export function applyClientMutationForAudit(
  existing: Client | undefined,
  id: string,
  data: Partial<Client>,
  deleteFields: string[],
): Client {
  const merged = {
    id,
    ...(existing ?? {}),
    ...data,
  } as Client;
  const mutable = merged as unknown as Record<string, unknown>;
  deleteFields.forEach((field) => {
    delete mutable[field];
  });
  return merged;
}

/** 기존 연도 미설정 문서는 유지하되, 새 초기값이나 변경값에는 기준 연도를 요구한다. */
export function assertClientCarryoverYear(
  existing: Client | undefined,
  data: Partial<Client>,
  deleteFields: string[],
): void {
  const next = applyClientMutationForAudit(existing, existing?.id ?? "new-client", data, deleteFields);
  const initialChanged = Object.hasOwn(data, "activitySupportInitialCarryover")
    && data.activitySupportInitialCarryover !== existing?.activitySupportInitialCarryover;
  const yearRemoved = deleteFields.includes("activitySupportCarryoverStartYear")
    && existing?.activitySupportCarryoverStartYear !== undefined;
  if ((initialChanged || yearRemoved)
    && (next.activitySupportInitialCarryover ?? 0) > 0
    && next.activitySupportCarryoverStartYear === undefined) {
    throw new Error("invalid-client-input");
  }
}

/** 활동지원 재원 합계 — 소수 둘째 자리까지 같으면 같다(화면이 같은 덧셈으로 보낸다). */
const ACTIVITY_TOTAL_TOLERANCE = 0.005;

/**
 * 활동지원 월 한도(`serviceLimits.활동지원`) = 재원(`activitySupportVoucher`) 합계 — 서버가 강제한다(설계 D1-03, 화면 `clientEditorForm`은
 * 합계를 따로 입력받지 않고 재원을 더해 보낸다). 둘 중 하나를 쓰거나 지우는 요청만 저장 뒤 모양을 본다 — 다른 칸만 고치는 요청은
 * 옛 문서(재원 없이 합계만)를 막지 않는다. 키 없음은 0이다.
 */
export function assertClientActivityTotal(
  existing: Client | undefined,
  data: Partial<Client>,
  deleteFields: string[],
): void {
  const touched = ["serviceLimits", "activitySupportVoucher"].some((field) => Object.hasOwn(data, field) || deleteFields.includes(field));
  if (!touched) return;
  const next = applyClientMutationForAudit(existing, existing?.id ?? "new-client", data, deleteFields);
  const total = next.serviceLimits?.["활동지원"] ?? 0;
  const sources = activitySupportVoucherTotal(next.activitySupportVoucher);
  if (Math.abs(total - sources) > ACTIVITY_TOTAL_TOLERANCE) throw new Error("client-activity-total-mismatch");
}

/**
 * 장기요양 등급은 목록(`LTC_CLIENT_GRADES`) 안의 값만 새로 쓴다 — 글자가 조금만 달라도 단가 매칭이 안 돼 장기요양 금액이
 * 조용히 0원이 된다(설계 D5-04). 이미 저장된 옛 값을 그대로 다시 보내는 것은 막지 않는다(다른 칸을 고치는 저장이 막히지 않게 —
 * 목록 밖 옛 값은 `npm run check:legacy`가 센다).
 */
export function assertClientLtcGrade(existing: Client | undefined, data: Partial<Client>): void {
  const grade = data.longTermCareGrade;
  if (grade === undefined || grade === existing?.longTermCareGrade) return;
  if (!(LTC_CLIENT_GRADES as readonly string[]).includes(grade)) throw new Error("invalid-ltc-grade");
}

/**
 * 담당자 배열에 **새로** 넣는 id — 서버는 이 id만 사용자 문서와 대조한다(`isEligibleClientAssignee`, 설계 D3-03). 이미 든 id는 계정이
 * 사용 중지되거나 역할을 잃었어도 그대로 둘 수 있다 — 빼는 저장·다른 칸을 고치는 저장이 막히지 않게.
 */
export function addedClientAssignees(existing: Pick<Client, "assigneeIds"> | undefined, data: Partial<Client>): string[] {
  const kept = new Set(existing?.assigneeIds ?? []);
  return (data.assigneeIds ?? []).filter((id) => !kept.has(id));
}

/**
 * 담당자로 새로 넣을 수 있는 계정 — 있고·활성(`isActive === true`)·사회복지사 또는 지원인력(겸직 포함). 담당 배열은 rules·서버의 권한
 * 판정 필드라 없는 id·다른 역할의 id가 들어가면 안 된다. 화면의 담당자 선택(`AssigneePicker`)도 같은 사람만 보인다.
 */
export function isEligibleClientAssignee(user: { isActive?: boolean; role?: UserRole; roles?: UserRole[] } | undefined): boolean {
  return user?.isActive === true && hasAnyRole(user, ["staff", "worker"]);
}
