// src/server/routes/calendar/feed-token.ts
// 캘린더 구독(ICS) 개인 비밀 토큰 발급/재발급. 사회복지사(staff) 전용.
// 재발급하면 이전 URL은 즉시 무효화된다(토큰 교체).
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { hasRole } from "@/domain/access/roles";
import { COLLECTIONS } from "@/constants";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireActiveUser(request.headers.get("authorization"));
    // 캘린더 연동은 사회복지사만(할일 담당 범위 기준). 겸직으로 staff를 가진 계정도 허용.
    if (!hasRole(actor, "staff")) throw new Error("staff-required");
    const token = randomBytes(24).toString("hex");
    await getAdminDb().collection(COLLECTIONS.USERS).doc(actor.uid).set({ calendarFeedToken: token }, { merge: true });
    return NextResponse.json({ success: true, token });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/** 연동 해제 — 토큰 제거로 기존 구독 URL을 무효화한다. */
export async function DELETE(request: NextRequest) {
  try {
    const actor = await requireActiveUser(request.headers.get("authorization"));
    const { FieldValue } = await import("firebase-admin/firestore");
    await getAdminDb().collection(COLLECTIONS.USERS).doc(actor.uid).update({ calendarFeedToken: FieldValue.delete() });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
