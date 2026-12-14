// src/services/staff-attendance.service.ts
import {
  collection,
  doc,
  getDoc,
  query,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { listenMetered } from "./read-meter";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { notifySubscriptionError } from "@/utils/subscriptionError";
import type { StaffAttendance, StaffLeaveEntitlements } from "@/types";
import { apiSend, sendBatched } from "./api-client";

type StaffAttendanceInput = Pick<
  StaffAttendance,
  "staffId" | "staffName" | "date" | "type" | "note"
>;

/**
 * 선택한 직원 한 명의 근태 기록만 구독한다(staffId 동등 + date 범위 → 복합 인덱스
 * `staffAttendance (staffId, date)`, firestore.indexes.json).
 * 직원과 연도 범위를 서버 쿼리에 함께 적용해 불필요한 문서 읽기를 피한다.
 * 근태 패널은 항상 한 명만 표시하므로 전체 직원 구독 대신 이 범위 구독을 사용한다.
 */
export function subscribeStaffAttendanceForStaff(
  staffId: string,
  year: number,
  cb: (records: StaffAttendance[]) => void,
): Unsubscribe {
  if (!staffId) {
    cb([]);
    return () => {};
  }
  const q = query(
    collection(db, COLLECTIONS.STAFF_ATTENDANCE),
    where("staffId", "==", staffId),
    where("date", ">=", `${year}-01-01`),
    where("date", "<=", `${year}-12-31`),
  );
  return listenMetered("staffAttendance.year", q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as StaffAttendance))),
    (err) => notifySubscriptionError("subscribeStaffAttendanceForStaff", err),
  );
}

export async function saveStaffAttendance(
  data: StaffAttendanceInput,
  id?: string,
): Promise<void> {
  await saveStaffAttendanceBatch([{ ...data, ...(id && { id }) }]);
}

export async function deleteStaffAttendance(id: string): Promise<void> {
  await deleteStaffAttendanceBatch([id]);
}

async function saveStaffAttendanceBatch(
  items: Array<StaffAttendanceInput & { id?: string }>,
): Promise<void> {
  await sendBatched("/api/staff-attendance", items, { method: "POST", key: "items", fallback: "Failed to save staff attendance" });
}

/** 직원별 연차 부여일수 구독 — settings/staffLeaveEntitlements (admin 전용 읽기) */
export function subscribeStaffLeaveEntitlements(
  cb: (entitlements: Record<string, number>) => void,
): Unsubscribe {
  const ref = doc(db, COLLECTIONS.SETTINGS, "staffLeaveEntitlements");
  return listenMetered("staffLeaveEntitlements", ref,
    (snap) => {
      const data = snap.data() as Partial<StaffLeaveEntitlements> | undefined;
      cb(data?.entitlements ?? {});
    },
    (err) => console.error("subscribeStaffLeaveEntitlements:", err),
  );
}

/** 직원별 연차 부여일수 한 번 읽기 — 계정 사용 중지 확인 창이 남은 값을 알린다(설계 D4-02 ③, 읽기 1). */
export async function fetchStaffLeaveEntitlements(): Promise<Record<string, number>> {
  const snap = await getDoc(doc(db, COLLECTIONS.SETTINGS, "staffLeaveEntitlements"));
  return (snap.data() as Partial<StaffLeaveEntitlements> | undefined)?.entitlements ?? {};
}

/** 직원별 연차 부여일수 저장 — 화면 임시값이 아니라 서버에 영구 기록 */
export async function saveStaffLeaveEntitlement(staffId: string, days: number): Promise<void> {
  await apiSend("/api/staff-attendance", { method: "PUT", json: { staffId, days }, fallback: "Failed to save leave entitlement" });
}

/** 그 직원의 연차 부여일수를 비운다(키 삭제) — 사용 중지 직원도 된다(설계 D4-02 ③). */
export async function clearStaffLeaveEntitlement(staffId: string): Promise<void> {
  await apiSend("/api/staff-attendance", { method: "PUT", json: { staffId, days: null }, fallback: "연차 부여일수를 비우지 못했습니다." });
}

async function deleteStaffAttendanceBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await sendBatched("/api/staff-attendance", ids, { method: "DELETE", key: "ids", fallback: "Failed to delete staff attendance" });
}
