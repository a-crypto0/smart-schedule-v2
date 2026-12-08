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
import type { HouseCoachConfig, HouseCoachPayParams, HouseCoachShiftPreset } from "@/types";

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

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const config = validateConfig(await readJsonBody(request));

    const db = getAdminDb();
    const now = new Date().toISOString();
    const batch = db.batch();
    batch.set(db.collection("settings").doc("houseCoachConfig"), { ...config, updatedAt: now });
    batch.set(db.collection("auditLogs").doc(), buildHouseCoachConfigAuditLog({
      actor: { ...actor, role: "admin" },
      timestamp: now,
      presetCount: config.presets.length,
      coachParamCount: Object.keys(config.coachParams).length,
    }));
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
