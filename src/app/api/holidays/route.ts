// src/app/api/holidays/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildHolidayApiKeyAuditLog, buildHolidayAuditLog } from "@/utils/auditLog";
import { bumpReportSources, yearKeysFromDates } from "@/lib/reportCache";
import { isValidDateString } from "@/utils/scheduleMutation";
import type { Holiday } from "@/types";

export const runtime = "nodejs";

type HolidayInput = Holiday;

function validateHolidayInput(value: unknown): HolidayInput {
  const item = value as Partial<HolidayInput>;
  if (
    !item ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    typeof item.name !== "string" ||
    item.name.trim().length === 0 ||
    (item.isManual !== undefined && typeof item.isManual !== "boolean")
  ) {
    throw new Error("invalid-holiday-input");
  }
  return {
    date: item.date,
    name: item.name.trim(),
    ...(item.isManual && { isManual: true }),
  };
}

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "admin-required" || message === "active-user-required") return 403;
  if (message === "holiday-not-found") return 404;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req.headers.get("authorization"));
  } catch {
    return NextResponse.json({ error: "admin-required" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const year = searchParams.get("year");
  const month = searchParams.get("month");
  if (!year || !month) {
    return NextResponse.json({ error: "Missing params" }, { status: 400 });
  }
  const apiConfig = await getAdminDb().collection("settings").doc("apiConfig").get();
  const apiKey = apiConfig.data()?.holidayApiKey;
  if (typeof apiKey !== "string" || apiKey.length === 0) {
    return NextResponse.json({ error: "Missing API key" }, { status: 400 });
  }

  const url = new URL("https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getHoliDeInfo");
  url.searchParams.set("serviceKey", decodeURIComponent(apiKey));
  url.searchParams.set("solYear", year);
  url.searchParams.set("solMonth", month.padStart(2, "0"));
  url.searchParams.set("_type", "json");
  url.searchParams.set("numOfRows", "50");

  try {
    const res = await fetch(url.toString());
    const json = await res.json();
    const body = json?.response?.body;
    if (!body?.items || body.items === "") {
      return NextResponse.json([]);
    }
    const raw = body.items.item;
    const items = Array.isArray(raw) ? raw : [raw];
    const holidays = items
      .filter((item: { isHoliday: string; locdate: number; dateName: string }) => item.isHoliday === "Y")
      .map((item: { locdate: number; dateName: string }) => {
        const d = String(item.locdate);
        const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
        return { date, name: item.dateName };
      });
    return NextResponse.json(holidays);
  } catch {
    return NextResponse.json({ error: "API fetch failed" }, { status: 502 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { holidayApiKey } = await request.json();
    if (typeof holidayApiKey !== "string") throw new Error("invalid-holiday-api-key");

    const db = getAdminDb();
    const now = new Date().toISOString();
    const batch = db.batch();
    batch.set(db.collection("settings").doc("apiConfig"), { holidayApiKey: holidayApiKey.trim() });
    batch.set(db.collection("auditLogs").doc(), buildHolidayApiKeyAuditLog({
      actor: { ...actor, role: "admin" },
      timestamp: now,
    }));
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await request.json();
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 200) throw new Error("invalid-holiday-batch");
    const items: HolidayInput[] = rawItems.map(validateHolidayInput);

    const db = getAdminDb();
    const now = new Date().toISOString();
    const batch = db.batch();
    items.forEach((holiday) => {
      batch.set(db.collection("holidays").doc(holiday.date), {
        name: holiday.name,
        ...(holiday.isManual && { isManual: true }),
      });
      batch.set(db.collection("auditLogs").doc(), buildHolidayAuditLog({
        action: "holiday.upsert",
        actor: { ...actor, role: "admin" },
        holiday,
        timestamp: now,
      }));
    });
    await batch.commit();

    try {
      await bumpReportSources(db, "holidays", yearKeysFromDates(items.map((holiday) => holiday.date)));
    } catch (bumpError) {
      console.error("reportSources bump (holidays POST) failed:", bumpError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await request.json();
    const rawIds: unknown[] = Array.isArray(body.ids) ? body.ids : [];
    const ids = rawIds.filter((id): id is string => typeof id === "string");
    if (ids.length !== rawIds.length || ids.length === 0 || ids.length > 200 || ids.some((id) => !isValidDateString(id))) {
      throw new Error("invalid-holiday-batch");
    }

    const db = getAdminDb();
    const now = new Date().toISOString();
    await db.runTransaction(async (transaction) => {
      const refs = ids.map((id) => db.collection("holidays").doc(id));
      const snaps = await transaction.getAll(...refs);
      if (snaps.some((snap) => !snap.exists)) throw new Error("holiday-not-found");
      snaps.forEach((snap, index) => {
        const holiday = { date: snap.id, ...snap.data() } as Holiday;
        transaction.delete(refs[index]);
        transaction.set(db.collection("auditLogs").doc(), buildHolidayAuditLog({
          action: "holiday.delete",
          actor: { ...actor, role: "admin" },
          holiday,
          timestamp: now,
        }));
      });
    });

    try {
      await bumpReportSources(db, "holidays", yearKeysFromDates(ids));
    } catch (bumpError) {
      console.error("reportSources bump (holidays DELETE) failed:", bumpError);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
