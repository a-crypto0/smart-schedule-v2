// src/app/api/schedule-scenarios/route.ts (실제 구현)
// 근무표 시나리오(복사본) 저장 경계. 실제 schedules 컬렉션·트랜잭션을 건드리지 않고
// 별도 scheduleScenarios 컬렉션에 "그 달 근무의 편집 가능한 스냅샷 배열"을 blob으로 저장한다.
// 시간·가산·겹침·한도 계산은 클라이언트(useScenarioEditor)가 순수 로직으로 처리하므로
// 이 라우트는 스냅샷을 재계산하지 않고 구조·크기만 검증한다. 읽기는 rules(admin/staff).
import { NextRequest, NextResponse } from "next/server";
import { assertApiRequestBodySize, readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb } from "@/server/firebase/admin";
import { requireScheduleEditor } from "@/server/firebase/admin";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { buildScenarioAuditLog } from "@/domain/audit/auditLog";
import { SERVICES } from "@/constants";
import {
  isConsistentTimeRange,
  isValidDateString,
  isValidFirestoreDocumentId,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { allowsPairSupport } from "@/domain/service/serviceRegistry";
import { carryBreak } from "@/domain/schedule/workCalculation";
import type { ScenarioBaselineItem, ScenarioSchedule } from "@/types";

export const runtime = "nodejs";

const MAX_SNAPSHOT_ITEMS = 1000;
const MAX_NAME_LENGTH = 60;
const MAX_SERIALIZED_BYTES = 800_000; // Firestore 문서 1MB 한도 대비 여유
const FINGERPRINT_PATTERN = /^[0-9a-f]{16}$/; // scheduleContentFingerprint 출력 형식

const SERVICE_SET = new Set<string>(SERVICES);

function toBool(value: unknown): boolean {
  return value === true;
}

/** 스냅샷의 휴게 시각 — 형식이 맞고 휴게 공제 서비스의 근무 안에 있을 때만 싣는다. */
function snapshotBreak(item: Partial<ScenarioSchedule>): { breakStart?: string; breakEnd?: string } {
  const { breakStart, breakEnd } = item;
  if (typeof breakStart !== "string" || !isValidTimeString(breakStart)) return {};
  if (typeof breakEnd !== "string" || !isValidTimeString(breakEnd)) return {};
  return carryBreak({ breakStart, breakEnd }, {
    date: item.date as string,
    startTime: item.startTime as string,
    endTime: item.endTime as string,
    service: item.service as string,
    isOvernightEnd: toBool(item.isOvernightEnd),
  });
}

/** 스냅샷 근무 한 건을 저장 가능한 안전한 형태로 정규화·검증한다(임의 필드 제거). */
function validateSnapshotItem(value: unknown): ScenarioSchedule {
  const item = value as Partial<ScenarioSchedule>;
  if (
    !item ||
    typeof item.id !== "string" ||
    item.id.trim().length === 0 ||
    item.id.length > 100 ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    typeof item.clientId !== "string" ||
    !isValidFirestoreDocumentId(item.clientId) ||
    typeof item.service !== "string" ||
    !SERVICE_SET.has(item.service) ||
    typeof item.workerId !== "string" ||
    !isValidFirestoreDocumentId(item.workerId) ||
    typeof item.startTime !== "string" ||
    !isValidTimeString(item.startTime) ||
    typeof item.endTime !== "string" ||
    !isValidTimeString(item.endTime) ||
    typeof item.hours !== "number" ||
    !Number.isFinite(item.hours) ||
    item.hours < 0
  ) {
    throw new Error("invalid-scenario");
  }
  if (!isConsistentTimeRange(item.startTime, item.endTime, toBool(item.isOvernightEnd))) {
    throw new Error("invalid-scenario");
  }
  return {
    id: item.id,
    date: item.date,
    clientId: item.clientId,
    clientName: typeof item.clientName === "string" ? item.clientName : "",
    service: item.service,
    workerId: item.workerId,
    workerName: typeof item.workerName === "string" ? item.workerName : "",
    startTime: item.startTime,
    endTime: item.endTime,
    hours: item.hours,
    ...(typeof item.bonusHours === "number" && Number.isFinite(item.bonusHours) && { bonusHours: item.bonusHours }),
    ...(toBool(item.isOvernightEnd) && { isOvernightEnd: true }),
    ...(toBool(item.splitBonusAtMidnight) && { splitBonusAtMidnight: true }),
    ...(toBool(item.hasWarning) && { hasWarning: true }),
    // 2인 동시 지원 — 실제 저장 경로와 같은 허용 서비스에서만 남긴다(빠지면 반영이 짝과 겹쳐 거부된다).
    ...(toBool(item.pairSupport) && allowsPairSupport(item.service) && { pairSupport: true }),
    // 휴게시간 추가 — 두 시각이 모두 올바르고 그 근무 안에 들어갈 때만 남긴다(아니면 버린다 → 법정 휴게만).
    // 빠지면 반영할 때 실근무가 조용히 늘어난다.
    ...snapshotBreak(item),
    note: typeof item.note === "string" ? item.note.slice(0, 500) : "",
    createdBy: typeof item.createdBy === "string" ? item.createdBy : "",
    updatedBy: typeof item.updatedBy === "string" ? item.updatedBy : "",
    createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
  };
}

function validateInput(value: unknown): {
  id?: string;
  name: string;
  year: number;
  month: number;
  snapshot: ScenarioSchedule[];
  scopeClientIds?: string[];
  baseline?: ScenarioBaselineItem[];
} {
  const body = value as {
    id?: unknown; name?: unknown; year?: unknown; month?: unknown; snapshot?: unknown; baseline?: unknown; scopeClientIds?: unknown;
  };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) throw new Error("invalid-scenario");
  if (typeof body.year !== "number" || !Number.isInteger(body.year) || body.year < 2000 || body.year > 2100) {
    throw new Error("invalid-scenario");
  }
  if (typeof body.month !== "number" || !Number.isInteger(body.month) || body.month < 1 || body.month > 12) {
    throw new Error("invalid-scenario");
  }
  if (!Array.isArray(body.snapshot) || body.snapshot.length > MAX_SNAPSHOT_ITEMS) {
    throw new Error("invalid-scenario");
  }
  const snapshot = body.snapshot.map(validateSnapshotItem);
  let scopeClientIds: string[] | undefined;
  if (body.scopeClientIds !== undefined) {
    if (!Array.isArray(body.scopeClientIds) || body.scopeClientIds.length > MAX_SNAPSHOT_ITEMS
      || body.scopeClientIds.some((id: unknown) => typeof id !== "string" || !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-scenario");
    }
    scopeClientIds = [...new Set(body.scopeClientIds as string[])];
  }
  let baseline: ScenarioBaselineItem[] | undefined;
  if (body.baseline !== undefined) {
    if (!Array.isArray(body.baseline) || body.baseline.length > MAX_SNAPSHOT_ITEMS) throw new Error("invalid-scenario");
    baseline = body.baseline.map((value: unknown) => {
      const item = value as { id?: unknown; clientId?: unknown; updatedAt?: unknown; fingerprint?: unknown };
      if (!item || typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id)
        || typeof item.clientId !== "string" || !isValidFirestoreDocumentId(item.clientId)
        || typeof item.updatedAt !== "string" || item.updatedAt.length > 80
        || (item.fingerprint !== undefined && (typeof item.fingerprint !== "string" || !FINGERPRINT_PATTERN.test(item.fingerprint)))) {
        throw new Error("invalid-scenario");
      }
      return {
        id: item.id, clientId: item.clientId, updatedAt: item.updatedAt,
        ...(typeof item.fingerprint === "string" && { fingerprint: item.fingerprint }),
      };
    });
  }
  // .length는 UTF-16 문자 수라 한글(UTF-8 3바이트)에서 실제 크기를 3배까지 과소평가한다.
  // 통과시킨 뒤 Firestore 1MiB 한도에서 불투명한 500이 나던 것을 실제 바이트로 막는다.
  assertApiRequestBodySize(JSON.stringify({ snapshot, baseline, scopeClientIds }), MAX_SERIALIZED_BYTES);
  let id: string | undefined;
  if (body.id !== undefined) {
    if (typeof body.id !== "string" || !isValidFirestoreDocumentId(body.id)) throw new Error("invalid-scenario");
    id = body.id;
  }
  return { ...(id !== undefined && { id }), name, year: body.year, month: body.month, snapshot, ...(baseline && { baseline }), ...(scopeClientIds && { scopeClientIds }) };
}

/**
 * 시나리오는 만든 사람의 개인 작업본이다. 남의 시나리오를 덮어쓰거나 지울 수 없게 막는다.
 * (관리자는 운영상 정리가 필요하므로 예외.) ownerId가 없는 레거시 문서는 편집자를 소유자로 본다.
 */
function assertScenarioOwner(ownerId: string, editor: { uid: string; role: string }): void {
  if (editor.role === "admin") return;
  if (ownerId !== editor.uid) throw new Error("scenario-forbidden");
}

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const input = validateInput(await readJsonBody(request));
    const db = getAdminDb();
    const now = new Date().toISOString();

    const isUpdate = Boolean(input.id);
    const ref = isUpdate
      ? db.collection("scheduleScenarios").doc(input.id!)
      : db.collection("scheduleScenarios").doc();

    let baseline = input.baseline;
    let scopeClientIds = input.scopeClientIds;
    let createdBy = editor.uid;
    let createdAt = now;
    let ownerId = editor.uid;
    if (isUpdate) {
      const existing = await ref.get();
      if (!existing.exists) throw new Error("scenario-not-found");
      const data = existing.data() as { createdBy?: string; createdAt?: string; ownerId?: string; baseline?: ScenarioBaselineItem[]; scopeClientIds?: string[] };
      createdBy = data.createdBy ?? editor.uid;
      createdAt = data.createdAt ?? now;
      ownerId = data.ownerId ?? editor.uid;
      assertScenarioOwner(ownerId, editor);
      baseline = data.baseline; // 편집 요청으로 원본 범위 증명을 늘릴 수 없다.
      scopeClientIds = data.scopeClientIds;
    }

    // 수정 요청에는 baseline이 실리지 않는다. 저장 직전 원본 범위까지 합친 실제 크기를 검사한다.
    assertApiRequestBodySize(JSON.stringify({ snapshot: input.snapshot, baseline, scopeClientIds }), MAX_SERIALIZED_BYTES);

    const batch = db.batch();
    batch.set(ref, {
      name: input.name,
      year: input.year,
      month: input.month,
      snapshot: input.snapshot,
      ...(baseline && { baseline }),
      ...(scopeClientIds && { scopeClientIds }),
      ownerId,
      createdBy,
      updatedBy: editor.uid,
      createdAt,
      updatedAt: now,
    });
    batch.set(db.collection("auditLogs").doc(), buildScenarioAuditLog({
      action: isUpdate ? "scenario.update" : "scenario.create",
      actor: editor,
      scenario: { id: ref.id, name: input.name, year: input.year, month: input.month, scheduleCount: input.snapshot.length },
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ id: ref.id });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const id = typeof body.id === "string" ? body.id : "";
    if (!isValidFirestoreDocumentId(id)) throw new Error("invalid-scenario");
    const db = getAdminDb();
    const now = new Date().toISOString();
    const ref = db.collection("scheduleScenarios").doc(id);
    const existing = await ref.get();
    if (!existing.exists) throw new Error("scenario-not-found");
    const data = existing.data() as {
      name?: string; year?: number; month?: number; snapshot?: unknown[]; ownerId?: string;
    };
    assertScenarioOwner(data.ownerId ?? editor.uid, editor);

    const batch = db.batch();
    batch.delete(ref);
    batch.set(db.collection("auditLogs").doc(), buildScenarioAuditLog({
      action: "scenario.delete",
      actor: editor,
      scenario: {
        id,
        name: data.name ?? "",
        year: data.year ?? 0,
        month: data.month ?? 0,
        scheduleCount: Array.isArray(data.snapshot) ? data.snapshot.length : 0,
      },
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
