// src/server/routes/staff-attendance.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { FieldValue, type DocumentData, type Transaction } from "@/server/firebase/firestore";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildStaffAttendanceAuditLog, buildStaffLeaveEntitlementAuditLog } from "@/domain/audit/auditLog";
import { hasAnyRole } from "@/domain/access/roles";
import { isValidDateString } from "@/domain/schedule/scheduleMutation";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import type { StaffAttendance, StaffAttendanceType } from "@/types";
import { isValidFreeText, MAX_NAME_LENGTH } from "@/domain/shared/inputLimits";
import { parseIdBatch } from "@/server/http/requestParams";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { isStaffAttendanceType } from "@/domain/payroll/staffAttendance";
import { meterRoute } from "@/server/firebase/readMeter";

type StaffAttendanceInput = Pick<StaffAttendance, "staffId" | "staffName" | "date" | "type" | "note"> & {
  id?: string;
};

function validateStaffAttendanceInput(value: unknown): StaffAttendanceInput {
  const item = value as Partial<StaffAttendanceInput>;
  if (
    !item ||
    typeof item.staffId !== "string" ||
    !isValidFirestoreDocumentId(item.staffId) ||
    !isValidFreeText(item.staffName, MAX_NAME_LENGTH) ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    typeof item.type !== "string" ||
    !isStaffAttendanceType(item.type) ||
    !isValidFreeText(item.note) ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id)))
  ) {
    throw new Error("invalid-staff-attendance-input");
  }
  return {
    ...(typeof item.id === "string" && { id: item.id }),
    staffId: item.staffId,
    staffName: item.staffName,
    date: item.date,
    type: item.type as StaffAttendanceType,
    note: item.note.trim(),
  };
}

function mapAttendanceDoc(doc: { id: string; data(): DocumentData | undefined }): StaffAttendance {
  return { id: doc.id, ...doc.data() } as StaffAttendance;
}

async function loadStaff(transaction: Transaction, staffIds: Set<string>): Promise<Map<string, DocumentData>> {
  const db = getAdminDb();
  const refs = [...staffIds].map((id) => db.collection("users").doc(id));
  const snaps = refs.length ? await transaction.getAll(...refs) : [];
  return new Map(snaps
    .filter((snap) => snap.exists)
    .map((snap) => [snap.id, snap.data()!]));
}

function assertStaffUser(staff: DocumentData | undefined) {
  if (!staff || staff.isActive !== true || !hasAnyRole(staff, ["admin", "staff"])) {
    throw new Error("invalid-staff");
  }
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/staff-attendance");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_WRITE_BATCH_ITEMS) throw new Error("invalid-staff-attendance-batch");
    const items: StaffAttendanceInput[] = rawItems.map(validateStaffAttendanceInput);
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is StaffAttendanceInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("staffAttendance").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("staff-attendance-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapAttendanceDoc(snap)]));

      const staffIds = new Set<string>();
      items.forEach((item) => staffIds.add(item.staffId));
      const staffById = await loadStaff(transaction, staffIds);

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const staff = staffById.get(item.staffId);
        assertStaffUser(staff);

        const ref = item.id ? db.collection("staffAttendance").doc(item.id) : db.collection("staffAttendance").doc();
        const data = {
          staffId: item.staffId,
          staffName: staff!.name ?? item.staffName,
          date: item.date,
          type: item.type,
          note: item.note,
          createdBy: existing?.createdBy ?? actor.uid,
          updatedBy: actor.uid,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        const attendance = { id: ref.id, ...data };
        transaction.set(ref, data);
        transaction.set(db.collection("auditLogs").doc(), buildStaffAttendanceAuditLog({
          action: existing ? "staffAttendance.update" : "staffAttendance.create",
          actor: { ...actor, role: "admin" },
          attendance,
          timestamp: now,
        }));
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/**
 * 직원별 연차 부여일수 저장 — settings/staffLeaveEntitlements 문서에 { entitlements: { [staffId]: days } }.
 * `days: null`은 그 직원의 키를 지운다(비우기) — 키를 만들지 않으므로 계정 문서만 있으면 된다. 사용 중지·역할을 잃은 직원의 남은 값을
 * 지울 길이 이것뿐이다(설계 D4-02 ③). 넣기는 활성 관리자·사회복지사만이다.
 */
export async function PUT(request: NextRequest) {
  meterRoute("PUT /api/staff-attendance");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const staffId: unknown = body.staffId;
    const days: unknown = body.days;
    if (
      typeof staffId !== "string" ||
      !isValidFirestoreDocumentId(staffId) ||
      (days !== null && (typeof days !== "number" || !Number.isFinite(days) || days < 0 || days > 366))
    ) {
      throw new Error("invalid-staff-entitlement-input");
    }
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const staffSnap = await transaction.get(db.collection("users").doc(staffId));
      if (days === null) {
        if (!staffSnap.exists) throw new Error("invalid-staff");
      } else {
        assertStaffUser(staffSnap.data());
      }
      transaction.set(
        db.collection("settings").doc("staffLeaveEntitlements"),
        { entitlements: { [staffId]: days ?? FieldValue.delete() } },
        { merge: true },
      );
      transaction.set(db.collection("auditLogs").doc(), buildStaffLeaveEntitlementAuditLog({
        actor: { ...actor, role: "admin" },
        staffId,
        days,
        timestamp: now,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/staff-attendance");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const ids = parseIdBatch(body, "invalid-staff-attendance-batch", isValidFirestoreDocumentId);
    const db = getAdminDb();
    const now = new Date().toISOString();

    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("staffAttendance").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("staff-attendance-not-found");
      snaps.forEach((snap, index) => {
        const attendance = mapAttendanceDoc(snap);
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildStaffAttendanceAuditLog({
          action: "staffAttendance.delete",
          actor: { ...actor, role: "admin" },
          attendance,
          timestamp: now,
        }));
      });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
