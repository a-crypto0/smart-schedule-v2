// src/server/routes/schedule-scenarios.ts
// 근무표 시나리오(복사본) 저장 경계. 실제 schedules 컬렉션·트랜잭션을 건드리지 않고
// 별도 scheduleScenarios 컬렉션에 "그 달 근무의 편집 가능한 스냅샷 배열"을 blob으로 저장한다.
// 시간·가산·겹침·한도 계산은 클라이언트(useScenarioEditor)가 순수 로직으로 처리하므로
// 이 라우트는 스냅샷을 재계산하지 않고 구조·크기만 검증한다. 읽기는 rules(admin은 전체, staff는
// 본인 것 — ownerId == uid). 실제 반영은 화면이 근무 API로 하고, 끝에 PATCH로 결과(반영됨·중단)만 남긴다(설계 D4-05).
import { NextRequest, NextResponse } from "next/server";
import { assertApiRequestBodySize, readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb } from "@/server/firebase/admin";
import { requireScheduleEditor } from "@/server/firebase/admin";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { buildScenarioAuditLog } from "@/domain/audit/auditLog";
import {
  isConsistentTimeRange,
  isValidDateString,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { isValidPeriodYear, MAX_NOTE_LENGTH } from "@/domain/shared/inputLimits";
import { allowsPairSupport, isServiceName } from "@/domain/service/serviceRegistry";
import type { ScenarioBaselineItem, ScenarioPromotion, ScenarioSchedule } from "@/types";
import { meterRoute } from "@/server/firebase/readMeter";

const MAX_SNAPSHOT_ITEMS = 1000;
const MAX_NAME_LENGTH = 60;
const MAX_SERIALIZED_BYTES = 800_000; // Firestore 문서 1MB 한도 대비 여유
const FINGERPRINT_PATTERN = /^[0-9a-f]{16}$/; // scheduleContentFingerprint 출력 형식

function toBool(value: unknown): boolean {
  return value === true;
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
    !isServiceName(item.service) ||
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
    note: typeof item.note === "string" ? item.note.slice(0, MAX_NOTE_LENGTH) : "",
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
  // 연도는 다른 기간 입력과 같은 범위다(예전에는 시나리오만 2000년부터 받았다 — B2-005).
  if (!isValidPeriodYear(body.year)) {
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
  let id: string | undefined;
  if (body.id !== undefined) {
    if (typeof body.id !== "string" || !isValidFirestoreDocumentId(body.id)) throw new Error("invalid-scenario");
    id = body.id;
  }
  return { ...(id !== undefined && { id }), name, year: body.year, month: body.month, snapshot, ...(baseline && { baseline }), ...(scopeClientIds && { scopeClientIds }) };
}

/**
 * 시나리오는 만든 사람의 개인 작업본이다. 남의 시나리오를 덮어쓰거나 지울 수 없게 막는다.
 * (관리자는 운영상 정리가 필요하므로 예외.) ownerId가 없는 옛 문서는 누구 것인지 알 수 없어 **관리자만** 고치고 지운다 —
 * 예전에는 편집자를 소유자로 봐서 어느 사회복지사든 덮어써 소유권을 가져가거나 지울 수 있었다(B5-026). 읽기 rules도
 * `ownerId == uid`라 사회복지사에게는 원래 보이지 않는 문서다. ownerId를 채우지는 않는다(백필 없음).
 */
function assertScenarioOwner(ownerId: string | undefined, editor: { uid: string; role: string }): void {
  if (editor.role === "admin") return;
  if (ownerId === undefined || ownerId !== editor.uid) throw new Error("scenario-forbidden");
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/schedule-scenarios");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const input = validateInput(await readJsonBody(request));
    const db = getAdminDb();
    const now = new Date().toISOString();

    const isUpdate = Boolean(input.id);
    const ref = isUpdate
      ? db.collection("scheduleScenarios").doc(input.id!)
      : db.collection("scheduleScenarios").doc();

    // 읽기와 통째 쓰기를 한 트랜잭션에 둔다 — 반영 결과(PATCH)가 그 사이에 쓰이면 다시 읽어 옮겨 싣는다.
    await db.runTransaction(async (tx) => {
      let baseline = input.baseline;
      let scopeClientIds = input.scopeClientIds;
      let createdBy = editor.uid;
      let createdAt = now;
      let ownerId: string | undefined = editor.uid;
      let promotion: ScenarioPromotion | undefined;
      if (isUpdate) {
        const existing = await tx.get(ref);
        if (!existing.exists) throw new Error("scenario-not-found");
        const data = existing.data() as {
          createdBy?: string; createdAt?: string; ownerId?: string; year?: number; month?: number;
          baseline?: ScenarioBaselineItem[]; scopeClientIds?: string[]; promotion?: ScenarioPromotion;
        };
        createdBy = data.createdBy ?? editor.uid;
        createdAt = data.createdAt ?? now;
        // 옛 문서(ownerId 없음)는 관리자만 여기를 지나고, 고쳐도 소유자 표시를 새로 붙이지 않는다.
        ownerId = data.ownerId;
        assertScenarioOwner(ownerId, editor);
        // 시나리오는 만든 달 소속이다. 갱신으로 달을 바꾸면 이전 달 스냅샷이 다른 달에 놓여, 그 달에서
        // 반영할 때 실제 근무 전부가 삭제 후보가 된다(달 전환 직후 대기 저장이 새 달로 쓰이던 사고).
        if (data.year !== input.year || data.month !== input.month) throw new Error("scenario-month-mismatch");
        baseline = data.baseline; // 편집 요청으로 원본 범위 증명을 늘릴 수 없다.
        scopeClientIds = data.scopeClientIds;
        // 문서를 통째로 바꾸므로 반영 결과를 옮겨 싣는다 — 빠지면 반영 직후 늦게 도착한 편집 저장이 '반영됨'을 지운다.
        promotion = data.promotion;
      }

      // 저장 직전 실제 크기를 UTF-8 바이트로 검사한다(`.length`는 한글을 3배까지 과소평가해 Firestore 1MiB 한도에서
      // 불투명한 500이 났다). 수정 요청에는 baseline이 실리지 않으므로 저장된 원본 범위까지 합쳐 잰다. 요청 본문만으로는
      // 여기 닿지 않는다 — readJsonBody 상한(512KB)이 이 상한(800KB)보다 작고 검증이 붙이는 기본값은 항목당 수십
      // 바이트라, 검증 직후의 같은 검사는 지웠다(A3-045).
      assertApiRequestBodySize(JSON.stringify({ snapshot: input.snapshot, baseline, scopeClientIds }), MAX_SERIALIZED_BYTES);

      tx.set(ref, {
        name: input.name,
        year: input.year,
        month: input.month,
        snapshot: input.snapshot,
        ...(baseline && { baseline }),
        ...(scopeClientIds && { scopeClientIds }),
        ...(ownerId !== undefined && { ownerId }),
        ...(promotion && { promotion }),
        createdBy,
        updatedBy: editor.uid,
        createdAt,
        updatedAt: now,
      });
      tx.set(db.collection("auditLogs").doc(), buildScenarioAuditLog({
        action: isUpdate ? "scenario.update" : "scenario.create",
        actor: editor,
        scenario: { id: ref.id, name: input.name, year: input.year, month: input.month, scheduleCount: input.snapshot.length },
        timestamp: now,
      }));
    });

    return NextResponse.json({ id: ref.id });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

const MAX_PROMOTION_COUNT = 100_000;

function isPromotionCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_PROMOTION_COUNT;
}

/**
 * 실제 반영 결과를 남긴다(설계 D4-05) — 반영됨·중단과 시각·사람·건수. 근무는 건드리지 않고 시나리오 문서 쓰기 1건뿐이다
 * (근무 쓰기는 근무 API가 감사 로그를 남긴다 — 여기서는 남기지 않는다). `updatedAt`은 편집 시각이라 바꾸지 않는다.
 */
export async function PATCH(request: NextRequest) {
  meterRoute("PATCH /api/schedule-scenarios");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request) as { id?: unknown; outcome?: unknown; added?: unknown; deleted?: unknown };
    const id = typeof body.id === "string" ? body.id : "";
    if (!isValidFirestoreDocumentId(id)) throw new Error("invalid-scenario");
    if (body.outcome !== "promoted" && body.outcome !== "interrupted") throw new Error("invalid-scenario");
    if (!isPromotionCount(body.added) || !isPromotionCount(body.deleted)) throw new Error("invalid-scenario");
    const db = getAdminDb();
    const ref = db.collection("scheduleScenarios").doc(id);
    const existing = await ref.get();
    if (!existing.exists) throw new Error("scenario-not-found");
    assertScenarioOwner((existing.data() as { ownerId?: string }).ownerId, editor);

    const promotion: ScenarioPromotion = {
      status: body.outcome,
      at: new Date().toISOString(),
      by: editor.uid,
      byName: editor.name,
      added: body.added,
      deleted: body.deleted,
    };
    const batch = db.batch();
    batch.update(ref, { promotion });
    await batch.commit();
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/schedule-scenarios");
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
    assertScenarioOwner(data.ownerId, editor);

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
