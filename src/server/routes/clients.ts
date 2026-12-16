// src/server/routes/clients.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { FieldValue, type DocumentData, type Firestore, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { queueClientDirectoryUpdate } from "@/server/directory/clientDirectory";
import { queueReportSourceBumps } from "@/server/cache/reportCache";
import { readClientCachePurgeRefs } from "@/server/schedules/clientCachePurge";
import { buildClientAuditLog } from "@/domain/audit/auditLog";
import {
  addedClientAssignees,
  applyClientMutationForAudit,
  assertClientActivityTotal,
  assertClientCarryoverYear,
  assertClientLtcGrade,
  assertClientBatchSize,
  assertClientMutationAllowed,
  assertStaffCanMutateClient,
  isEligibleClientAssignee,
  normalizeClientMutationInput,
  type ClientMutationInput,
} from "@/domain/client/clientMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { configuredTeams, unlistedTeams } from "@/domain/team/teamConfig";
import type { Client } from "@/types";
import { parseIdBatch } from "@/server/http/requestParams";
import { meterRoute } from "@/server/firebase/readMeter";

function mapClientDoc(doc: { id: string; data(): DocumentData | undefined }): Client {
  return { id: doc.id, ...doc.data() } as Client;
}

function buildCreatePayload(data: Partial<Client>, now: string): Omit<Client, "id"> {
  if (!data.name) throw new Error("invalid-client-input");
  return {
    name: data.name,
    assigneeIds: data.assigneeIds ?? [],
    isActive: data.isActive ?? true,
    createdAt: now,
    ...(data.serviceLimits !== undefined && { serviceLimits: data.serviceLimits }),
    ...(data.activitySupportVoucher !== undefined && { activitySupportVoucher: data.activitySupportVoucher }),
    ...(data.activitySupportCarryoverStartMonth !== undefined && { activitySupportCarryoverStartMonth: data.activitySupportCarryoverStartMonth }),
    ...(data.activitySupportCarryoverStartYear !== undefined && { activitySupportCarryoverStartYear: data.activitySupportCarryoverStartYear }),
    ...(data.activitySupportInitialCarryover !== undefined && { activitySupportInitialCarryover: data.activitySupportInitialCarryover }),
    ...(data.activitySupportLunarHolidayExtraHours !== undefined && { activitySupportLunarHolidayExtraHours: data.activitySupportLunarHolidayExtraHours }),
    ...(data.dayActivityExtendedHours !== undefined && { dayActivityExtendedHours: data.dayActivityExtendedHours }),
    ...(data.longTermCareGrade !== undefined && { longTermCareGrade: data.longTermCareGrade }),
    ...(data.longTermCareMonthlyAmount !== undefined && { longTermCareMonthlyAmount: data.longTermCareMonthlyAmount }),
    ...(data.careCoachAnnualLimit !== undefined && { careCoachAnnualLimit: data.careCoachAnnualLimit }),
    ...(data.splitBonusAtMidnight !== undefined && { splitBonusAtMidnight: data.splitBonusAtMidnight }),
    ...(data.team !== undefined && { team: data.team }),
    ...(data.availableWindows !== undefined && { availableWindows: data.availableWindows }),
    ...(data.defaultSessionHours !== undefined && { defaultSessionHours: data.defaultSessionHours }),
  };
}

function withDeleteSentinels(data: Partial<Client>, deleteFields: string[]): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...data };
  deleteFields.forEach((field) => {
    payload[field] = FieldValue.delete();
  });
  return payload;
}

/**
 * 담당자 배열에 새로 넣는 계정이 있고·활성·사회복지사 또는 지원인력인지 — 새로 넣은 id만 사용자 문서로 읽는다(+새 담당자 수만큼 읽기,
 * 대상자 저장은 드물다). 이미 든 id는 대조하지 않는다(`addedClientAssignees` — 설계 D3-03). 사회복지사는 담당 칸을 보낼 수 없어
 * 입구에서 막히므로 여기 오는 것은 관리자뿐이다.
 */
async function assertEligibleNewAssignees(
  transaction: Transaction,
  db: Firestore,
  items: ClientMutationInput[],
  existingById: Map<string, Client>,
): Promise<void> {
  const added = new Set(items.flatMap((item) => addedClientAssignees(item.id ? existingById.get(item.id) : undefined, item.data)));
  if (added.size === 0) return;
  const users = await transaction.getAll(...[...added].map((uid) => db.collection("users").doc(uid)));
  if (users.some((snap) => !isEligibleClientAssignee(snap.data()))) throw new Error("invalid-assigned-staff");
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/clients");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    assertClientBatchSize(rawItems.length);
    const items: ClientMutationInput[] = rawItems.map(normalizeClientMutationInput);
    items.forEach((item) => assertClientMutationAllowed(item, editor.role));

    const updateIds = items.flatMap((item) => item.id ? [item.id] : []);
    if (new Set(updateIds).size !== updateIds.length) throw new Error("invalid-client-batch");

    const db = getAdminDb();
    const now = new Date().toISOString();

    // 팀을 쓰는 요청만 팀 목록을 함께 읽는다(+1읽기) — 목록에 없는 새 팀은 400 `invalid-team`(설계 D1-03).
    const checksTeam = items.some((item) => item.data.team !== undefined);

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is ClientMutationInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("clients").doc(item.id));
      const readRefs = checksTeam ? [...updateRefs, db.collection("settings").doc("teamConfig")] : updateRefs;
      const snaps = readRefs.length ? await transaction.getAll(...readRefs) : [];
      const updateSnaps = snaps.slice(0, updateRefs.length);
      // 사회복지사에게 없는 대상자는 범위 밖이다 — 항목마다 `assertStaffCanMutateClient`가 403 `unassigned-client`로 막는다(설계 D3-05).
      if (editor.role === "admin" && updateSnaps.some((snap) => !snap.exists)) throw new Error("client-not-found");
      const existingById = new Map(updateSnaps.filter((snap) => snap.exists).map((snap) => [snap.id, mapClientDoc(snap)]));
      await assertEligibleNewAssignees(transaction, db, items, existingById);
      const allowedTeams = checksTeam ? configuredTeams(snaps[updateRefs.length]?.data()?.teams) : [];
      const assertListedTeam = (item: ClientMutationInput, existing: Client | undefined) => {
        const team = item.data.team;
        if (team !== undefined && unlistedTeams([team], allowedTeams, existing?.team ? [existing.team] : []).length > 0) {
          throw new Error("invalid-team");
        }
      };

      for (const item of items) {
        if (!item.id) {
          if (editor.role !== "admin") throw new Error("admin-required");
          assertClientCarryoverYear(undefined, item.data, item.deleteFields);
          assertClientActivityTotal(undefined, item.data, item.deleteFields);
          assertClientLtcGrade(undefined, item.data);
          assertListedTeam(item, undefined);
          const ref = db.collection("clients").doc();
          const payload = buildCreatePayload(item.data, now);
          const client = { id: ref.id, ...payload };
          transaction.set(ref, payload);
          queueClientDirectoryUpdate(transaction, db, ref.id, client, now);
          transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
            action: "client.create",
            actor: editor,
            client,
            timestamp: now,
          }));
          continue;
        }

        const ref = db.collection("clients").doc(item.id);
        const existing = existingById.get(item.id);
        assertStaffCanMutateClient(editor, existing);
        assertClientCarryoverYear(existing, item.data, item.deleteFields);
        assertClientActivityTotal(existing, item.data, item.deleteFields);
        assertClientLtcGrade(existing, item.data);
        assertListedTeam(item, existing);
        const payload = {
          ...withDeleteSentinels(item.data, item.deleteFields),
          updatedAt: now,
        };
        transaction.update(ref, payload);
        const client = applyClientMutationForAudit(existing, ref.id, item.data, item.deleteFields);
        // 이름·팀·활성 상태가 바뀌면 검색 결과도 함께 바뀌어야 한다.
        queueClientDirectoryUpdate(transaction, db, ref.id, client, now);
        if (existing?.name !== client.name) {
          queueReportSourceBumps(transaction, db, "clientNames", ["all"], now);
        }
        // 지운 대상자를 다시 켜는 저장은 복구로 남긴다(설계 D4-04) — 활성은 `=== true` 하나라 필드 없는 옛 문서를 켜는 것도 복구다.
        const restored = existing?.isActive !== true && client.isActive === true;
        transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
          action: restored ? "client.restore" : "client.update",
          actor: editor,
          client,
          timestamp: now,
        }));
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/clients");
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    if (editor.role !== "admin") throw new Error("admin-required");
    const body = await readJsonBody(request);
    const hard = body?.mode === "hard";
    const ids = parseIdBatch(body, "invalid-client-batch", isValidFirestoreDocumentId);
    if (new Set(ids).size !== ids.length) throw new Error("invalid-client-batch");

    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("clients").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("client-not-found");

      if (hard) {
        // 완전 삭제는 이력(근무/할일/패턴)이 전혀 없을 때만 허용한다.
        // 모든 읽기를 쓰기보다 먼저 수행해야 하므로 참조 검사를 선행한다.
        for (const id of ids) {
          const [schedules, todos, patterns] = await Promise.all([
            transaction.get(db.collection("schedules").where("clientId", "==", id).limit(1)),
            transaction.get(db.collection("todos").where("clientId", "==", id).limit(1)),
            transaction.get(db.collection("patterns").where("clientId", "==", id).limit(1)),
          ]);
          if (!schedules.empty || !todos.empty || !patterns.empty) {
            throw new Error("client-has-records");
          }
        }
        // 남은 캐시·게이트·신호도 함께 지운다 — 원본이 사라지면 아무도 지우지 않는다(설계 D8-06).
        const purgeRefs = await readClientCachePurgeRefs(transaction, db, ids);
        purgeRefs.forEach((ref) => transaction.delete(ref));
        snaps.forEach((snap, index) => {
          transaction.delete(refs[index]);
          queueClientDirectoryUpdate(transaction, db, snap.id, null, now);
          transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
            action: "client.hardDelete",
            actor: editor,
            client: mapClientDoc(snap),
            timestamp: now,
          }));
        });
        return;
      }

      // 기본: soft-delete(비활성화) — 이력 보존
      snaps.forEach((snap, index) => {
        const client = { ...mapClientDoc(snap), isActive: false };
        transaction.update(refs[index], { isActive: false, updatedAt: now });
        queueClientDirectoryUpdate(transaction, db, snap.id, client, now);
        transaction.set(db.collection("auditLogs").doc(), buildClientAuditLog({
          action: "client.delete",
          actor: editor,
          client,
          timestamp: now,
        }));
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
