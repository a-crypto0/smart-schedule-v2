import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { COLLECTIONS } from "@/constants";
import type { StaffAttendance } from "@/types";

export type StaffAttendanceInput = Pick<
  StaffAttendance,
  "staffId" | "staffName" | "date" | "type" | "note"
>;

export function subscribeStaffAttendanceByYear(
  year: number,
  cb: (records: StaffAttendance[]) => void,
): Unsubscribe {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const q = query(
    collection(db, COLLECTIONS.STAFF_ATTENDANCE),
    where("date", ">=", from),
    where("date", "<=", to),
    orderBy("date", "desc"),
  );
  return onSnapshot(q,
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as StaffAttendance))),
    (err) => console.error("subscribeStaffAttendanceByYear:", err),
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

export async function saveStaffAttendanceBatch(
  items: Array<StaffAttendanceInput & { id?: string }>,
): Promise<void> {
  const token = await getRequiredIdToken();
  for (let i = 0; i < items.length; i += 200) {
    const response = await fetch("/api/staff-attendance", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ items: items.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to save staff attendance");
    }
  }
}

export async function deleteStaffAttendanceBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const token = await getRequiredIdToken();
  for (let i = 0; i < ids.length; i += 200) {
    const response = await fetch("/api/staff-attendance", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ ids: ids.slice(i, i + 200) }),
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Failed to delete staff attendance");
    }
  }
}

async function getRequiredIdToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error("User not authenticated");
  return currentUser.getIdToken();
}
