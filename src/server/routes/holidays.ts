// src/server/routes/holidays.ts
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildHolidayApiKeyAuditLog, buildHolidayAuditLog } from "@/domain/audit/auditLog";
import { queueReportSourceBumps, yearKeysFromDates } from "@/server/cache/reportCache";
import { FieldValue, type Firestore, type MergeSetWriter } from "@/server/firebase/firestore";
import { HOLIDAY_INDEX_COLLECTION, holidayIndexYearIdOfDate } from "@/domain/shared/holidayIndex";
import { isValidDateString } from "@/domain/schedule/scheduleMutation";
import type { Holiday, HolidayApiConfig } from "@/types";
import { isValidFreeText, MAX_NAME_LENGTH } from "@/domain/shared/inputLimits";
import { apiError, apiErrorResponse } from "@/server/http/apiErrorResponse";
import { parseIdBatch } from "@/server/http/requestParams";
import { MAX_WRITE_BATCH_ITEMS } from "@/domain/shared/batchLimits";
import { meterRoute } from "@/server/firebase/readMeter";

type HolidayInput = Holiday;

function validateHolidayInput(value: unknown): HolidayInput {
  const item = value as Partial<HolidayInput>;
  if (
    !item ||
    typeof item.date !== "string" ||
    !isValidDateString(item.date) ||
    !isValidFreeText(item.name, MAX_NAME_LENGTH) ||
    item.name.trim().length === 0 ||
    (item.isManual !== undefined && typeof item.isManual !== "boolean") ||
    (item.isAutoAdded !== undefined && typeof item.isAutoAdded !== "boolean") ||
    (item.isManual === true && item.isAutoAdded === true)
  ) {
    throw new Error("invalid-holiday-input");
  }
  return {
    date: item.date,
    name: item.name.trim(),
    ...(item.isManual && { isManual: true }),
    ...(item.isAutoAdded && { isAutoAdded: true }),
  };
}

export async function GET(req: NextRequest) {
  meterRoute("GET /api/holidays");
  try {
    await requireAdmin(req.headers.get("authorization"));
  } catch (error) {
    // 인증 경계의 코드를 그대로 — 예전에는 전부 403 `admin-required`로 뭉개, 만료·위조 토큰(401 — 이 경로는 폐기 확인을 하지 않는다)과 사용 중지(403
    // `active-user-required`)를 화면이 끝난 세션으로 알아보지 못했고 점검 중(503)도 권한 없음으로 보였다(A3-033).
    return apiErrorResponse(error);
  }

  const { searchParams } = new URL(req.url);
  const year = searchParams.get("year");
  const month = searchParams.get("month");
  if (!year || !month) {
    return apiError("invalid-holiday-period");
  }
  const apiConfig = await getAdminDb().collection("settings").doc("apiConfig").get();
  const apiKey = apiConfig.data()?.holidayApiKey;
  if (typeof apiKey !== "string" || apiKey.length === 0) {
    return apiError("holiday-api-key-missing");
  }

  const url = new URL("https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getHoliDeInfo");
  url.searchParams.set("serviceKey", decodeURIComponent(apiKey));
  url.searchParams.set("solYear", year);
  url.searchParams.set("solMonth", month.padStart(2, "0"));
  url.searchParams.set("_type", "json");
  url.searchParams.set("numOfRows", "50");

  try {
    const res = await fetch(url.toString());
    if (!res.ok) return apiError("holiday-api-failed");
    const json = await res.json();
    // 공공데이터포털은 키 오류·호출 한도 초과도 본문의 resultCode로 알린다. 성공("00")이 아닌데
    // 아래로 흘려보내면 본문이 없어 "그 달 공휴일 없음"([])이 되고, 화면은 그 달을 실패로 셀 수
    // 없어 공휴일이 조용히 빠진 채 저장된다(A4-002). 헤더가 없는 응답은 종전처럼 본문으로 판단한다.
    const resultCode = json?.response?.header?.resultCode;
    if (resultCode !== undefined && !/^0+$/.test(String(resultCode))) {
      return apiError("holiday-api-failed");
    }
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
    return apiError("holiday-api-failed");
  }
}

export async function PUT(request: NextRequest) {
  meterRoute("PUT /api/holidays");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const { holidayApiKey } = await readJsonBody(request);
    // 빈 키는 받지 않는다(B5-027). 화면은 저장된 키를 보여 주지 않으므로 입력칸이 늘 비어 시작한다 — rules가 키 문서를
    // 닫은 뒤의 옛 화면 탭도 입력칸이 빈 채라, 그대로 '저장'을 누르면 저장된 키가 지워졌다.
    if (typeof holidayApiKey !== "string" || holidayApiKey.trim().length === 0 || holidayApiKey.length > 512) {
      throw new Error("invalid-holiday-api-key");
    }

    const db = getAdminDb();
    const now = new Date().toISOString();
    const batch = db.batch();
    batch.set(db.collection("settings").doc("apiConfig"), { holidayApiKey: holidayApiKey.trim() } satisfies HolidayApiConfig);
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
 * `merge: true`라 미리 읽지 않는다 — 삭제도 맵 필드에 `FieldValue.delete()`를 병합한다.
 *
 * ⚠️ 여기서 `complete` 표시를 찍지 않는다 — 정본: `src/server/directory/rebuildDerivedDocs.ts` 머리 주석.
 */
function queueHolidayIndexUpdates(
  writer: MergeSetWriter,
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
    writer.set(
      db.collection(HOLIDAY_INDEX_COLLECTION).doc(year),
      { dates, updatedAt: now },
      { merge: true },
    );
  }
}

/** 저장된 공휴일 문서가 이 항목과 같은가 — 이름·수동·자동 표시를 본다(라우트가 쓰는 필드 전부). */
function isSameStoredHoliday(stored: Record<string, unknown> | undefined, holiday: HolidayInput): boolean {
  return stored !== undefined
    && stored.name === holiday.name
    && (stored.isManual === true) === (holiday.isManual === true)
    && (stored.isAutoAdded === true) === (holiday.isAutoAdded === true);
}

/**
 * 받은 항목을 쓸 것·새로 생기는 것·수동이라 둔 것으로 나눈다.
 * 사람이 넣은 날(`isManual`)은 사람만 바꾼다(설계 D4-06) — 수동 표시 없는 항목(불러오기)은 그 날을 덮지 않는다.
 * 옛 불러오기가 수동으로 적은 근로자의날도 수동으로 남는다(지우고 다시 불러오면 자동 표시가 된다).
 */
function planHolidayWrites(items: HolidayInput[], stored: Array<Record<string, unknown> | undefined>) {
  const toWrite: HolidayInput[] = [];
  const createdDates: string[] = [];
  const keptManualDates: string[] = [];
  items.forEach((holiday, index) => {
    const current = stored[index];
    if (isSameStoredHoliday(current, holiday)) return;
    if (current?.isManual === true && holiday.isManual !== true) {
      keptManualDates.push(holiday.date);
      return;
    }
    if (current === undefined) createdDates.push(holiday.date);
    toWrite.push(holiday);
  });
  return { toWrite, createdDates, keptManualDates };
}

/**
 * 공휴일 저장 — **값이 바뀐 날짜만** 쓰고, 바뀐 것이 없으면 아무것도 쓰지 않는다.
 *
 * 불러오기는 한 해 공휴일을 통째로 다시 보낸다. 예전에는 값이 같아도 전부 다시 쓰고 `holidays`
 * 게이트를 올려, 재동기화 한 번이 공휴일·감사 로그 ≈34쓰기에 더해 현황 이월 캐시의 전체 재계산
 * (≈18,000~25,000읽기, A3-004)과 급여·자부담 캐시 무효화를 불렀다(B4-004).
 *
 * 비교는 받은 날짜의 원본 문서를 `getAll`로 읽어 한다 — 요청 항목 수만큼 읽기(불러오기 ≈17,
 * 수동 추가 1, 상한 200). 연 색인(`holidayIndex/{YYYY}`) 1건이 더 싸지만 수동 여부가 없고
 * 조각일 수 있어(`complete` 없음) 결국 원본 폴백이 필요하다. 건너뛴 날짜의 색인 항목은
 * 손대지 않아도 된다 — 완전한 색인은 원본과 같은 커밋으로만 바뀌어 이미 같은 값이고,
 * 조각이면 읽는 쪽이 원본으로 폴백한다.
 *
 * 읽기와 쓰기를 한 transaction에 둬 비교한 뒤 다른 관리자가 바꾼 값을 덮거나 놓치지 않는다.
 */
export async function POST(request: NextRequest) {
  meterRoute("POST /api/holidays");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > MAX_WRITE_BATCH_ITEMS) throw new Error("invalid-holiday-batch");
    // 같은 날짜가 두 번 오면 뒤의 것이 이긴다 — 종전 batch.set을 차례로 쓴 결과와 같다.
    const byDate = new Map<string, HolidayInput>();
    for (const raw of rawItems) {
      const holiday = validateHolidayInput(raw);
      byDate.set(holiday.date, holiday);
    }
    const items = [...byDate.values()];

    const db = getAdminDb();
    const now = new Date().toISOString();
    const plan = await db.runTransaction(async (transaction) => {
      const refs = items.map((holiday) => db.collection("holidays").doc(holiday.date));
      const snaps = await transaction.getAll(...refs);
      const planned = planHolidayWrites(items, snaps.map((snap) => (snap.exists ? snap.data() : undefined)));
      const { toWrite } = planned;
      // 바뀐 것이 없으면 쓰기·감사·게이트 bump를 모두 건너뛴다 — 캐시가 식을 이유가 없다.
      if (toWrite.length === 0) return planned;
      toWrite.forEach((holiday) => {
        transaction.set(db.collection("holidays").doc(holiday.date), {
          name: holiday.name,
          ...(holiday.isManual && { isManual: true }),
          ...(holiday.isAutoAdded && { isAutoAdded: true }),
        });
        transaction.set(db.collection("auditLogs").doc(), buildHolidayAuditLog({
          action: "holiday.upsert",
          actor: { ...actor, role: "admin" },
          holiday,
          timestamp: now,
        }));
      });
      queueHolidayIndexUpdates(transaction, db, toWrite.map((holiday) => ({ date: holiday.date, name: holiday.name })), now);
      queueReportSourceBumps(transaction, db, "holidays", yearKeysFromDates(toWrite.map((holiday) => holiday.date)), now);
      return planned;
    });

    // 화면이 "바뀐 것 없음"과 "어느 날짜가 바뀌었는지"(그날 근무는 다시 저장해야 가산이 바뀐다)를
    // 알리도록 실제로 쓴 날짜를 돌려준다. 새로 생긴 날(지운 공휴일이 다시 생긴 것 포함)과 수동이라 둔 날은 따로 — 불러오기 결과가 보인다.
    return NextResponse.json({
      success: true,
      changedDates: plan.toWrite.map((holiday) => holiday.date),
      createdDates: plan.createdDates,
      keptManualDates: plan.keptManualDates,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  meterRoute("DELETE /api/holidays");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const body = await readJsonBody(request);
    const ids = parseIdBatch(body, "invalid-holiday-batch", isValidDateString);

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
