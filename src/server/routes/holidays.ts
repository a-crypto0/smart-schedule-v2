// src/server/routes/holidays.ts
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildHolidayApiKeyAuditLog, buildHolidayAuditLog } from "@/domain/audit/auditLog";
import { queueReportSourceBumps, yearKeysFromDates } from "@/server/cache/reportCache";
import { FieldValue, type Firestore, type Transaction, type WriteBatch } from "@/server/firebase/firestore";
import { HOLIDAY_INDEX_COLLECTION, holidayIndexYearIdOfDate } from "@/domain/shared/holidayIndex";
import { isValidDateString } from "@/domain/schedule/scheduleMutation";
import type { Holiday } from "@/types";
import { isValidFreeText, MAX_NAME_LENGTH } from "@/domain/shared/inputLimits";
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";

export const runtime = "nodejs";

type HolidayInput = Holiday;

function validateHolidayInput(value: unknown): HolidayInput {
  const item = value as Partial<HolidayInput>;
  if (
    !item ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    !isValidFreeText(item.name, MAX_NAME_LENGTH) ||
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

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req.headers.get("authorization"));
  } catch {
    return apiError("admin-required", 403);
  }

  const { searchParams } = new URL(req.url);
  const year = searchParams.get("year");
  const month = searchParams.get("month");
  if (!year || !month) {
    return apiError("Missing params", 400);
  }
  const apiConfig = await getAdminDb().collection("settings").doc("apiConfig").get();
  const apiKey = apiConfig.data()?.holidayApiKey;
  if (typeof apiKey !== "string" || apiKey.length === 0) {
    return apiError("Missing API key", 400);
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
    return apiError("API fetch failed", 502);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { holidayApiKey } = await readJsonBody(request);
    if (typeof holidayApiKey !== "string" || holidayApiKey.length > 512) {
      throw new Error("invalid-holiday-api-key");
    }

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
    return apiErrorResponse(error);
  }
}

/**
 * 연 단위 공휴일 색인(`holidayIndex/{YYYY}`)을 **원본 쓰기와 같은 batch/transaction**에서 갱신한다.
 *
 * 달력이 공휴일을 낱개로 읽던 것을 연 1건으로 접기 위한 파생 문서다(사용자 전원이 매 세션
 * 읽는 데이터라 낭비가 인원수만큼 곱해졌다). 원본과 한 커밋에 묶여 있어 따로 어긋나지 않는다.
 *
 * `set(..., { merge: true })`라 문서를 미리 읽지 않아도 되고 없으면 만들어진다 —
 * 삭제도 맵 필드에 `FieldValue.delete()`를 병합해 처리한다.
 *
 * ⚠️ **여기서 `complete` 표시를 쓰면 안 된다.** merge는 문서가 없으면 만들기 때문에,
 * 여기서 표시까지 찍으면 "공휴일 1건만 담긴 조각"이 전체로 위장된다. 표시는 원본 전체를
 * 읽는 `rebuildDerivedDocs`만 찍고, 읽는 쪽은 표시가 없으면 원본으로 폴백한다.
 */
function queueHolidayIndexUpdates(
  writer: Transaction | WriteBatch,
  db: Firestore,
  entries: Array<{ date: string; name: string | null }>,
  now: string,
): void {
  const byYear = new Map<string, Record<string, unknown>>();
  for (const entry of entries) {
    const year = holidayIndexYearIdOfDate(entry.date);
    const dates = byYear.get(year) ?? {};
    dates[entry.date] = entry.name === null ? FieldValue.delete() : entry.name;
    byYear.set(year, dates);
  }
  for (const [year, dates] of byYear) {
    (writer as WriteBatch).set(
      db.collection(HOLIDAY_INDEX_COLLECTION).doc(year),
      { dates, updatedAt: now },
      { merge: true },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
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
    queueHolidayIndexUpdates(batch, db, items.map((holiday) => ({ date: holiday.date, name: holiday.name })), now);
    queueReportSourceBumps(batch, db, "holidays", yearKeysFromDates(items.map((holiday) => holiday.date)), now);
    await batch.commit();

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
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
      queueHolidayIndexUpdates(transaction, db, ids.map((date) => ({ date, name: null })), now);
      queueReportSourceBumps(transaction, db, "holidays", yearKeysFromDates(ids), now);
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
