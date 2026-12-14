// src/server/routes/admin/read-meter.ts
// "읽기 나눠 보기" 카드(관리 › 시스템 › 데이터 `/settings/data`) — 오늘(태평양 날짜) 계측 문서 1건 + Cloud Monitoring 총량(Firestore 0).
// 누를 때만 부른다. 인증 users 1 + 계측 문서 1. 점검 중에도 볼 수 있다(read-usage와 같다).
import { NextRequest, NextResponse } from "next/server";
import {
  meteredTotal,
  topBrowserListeners,
  topServerRoutes,
  unmeteredReads,
  type ListenerReads,
  type ReadMeterResponse,
  type ReadMeterTotals,
} from "@/domain/admin/readMeter";
import { quotaDayKey } from "@/domain/shared/firestoreQuota";
import { getAdminAccessToken, getAdminDb, getAdminProjectId, requireAdmin } from "@/server/firebase/admin";
import { READ_METER_COLLECTION, meterRoute, readMeterEnabled } from "@/server/firebase/readMeter";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { getFirestoreUsageToday } from "@/server/monitoring/firestoreUsage";

const TOP_ROWS = 12;

function numberMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])));
}

function listenerMap(value: unknown): Record<string, ListenerReads> {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([label, raw]) => {
    const entry = (raw ?? {}) as { first?: unknown; changes?: unknown };
    return [label, {
      first: typeof entry.first === "number" ? entry.first : 0,
      changes: typeof entry.changes === "number" ? entry.changes : 0,
    }];
  }));
}

export async function GET(request: NextRequest) {
  meterRoute("GET /api/admin/read-meter");
  try {
    await requireAdmin(request.headers.get("authorization"), { allowMaintenance: true, checkRevoked: true });
    // 에뮬레이터·꺼 둔 배포에서는 세지 않는다 — 카드가 그렇게 알린다.
    if (!readMeterEnabled()) {
      return NextResponse.json({ status: "disabled" } satisfies ReadMeterResponse, { headers: { "Cache-Control": "no-store" } });
    }
    const date = quotaDayKey(new Date());
    const [snapshot, usage] = await Promise.all([
      getAdminDb().collection(READ_METER_COLLECTION).doc(date).get(),
      getFirestoreUsageToday({
        fetch: (input, init) => fetch(input, init),
        getAccessToken: getAdminAccessToken,
        getProjectId: getAdminProjectId,
      }),
    ]);
    const data = snapshot.data() ?? {};
    const totals: ReadMeterTotals = { server: numberMap(data.server), browser: listenerMap(data.browser) };
    const monitoringTotal = usage.status === "ok" ? usage.reads.total : null;
    const body: ReadMeterResponse = {
      status: "ok",
      date,
      metered: meteredTotal(totals),
      server: topServerRoutes(totals, TOP_ROWS),
      browser: topBrowserListeners(totals, TOP_ROWS),
      monitoringTotal,
      unmetered: monitoringTotal === null ? null : unmeteredReads(monitoringTotal, totals),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
