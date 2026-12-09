// src/services/account-followups.service.ts
// 계정을 끄거나 역할을 바꿀 때 확인 창이 보이는 것(설계 D4-02 · E18) — 내일부터의 근무·주거코치 근무와 담당 대상자 건수(count()만),
// 사용 중지 때 남는 키(상시 근무 불가 시간·연차 부여일수)와 그 비우기. 관리자 전용이다 — 세 조회는 admin rules로 읽는다.
// 근무·담당은 지우지 않는다: 남은 근무는 다른 사람으로 바꿔야 하고(지우면 기록이 사라진다), 담당은 대상자 화면에서 뺀다.
import { collection, getCountFromServer, query, where, type Query } from "firebase/firestore";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { fetchWorkerAvailability, unsetWeeklyAvailability } from "./worker-availability.service";
import { clearStaffLeaveEntitlement, fetchStaffLeaveEntitlements } from "./staff-attendance.service";

export interface AccountFollowUpWants {
  schedules: boolean;
  coachShifts: boolean;
  assignedClients: boolean;
}

/** 센 것만 실린다 — `fromDate`(YYYY-MM-DD, 포함)부터의 근무·주거코치 근무, 활성 담당 대상자. */
export interface AccountFollowUps {
  schedules?: number;
  coachShifts?: number;
  assignedClients?: number;
}

async function countOf(q: Query): Promise<number> {
  return (await getCountFromServer(q)).data().count;
}

export async function countAccountFollowUps(uid: string, fromDate: string, want: AccountFollowUpWants): Promise<AccountFollowUps> {
  // 색인: schedules (workerId, date) · houseCoachShifts (coachId, date) · clients (assignedStaffIds CONTAINS, isActive)
  const [schedules, coachShifts, assignedClients] = await Promise.all([
    want.schedules
      ? countOf(query(collection(db, COLLECTIONS.SCHEDULES), where("workerId", "==", uid), where("date", ">=", fromDate)))
      : undefined,
    want.coachShifts
      ? countOf(query(collection(db, COLLECTIONS.HOUSE_COACH_SHIFTS), where("coachId", "==", uid), where("date", ">=", fromDate)))
      : undefined,
    want.assignedClients
      ? countOf(query(collection(db, COLLECTIONS.CLIENTS), where("assignedStaffIds", "array-contains", uid), where("isActive", "==", true)))
      : undefined,
  ]);
  return {
    ...(schedules !== undefined && { schedules }),
    ...(coachShifts !== undefined && { coachShifts }),
    ...(assignedClients !== undefined && { assignedClients }),
  };
}

/** 사용 중지 때 남는 키 — 상시 근무 불가 시간이 있는가, 연차 부여일수(없으면 null). */
export interface AccountLeftovers {
  weeklyAvailability: boolean;
  leaveEntitlementDays: number | null;
}

/**
 * 아직 켜진 계정의 남은 키를 읽는다(상시 근무 불가: 읽기 1~2 + 인증, 연차: 읽기 1). 근무 불가 응답은 사용 중지 인력의 키를 빼므로
 * **끄기 전에** 읽는다. 월별 근무 불가는 날짜가 있는 기록이라 남긴다(응답에서 빠지고 보존 기간이 지운다 — 설계 D8 거버넌스).
 */
export async function loadAccountLeftovers(
  uid: string,
  want: { availability: boolean; entitlement: boolean },
): Promise<AccountLeftovers> {
  const [weekly, entitlements] = await Promise.all([
    want.availability ? fetchWorkerAvailability().then((snapshot) => snapshot.weeklyByWorker) : undefined,
    want.entitlement ? fetchStaffLeaveEntitlements() : undefined,
  ]);
  return {
    weeklyAvailability: weekly !== undefined && uid in weekly,
    leaveEntitlementDays: entitlements?.[uid] ?? null,
  };
}

/** 고른 키를 비운다 — 둘 다 키 삭제라 다시 불러도 같다. 사용 중지된 계정도 된다(설계 D4-02 ③). */
export async function clearAccountLeftovers(
  uid: string,
  clear: { availability: boolean; entitlement: boolean },
): Promise<void> {
  if (clear.availability) await unsetWeeklyAvailability(uid);
  if (clear.entitlement) await clearStaffLeaveEntitlement(uid);
}
