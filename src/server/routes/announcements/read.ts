// src/server/routes/announcements/read.ts
// 공지 확인 시각 갱신 — 이후 새 공지만 "안 읽음"으로 표시된다(간단한 seen 마커).
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { COLLECTIONS } from "@/constants";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireActiveUser(request.headers.get("authorization"));
    const db = getAdminDb();
    const now = new Date().toISOString();
    await db.collection(COLLECTIONS.USERS).doc(actor.uid).set({ announcementsReadAt: now }, { merge: true });
    return NextResponse.json({ success: true, readAt: now });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
