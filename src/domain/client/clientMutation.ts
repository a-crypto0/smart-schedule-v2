// src/domain/client/clientMutation.ts
import { SERVICES } from "@/constants";
import type { Client } from "@/types";
import { isValidPeriodYear, MAX_NAME_LENGTH } from "@/domain/shared/inputLimits";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { normalizeWeeklyWindows } from "@/domain/availability/availability";
import { sanitizeTeamName } from "@/domain/team/teamConfig";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { staffClientMutationError } from "@/domain/access/permissions";

const CLIENT_SERVICE_SETTING_FIELDS = [
  "serviceLimits",
  "활동지원Voucher",
  "활동지원CarryoverStartMonth",
  "활동지원CarryoverStartYear",
  "활동지원InitialCarryover",
  "활동지원명절추가시간",
  "주간활동ExtendedHours",
  "장기요양Grade",
  "장기요양MonthlyAmount",
  "돌봄코치AnnualLimit",
  "splitBonusAtMidnight",
  // 이용 가능 시간대는 담당 사회복지사가 대상자를 만나며 파악하는 값이라 서비스 설정으로 둔다.
  "availableWindows",
  "defaultSessionHours",
] as const;

const CLIENT_DELETE_FIELDS = [
  "활동지원Voucher",
  // 이월 시작월·시작연도는 예전에 이 목록에 없어 **한 번 설정하면 영원히 지울 수 없었다.**
  "활동지원CarryoverStartMonth",
  "활동지원CarryoverStartYear",
  "활동지원InitialCarryover",
  "활동지원명절추가시간",
  "주간활동ExtendedHours",
  "장기요양Grade",
  "장기요양MonthlyAmount",
  "돌봄코치AnnualLimit",
  "splitBonusAtMidnight",
  "team",
  // ⚠️ 빈 값은 키를 지워야 한다. 남겨두면 "제약 없음"이 아니라 "빈 제약"이 돼
  //    그 대상자가 어느 요일에도 배정 불가가 된다(availability.ts의 판정 규칙).
  "availableWindows",
  "defaultSessionHours",
] as const;

const CLIENT_ADMIN_MUTATION_FIELDS = [
  "name",
  "assignedStaffIds",
  "isActive",
  "team",
  "시니어SessionLimit",
  ...CLIENT_SERVICE_SETTING_FIELDS,
] as const;

const SERVICE_SET = new Set<string>(SERVICES);
const STAFF_FIELD_SET = new Set<string>(CLIENT_SERVICE_SETTING_FIELDS);
const DELETE_FIELD_SET = new Set<string>(CLIENT_DELETE_FIELDS);
const ADMIN_FIELD_SET = new Set<string>(CLIENT_ADMIN_MUTATION_FIELDS);
const VOUCHER_FIELD_SET = new Set(["복지부", "서울시", "지역구"]);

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
    if (!SERVICE_SET.has(service)) throw new Error("invalid-client-input");
    assertFiniteNonNegative(limit);
    if (service === "시니어" && !Number.isInteger(limit)) throw new Error("invalid-client-input");
    result[service] = limit;
  });
  return result;
}

function sanitizeVoucher(value: unknown): Client["활동지원Voucher"] {
  if (!isPlainObject(value)) throw new Error("invalid-client-input");
  const result: NonNullable<Client["활동지원Voucher"]> = {};
  Object.entries(value).forEach(([key, hours]) => {
    if (!VOUCHER_FIELD_SET.has(key)) throw new Error("invalid-client-input");
    assertFiniteNonNegative(hours);
    result[key as keyof NonNullable<Client["활동지원Voucher"]>] = hours;
  });
  return result;
}

function sanitizeString(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.trim().length > MAX_NAME_LENGTH) {
    throw new Error("invalid-client-input");
  }
  return value.trim();
}

function sanitizeAssignedStaffIds(value: unknown): string[] {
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
      case "assignedStaffIds":
        result.assignedStaffIds = sanitizeAssignedStaffIds(fieldValue);
        break;
      case "isActive":
        if (typeof fieldValue !== "boolean") throw new Error("invalid-client-input");
        result.isActive = fieldValue;
        break;
      case "serviceLimits":
        result.serviceLimits = sanitizeServiceLimits(fieldValue);
        break;
      case "활동지원Voucher":
        result.활동지원Voucher = sanitizeVoucher(fieldValue);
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
      case "활동지원CarryoverStartMonth":
        if (typeof fieldValue !== "number" || !Number.isInteger(fieldValue) || fieldValue < 1 || fieldValue > 12) {
          throw new Error("invalid-client-input");
        }
        result.활동지원CarryoverStartMonth = fieldValue;
        break;
      case "활동지원CarryoverStartYear":
        if (!isValidPeriodYear(fieldValue)) {
          throw new Error("invalid-client-input");
        }
        result.활동지원CarryoverStartYear = fieldValue;
        break;
      case "활동지원InitialCarryover":
        assertFiniteNonNegative(fieldValue);
        result.활동지원InitialCarryover = fieldValue;
        break;
      case "활동지원명절추가시간":
        assertFiniteNonNegative(fieldValue);
        result.활동지원명절추가시간 = fieldValue;
        break;
      case "주간활동ExtendedHours":
        assertFiniteNonNegative(fieldValue);
        result.주간활동ExtendedHours = fieldValue;
        break;
      case "장기요양Grade":
        result.장기요양Grade = sanitizeString(fieldValue);
        break;
      case "장기요양MonthlyAmount":
        assertFiniteNonNegative(fieldValue);
        result.장기요양MonthlyAmount = fieldValue;
        break;
      case "돌봄코치AnnualLimit":
        assertFiniteNonNegative(fieldValue);
        result.돌봄코치AnnualLimit = fieldValue;
        break;
      case "splitBonusAtMidnight":
        if (typeof fieldValue !== "boolean") throw new Error("invalid-client-input");
        result.splitBonusAtMidnight = fieldValue;
        break;
      case "시니어SessionLimit":
        if (typeof fieldValue !== "number" || !Number.isFinite(fieldValue) || fieldValue < 0 || !Number.isInteger(fieldValue)) {
          throw new Error("invalid-client-input");
        }
        result.시니어SessionLimit = fieldValue;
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
 * 이미 있는 대상자를 고쳐도 되는가 — 없으면 누구나 `client-not-found`. 사회복지사는 담당인 **활성** 대상자만:
 * 지운(비활성) 대상자는 없는 대상자와 같은 답이고 담당 여부보다 먼저 본다(`staffClientMutationError` — 사용자 결정 2026-11-25).
 * 관리자는 지운 대상자도 고친다(다시 활성으로 돌리기·정리).
 */
export function assertStaffCanMutateClient(
  editor: { uid: string; role: "admin" | "staff" },
  client: Client | undefined,
): void {
  if (!client) throw new Error("client-not-found");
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
  const initialChanged = Object.hasOwn(data, "활동지원InitialCarryover")
    && data.활동지원InitialCarryover !== existing?.활동지원InitialCarryover;
  const yearRemoved = deleteFields.includes("활동지원CarryoverStartYear")
    && existing?.활동지원CarryoverStartYear !== undefined;
  if ((initialChanged || yearRemoved)
    && (next.활동지원InitialCarryover ?? 0) > 0
    && next.활동지원CarryoverStartYear === undefined) {
    throw new Error("invalid-client-input");
  }
}
