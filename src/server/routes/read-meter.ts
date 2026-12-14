// src/server/routes/read-meter.ts
// 브라우저 리스너 읽기 보고(설계 D7-03 · E43) — 탭이 5분마다·화면을 떠날 때 리스너 라벨별 수를 보낸다.
// ⚠️ 읽기 0·쓰기 0 — ID 토큰만 확인하고(사용자 문서·점검 표시를 읽지 않는다) 인스턴스 메모리에 더한다. 서버 계측과 함께 5분마다 1건으로 쓴다.
// 같은 사람이 짧게 거듭 보내면 무시한다 — 숫자를 부풀리는 보고가 하루 합을 흔들지 않게(라벨 목록·값 상한은 `parseBrowserMeterReport`).
import { NextRequest, NextResponse } from "next/server";
import { READ_METER_MIN_REPORT_INTERVAL_MS, parseBrowserMeterReport } from "@/domain/admin/readMeter";
import { requireIdToken } from "@/server/firebase/admin";
import { addBrowserMeterReport, meterRoute } from "@/server/firebase/readMeter";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { readJsonBody } from "@/server/http/jsonBody";

const MAX_TRACKED_REPORTERS = 2_000;
const lastReportAt = new Map<string, number>();

function acceptReport(uid: string, now: number): boolean {
  const last = lastReportAt.get(uid);
  if (last !== undefined && now - last < READ_METER_MIN_REPORT_INTERVAL_MS) return false;
  if (lastReportAt.size >= MAX_TRACKED_REPORTERS) lastReportAt.clear();
  lastReportAt.set(uid, now);
  return true;
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/read-meter");
  try {
    const { uid } = await requireIdToken(request.headers.get("authorization"));
    const report = parseBrowserMeterReport(await readJsonBody(request));
    if (report && acceptReport(uid, Date.now())) addBrowserMeterReport(report);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
