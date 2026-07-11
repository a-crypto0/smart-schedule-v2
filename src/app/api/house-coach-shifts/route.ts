import { NextRequest, NextResponse } from "next/server";
import { type DocumentData } from "firebase-admin/firestore";
import { getAdminDb, requireScheduleEditor } from "@/lib/firebase-admin";
import { buildHouseCoachShiftAuditLog } from "@/domain/audit/auditLog";
import { bumpReportSources, monthKeysFromDates } from "@/lib/reportCache";
import { consumeMutationRateLimit } from "@/lib/mutationRateLimit";
import { checkWorkerOverlap, type TimeSlot } from "@/domain/schedule/overlap";
import { hasRole } from "@/domain/access/roles";
import { isValidDateString, isValidFirestoreDocumentId, isValidTimeString } from "@/domain/schedule/scheduleMutation";
import type { HouseCoachDayType, HouseCoachShift } from "@/types";
import { apiErrorStatus } from "@/domain/shared/apiErrorStatus";

export const runtime = "nodejs";

type HouseCoachShiftInput = Pick<HouseCoachShift,
  "coachId" | "date" | "startTime" | "endTime" | "isOvernightEnd" | "note"
> & {
  id?: string;
  dayType?: HouseCoachDayType;
  shiftCode?: string;
  breakMinutes?: number;
  nightBreakMinutes?: number;
  educationMinutes?: number;
};

const DAY_TYPES = new Set<HouseCoachDayType>(["work", "weeklyRest", "annualLeave", "education"]);

function shiftDate(date: string, amount: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function dayTypeOf(item: { dayType?: HouseCoachDayType }): HouseCoachDayType {
  return item.dayType ?? "work";
}

function validateShiftInput(value: unknown): HouseCoachShiftInput {
  const item = value as Partial<HouseCoachShiftInput>;
  if (
    !item ||
    typeof item.coachId !== "string" ||
    !isValidFirestoreDocumentId(item.coachId) ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    typeof item.note !== "string" ||
    (item.id !== undefined && (typeof item.id !== "string" || !isValidFirestoreDocumentId(item.id))) ||
    (item.dayType !== undefined && !DAY_TYPES.has(item.dayType))
  ) {
    throw new Error("invalid-house-coach-shift-input");
  }

  const dayType = dayTypeOf(item);
  const base = {
    ...(typeof item.id === "string" && { id: item.id }),
    coachId: item.coachId,
    date: item.date,
    note: item.note,
  };

  // 마커(주휴/연차/교육·회의)는 시간이 없는 하루 단위 기록.
  // orderBy(startTime) 쿼리에서 빠지지 않도록 시간을 00:00으로 고정 저장한다.
  if (dayType !== "work") {
    if (dayType === "education") {
      if (
        typeof item.educationMinutes !== "number" ||
        !Number.isFinite(item.educationMinutes) ||
        item.educationMinutes <= 0 ||
        item.educationMinutes > 24 * 60
      ) {
        throw new Error("invalid-house-coach-shift-input");
      }
    } else if (item.educationMinutes !== undefined) {
      throw new Error("invalid-house-coach-shift-input");
    }
    return {
      ...base,
      dayType,
      startTime: "00:00",
      endTime: "00:00",
      isOvernightEnd: false,
      ...(dayType === "education" && { educationMinutes: Math.round(item.educationMinutes as number) }),
    };
  }

  if (
    typeof item.startTime !== "string" ||
    !isValidTimeString(item.startTime) ||
    typeof item.endTime !== "string" ||
    !isValidTimeString(item.endTime) ||
    typeof item.isOvernightEnd !== "boolean" ||
    (item.shiftCode !== undefined && (typeof item.shiftCode !== "string" || item.shiftCode.length === 0 || item.shiftCode.length > 20)) ||
    (item.breakMinutes !== undefined && (typeof item.breakMinutes !== "number" || item.breakMinutes < 0 || item.breakMinutes > 24 * 60)) ||
    (item.nightBreakMinutes !== undefined && (
      typeof item.nightBreakMinutes !== "number" ||
      item.nightBreakMinutes < 0 ||
      item.nightBreakMinutes > (item.breakMinutes ?? 0)
    ))
  ) {
    throw new Error("invalid-house-coach-shift-input");
  }
  if (!item.isOvernightEnd && item.startTime >= item.endTime) throw new Error("invalid-time-range");
  return {
    ...base,
    startTime: item.startTime,
    endTime: item.endTime,
    isOvernightEnd: item.isOvernightEnd,
    ...(typeof item.shiftCode === "string" && { shiftCode: item.shiftCode }),
    ...(typeof item.breakMinutes === "number" && { breakMinutes: item.breakMinutes }),
    ...(typeof item.nightBreakMinutes === "number" && { nightBreakMinutes: item.nightBreakMinutes }),
  };
}

function mapShiftDoc(doc: { id: string; data(): DocumentData | undefined }): HouseCoachShift {
  return { id: doc.id, ...doc.data() } as HouseCoachShift;
}

/** 근무가 실제로 점유하는 달력일. schedules 라우트의 occupiedDates와 동일 의미. */
function occupiedDates(item: { date: string; isOvernightEnd?: boolean }): string[] {
  return item.isOvernightEnd ? [item.date, shiftDate(item.date, 1)] : [item.date];
}

export async function POST(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) throw new Error("invalid-house-coach-shift-batch");
    const items: HouseCoachShiftInput[] = rawItems.map(validateShiftInput);
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    await db.runTransaction(async (transaction) => {
      const updateRefs = items
        .filter((item): item is HouseCoachShiftInput & { id: string } => Boolean(item.id))
        .map((item) => db.collection("houseCoachShifts").doc(item.id));
      const updateSnaps = updateRefs.length ? await transaction.getAll(...updateRefs) : [];
      if (updateSnaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      const existingById = new Map(updateSnaps.map((snap) => [snap.id, mapShiftDoc(snap)]));

      const coachRefs = [...new Set(items.map((item) => item.coachId))]
        .map((id) => db.collection("users").doc(id));
      const coachSnaps = coachRefs.length ? await transaction.getAll(...coachRefs) : [];
      const coaches = new Map(coachSnaps
        .filter((snap) => snap.exists)
        .map((snap) => [snap.id, snap.data()]));

      // schedules 라우트와 같은 date-* 락을 읽어 두 컬렉션의 동시 쓰기를 직렬화한다.
      // (겸직 이중배정 검사는 상대 컬렉션 쿼리에 의존하므로, 공유 락 없이는 동시
      // 커밋되는 신규 문서를 서로 볼 수 없는 레이스 창이 생긴다.)
      const lockIds = new Set<string>();
      [...items, ...existingById.values()].forEach((item) => {
        occupiedDates(item).forEach((date) => lockIds.add(`date-${date}`));
      });
      const lockRefs = [...lockIds].map((id) => db.collection("scheduleMutationLocks").doc(id));
      if (lockRefs.length) await transaction.getAll(...lockRefs);

      // 전날 시작한 야간 근무가 오늘로 이어질 수 있으므로 조회 범위는 항상 ±1일로 넓힌다.
      const allDates = [...items, ...existingById.values()].map((item) => item.date).sort();
      const from = shiftDate(allDates[0], -1);
      const to = shiftDate(allDates.at(-1)!, 1);
      const conflictSnap = await transaction.get(
        db.collection("houseCoachShifts").where("date", ">=", from).where("date", "<=", to),
      );
      let plannedShifts = conflictSnap.docs.map(mapShiftDoc);

      // 겸직(주거코치 + 지원인력) 이중배정 방지: 같은 사람(coachId == workerId)의
      // 지원인력 근무(schedules)와 시간이 겹치는지 교차 검사한다.
      const scheduleSnap = await transaction.get(
        db.collection("schedules").where("date", ">=", from).where("date", "<=", to),
      );
      const scheduleSlots: TimeSlot[] = scheduleSnap.docs.map((doc) => {
        const data = doc.data();
        return {
          date: data.date,
          startTime: data.startTime,
          endTime: data.endTime,
          isOvernightEnd: data.isOvernightEnd ?? false,
          workerId: data.workerId,
          clientId: data.clientId,
          id: `schedule:${doc.id}`,
        };
      });

      for (const item of items) {
        const existing = item.id ? existingById.get(item.id) : undefined;
        const coach = coaches.get(item.coachId);
        if (!coach || !hasRole(coach, "coach") || !coach.isActive) throw new Error("invalid-coach");

        plannedShifts = plannedShifts.filter((shift) => shift.id !== item.id);
        const dayType = dayTypeOf(item);

        // 같은 코치·같은 날의 하루 유형 충돌: 마커는 1건만, 주휴/연차 날에는 근무 시작 불가.
        // (교육·회의는 같은 날 근무와 공존 가능 — 근무 전 교육 등)
        const sameDay = plannedShifts.filter(
          (shift) => shift.coachId === item.coachId && shift.date === item.date,
        );
        const conflicts = dayType === "work"
          ? sameDay.some((shift) => {
            const type = dayTypeOf(shift);
            return type === "weeklyRest" || type === "annualLeave";
          })
          : sameDay.some((shift) => {
            const type = dayTypeOf(shift);
            if (type !== "work") return true; // 마커 중복
            return dayType === "weeklyRest" || dayType === "annualLeave"; // 근무일에 주휴/연차 지정
          });
        if (conflicts) throw new Error("house-coach-day-conflict");

        // 시간 겹침 검사는 실제 근무만 대상 — 마커는 시간이 없다.
        if (dayType === "work") {
          const newSlot = {
            id: item.id,
            date: item.date,
            startTime: item.startTime,
            endTime: item.endTime,
            isOvernightEnd: item.isOvernightEnd,
            workerId: item.coachId,
            clientId: "house-coach",
          };
          const existingSlots = plannedShifts
            .filter((shift) => dayTypeOf(shift) === "work")
            .map((shift) => ({
              id: shift.id,
              date: shift.date,
              startTime: shift.startTime,
              endTime: shift.endTime,
              isOvernightEnd: shift.isOvernightEnd,
              workerId: shift.coachId,
              clientId: "house-coach",
            }));
          if (checkWorkerOverlap(newSlot, [...existingSlots, ...scheduleSlots]).hasOverlap) {
            throw new Error("house-coach-shift-overlap");
          }
        }

        const ref = item.id ? db.collection("houseCoachShifts").doc(item.id) : db.collection("houseCoachShifts").doc();
        const data = {
          coachId: item.coachId,
          coachName: coach.name,
          date: item.date,
          ...(dayType !== "work" && { dayType }),
          startTime: item.startTime,
          endTime: item.endTime,
          isOvernightEnd: item.isOvernightEnd,
          ...(typeof item.shiftCode === "string" && { shiftCode: item.shiftCode }),
          ...(typeof item.breakMinutes === "number" && { breakMinutes: item.breakMinutes }),
          ...(typeof item.nightBreakMinutes === "number" && { nightBreakMinutes: item.nightBreakMinutes }),
          ...(typeof item.educationMinutes === "number" && { educationMinutes: item.educationMinutes }),
          note: item.note,
          createdBy: existing?.createdBy ?? editor.uid,
          updatedBy: editor.uid,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        transaction.set(ref, data);
        const plannedShift = { id: ref.id, ...data };
        plannedShifts.push(plannedShift);
        transaction.set(db.collection("auditLogs").doc(), buildHouseCoachShiftAuditLog({
          action: existing ? "houseCoachShift.update" : "houseCoachShift.create",
          actor: editor,
          shift: plannedShift,
          timestamp: now,
        }));
      }

      // 락 문서는 읽기+삭제로만 쓰여 경쟁 트랜잭션을 재시도시키고, 누적을 방지한다.
      lockRefs.forEach((ref) => transaction.delete(ref));
    });

    try {
      await bumpReportSources(db, "houseCoachShifts", monthKeysFromDates(items.map((item) => item.date)));
    } catch (bumpError) {
      console.error("reportSources bump (houseCoachShifts POST) failed:", bumpError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: apiErrorStatus(message) });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const editor = await requireScheduleEditor(request.headers.get("authorization"));
    const body = await request.json();
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.length === 0 || ids.length > 200 || ids.some((id) => !isValidFirestoreDocumentId(id))) {
      throw new Error("invalid-house-coach-shift-batch");
    }
    const db = getAdminDb();
    const now = new Date().toISOString();
    await consumeMutationRateLimit(db, editor.uid, now);

    const deletedDates: string[] = [];
    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("houseCoachShifts").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("house-coach-shift-not-found");
      deletedDates.splice(0, deletedDates.length, ...snaps.map((snap) => mapShiftDoc(snap).date));
      snaps.forEach((snap, index) => {
        const shift = mapShiftDoc(snap);
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildHouseCoachShiftAuditLog({
          action: "houseCoachShift.delete",
          actor: editor,
          shift,
          timestamp: now,
        }));
      });
    });

    try {
      await bumpReportSources(db, "houseCoachShifts", monthKeysFromDates(deletedDates));
    } catch (bumpError) {
      console.error("reportSources bump (houseCoachShifts DELETE) failed:", bumpError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: apiErrorStatus(message) });
  }
}
