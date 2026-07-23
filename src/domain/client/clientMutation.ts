import { SERVICES } from "@/constants";
import type { Client } from "@/types";
import { MAX_NAME_LENGTH } from "@/domain/shared/inputLimits";
import { isValidFirestoreDocumentId } from "@/domain/schedule/scheduleMutation";
import { sanitizeTeamName } from "@/domain/team/teamConfig";

export const MAX_CLIENT_BATCH_SIZE = 200;

export const CLIENT_SERVICE_SETTING_FIELDS = [
  "serviceLimits",
  "활동지원Voucher",
  "활동지원CarryoverStartMonth",
  "활동지원InitialCarryover",
  "활동지원명절추가시간",
  "주간활동ExtendedHours",
  "장기요양Grade",
  "장기요양MonthlyAmount",
  "돌봄코치AnnualLimit",
  "splitBonusAtMidnight",
] as const;

export const CLIENT_DELETE_FIELDS = [
  "활동지원Voucher",
  "활동지원InitialCarryover",
  "활동지원명절추가시간",
  "주간활동ExtendedHours",
  "장기요양Grade",
  "장기요양MonthlyAmount",
  "돌봄코치AnnualLimit",
  "splitBonusAtMidnight",
  "team",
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
  if (size < 1 || size > MAX_CLIENT_BATCH_SIZE) {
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
      case "활동지원CarryoverStartMonth":
        if (typeof fieldValue !== "number" || !Number.isInteger(fieldValue) || fieldValue < 1 || fieldValue > 12) {
          throw new Error("invalid-client-input");
        }
        result.활동지원CarryoverStartMonth = fieldValue;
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

export function assertStaffCanMutateClient(
  editor: { uid: string; role: "admin" | "staff" },
  client: Client | undefined,
): void {
  if (!client) throw new Error("client-not-found");
  if (editor.role === "staff" && !client.assignedStaffIds?.includes(editor.uid)) {
    throw new Error("unassigned-client");
  }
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
