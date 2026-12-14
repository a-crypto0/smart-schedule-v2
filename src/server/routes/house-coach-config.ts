// src/server/routes/house-coach-config.ts
// 주거코치 근무 코드 프리셋 + 코치별 급여 파라미터(settings/houseCoachConfig) 저장.
// 읽기는 클라이언트 SDK(rules에서 admin/staff/coach read 허용), 쓰기는 이 라우트만.
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildHouseCoachConfigAuditLog } from "@/domain/audit/auditLog";
import {
  isConsistentTimeRange,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { isReservedRosterCode, rosterCodeKey } from "@/domain/shared/csv/houseCoachRoster";
import { MINUTES_PER_DAY } from "@/domain/schedule/timeMath";
import { hasRole } from "@/domain/access/roles";
import type { HouseCoachConfig, HouseCoachPayParams, HouseCoachShiftPreset, UserRole } from "@/types";
import { meterRoute } from "@/server/firebase/readMeter";

const MAX_PRESETS = 50;
const MAX_COACH_PARAMS = 200;

function validatePreset(value: unknown): HouseCoachShiftPreset {
  const item = value as Partial<HouseCoachShiftPreset>;
  if (
    !item ||
    typeof item.code !== "string" ||
    item.code.trim().length === 0 ||
    item.code.trim().length > 20 ||
    typeof item.startTime !== "string" ||
    !isValidTimeString(item.startTime) ||
    typeof item.endTime !== "string" ||
    !isValidTimeString(item.endTime) ||
    typeof item.isOvernightEnd !== "boolean" ||
    typeof item.breakMinutes !== "number" ||
    item.breakMinutes < 0 ||
    item.breakMinutes > MINUTES_PER_DAY ||
    typeof item.nightBreakMinutes !== "number" ||
    item.nightBreakMinutes < 0 ||
    item.nightBreakMinutes > item.breakMinutes
  ) {
    throw new Error("invalid-house-coach-config");
  }
  if (!isConsistentTimeRange(item.startTime, item.endTime, item.isOvernightEnd)) {
    throw new Error("invalid-house-coach-config");
  }
  return {
    code: item.code.trim(),
    startTime: item.startTime,
    endTime: item.endTime,
    isOvernightEnd: item.isOvernightEnd,
    breakMinutes: Math.round(item.breakMinutes),
    nightBreakMinutes: Math.round(item.nightBreakMinutes),
  };
}

function validateCoachParams(value: unknown): HouseCoachPayParams {
  const item = value as Partial<HouseCoachPayParams>;
  if (
    !item ||
    typeof item.dailyContractHours !== "number" ||
    !Number.isFinite(item.dailyContractHours) ||
    item.dailyContractHours <= 0 ||
    item.dailyContractHours > 24 ||
    typeof item.weeklyRestEligible !== "boolean"
  ) {
    throw new Error("invalid-house-coach-config");
  }
  // teamId는 선택 — 문자열이면 검증(빈 문자열/과도한 길이 거부), 없으면 미포함.
  let teamId: string | undefined;
  if (item.teamId !== undefined) {
    if (typeof item.teamId !== "string" || item.teamId.trim().length === 0 || item.teamId.trim().length > 40) {
      throw new Error("invalid-house-coach-config");
    }
    teamId = item.teamId.trim();
  }
  return {
    dailyContractHours: item.dailyContractHours,
    weeklyRestEligible: item.weeklyRestEligible,
    ...(teamId !== undefined && { teamId }),
  };
}

function validateConfig(value: unknown): Omit<HouseCoachConfig, "updatedAt"> {
  const body = value as Partial<HouseCoachConfig>;
  if (!body || !Array.isArray(body.presets) || body.presets.length > MAX_PRESETS) {
    throw new Error("invalid-house-coach-config");
  }
  const presets = body.presets.map(validatePreset);
  // 근무표 가져오기는 코드를 대소문자 없이 찾고 주휴·연차·교육·'공' 접두사를 먼저 읽는다 — 그런 코드는 칸에서 찾을 수 없다(설계 D5-04).
  if (presets.some((preset) => isReservedRosterCode(preset.code))) throw new Error("invalid-house-coach-code");
  const codes = new Set(presets.map((preset) => rosterCodeKey(preset.code)));
  if (codes.size !== presets.length) throw new Error("invalid-house-coach-code");

  const rawParams = body.coachParams;
  if (!rawParams || typeof rawParams !== "object" || Array.isArray(rawParams)) {
    throw new Error("invalid-house-coach-config");
  }
  const entries = Object.entries(rawParams);
  if (entries.length > MAX_COACH_PARAMS) throw new Error("invalid-house-coach-config");
  const coachParams: Record<string, HouseCoachPayParams> = {};
  for (const [coachId, params] of entries) {
    if (!isValidFirestoreDocumentId(coachId)) throw new Error("invalid-house-coach-config");
    coachParams[coachId] = validateCoachParams(params);
  }

  return { presets, coachParams };
}

/**
 * 급여 파라미터에 **새로** 넣는 코치 — 있고·활성·주거코치 역할(주거코치 근무 저장과 같은 판정 — 400 `invalid-coach`, 설계 D3-03).
 * 이미 든 키는 코치가 사용 중지되거나 역할을 잃었어도 그대로 둘 수 있다(다른 칸을 고치는 저장이 막히지 않게).
 */
function isEligibleCoach(user: { isActive?: boolean; role?: UserRole; roles?: UserRole[] } | undefined): boolean {
  return user?.isActive === true && hasRole(user, "coach");
}

export async function PUT(request: NextRequest) {
  meterRoute("PUT /api/house-coach-config");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const config = validateConfig(await readJsonBody(request));

    const db = getAdminDb();
    const now = new Date().toISOString();
    const configRef = db.collection("settings").doc("houseCoachConfig");
    // 읽기: 지금 설정 1 + 새로 넣은 코치 수만큼(설정 저장은 드물다).
    await db.runTransaction(async (transaction) => {
      const stored = (await transaction.get(configRef)).data()?.coachParams as Record<string, unknown> | undefined;
      const added = Object.keys(config.coachParams).filter((coachId) => !Object.hasOwn(stored ?? {}, coachId));
      if (added.length > 0) {
        const coaches = await transaction.getAll(...added.map((coachId) => db.collection("users").doc(coachId)));
        if (coaches.some((snap) => !isEligibleCoach(snap.data()))) throw new Error("invalid-coach");
      }
      transaction.set(configRef, { ...config, updatedAt: now });
      transaction.set(db.collection("auditLogs").doc(), buildHouseCoachConfigAuditLog({
        actor: { ...actor, role: "admin" },
        timestamp: now,
        presetCount: config.presets.length,
        coachParamCount: Object.keys(config.coachParams).length,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
