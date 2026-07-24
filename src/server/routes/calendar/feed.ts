// src/server/routes/calendar/feed.ts
// 사회복지사 할일 ICS 피드(무인증 — URL의 비밀 토큰이 인증). 근무(schedules)는 제외.
// 담당 대상자 할일 + 센터 공통 할일을 지난달~다음 2개월 범위로 내보낸다.
import { NextRequest, NextResponse } from "next/server";
import type { QueryDocumentSnapshot, QuerySnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/server/firebase/admin";
import { hasRole } from "@/domain/access/roles";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { kstDateOf } from "@/domain/notifications/reminderDispatch";
import { buildTodoIcs, type IcsTodo } from "@/domain/notifications/ics";
import type { AppUser } from "@/types";
import { COLLECTIONS } from "@/constants";

export const runtime = "nodejs";

const IN_QUERY_CHUNK = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function addMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!token || token.length < 16) {
    return new NextResponse("Not found", { status: 404 });
  }

  const db = getAdminDb();
  const userSnap = await db.collection(COLLECTIONS.USERS).where("calendarFeedToken", "==", token).limit(1).get();
  if (userSnap.empty) return new NextResponse("Not found", { status: 404 });

  const userDoc = userSnap.docs[0];
  const user = { uid: userDoc.id, ...userDoc.data() } as AppUser;
  // 사회복지사 전용 + 비활성 계정은 피드 중단.
  if (!user.isActive || !hasRole(user, "staff")) return new NextResponse("Not found", { status: 404 });

  // 범위: 지난달 1일 ~ 다음 2개월 말일(KST 오늘 기준).
  const [y, m] = kstDateOf(Date.now()).split("-").map(Number);
  const prev = addMonth(y, m, -1);
  const next = addMonth(y, m, 2);
  const from = getMonthRange(prev.year, prev.month).from;
  const to = getMonthRange(next.year, next.month).to;

  // 담당 대상자 조회 → 할일 조회(대상자별 + 센터 공통).
  const clientSnap = await db.collection(COLLECTIONS.CLIENTS).where("assignedStaffIds", "array-contains", user.uid).get();
  const clientIds = clientSnap.docs.map((d) => d.id);

  const todos = new Map<string, IcsTodo>();
  const collect = (docs: QueryDocumentSnapshot[]) => {
    docs.forEach((d) => {
      const t = d.data();
      todos.set(d.id, {
        id: d.id,
        date: t.date,
        content: typeof t.content === "string" ? t.content : "",
        clientName: typeof t.clientName === "string" && t.clientName ? t.clientName : undefined,
        startTime: typeof t.startTime === "string" ? t.startTime : undefined,
        endTime: typeof t.endTime === "string" ? t.endTime : undefined,
      });
    });
  };

  const queries: Promise<QuerySnapshot>[] = [];
  for (const ids of chunk(clientIds, IN_QUERY_CHUNK)) {
    queries.push(
      db.collection(COLLECTIONS.TODOS).where("clientId", "in", ids).where("date", ">=", from).where("date", "<=", to).get(),
    );
  }
  // 센터 공통(clientId == null) 할일.
  queries.push(
    db.collection(COLLECTIONS.TODOS).where("clientId", "==", null).where("date", ">=", from).where("date", "<=", to).get(),
  );

  const snaps = await Promise.all(queries);
  snaps.forEach((snap) => collect(snap.docs));

  const ics = buildTodoIcs([...todos.values()], { calendarName: `할 일 (${user.name})`, nowMs: Date.now() });

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="todos.ics"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
