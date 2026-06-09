// src/app/api/holidays/route.ts
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/firebase-admin";

export const runtime = "nodejs";

// 공휴일 조회 프록시 (CORS 우회).
// - 관리자 인증 필요 (Bearer ID 토큰)
// - API 키는 서버 환경변수(HOLIDAY_API_KEY) 우선, 없으면 요청 본문의 키 사용
//   (키를 쿼리스트링이 아닌 본문으로 받아 접근 로그/브라우저 히스토리 노출 방지)
export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req.headers.get("authorization"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "unauthorized";
    const status = message === "missing-token" ? 401 : 403;
    return NextResponse.json({ error: message }, { status });
  }

  let year: string | undefined;
  let month: string | undefined;
  let bodyKey: string | undefined;
  try {
    const body = await req.json();
    year = body.year != null ? String(body.year) : undefined;
    month = body.month != null ? String(body.month) : undefined;
    bodyKey = typeof body.apiKey === "string" ? body.apiKey : undefined;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const apiKey = process.env.HOLIDAY_API_KEY ?? bodyKey;
  if (!year || !month || !apiKey) {
    return NextResponse.json({ error: "Missing params" }, { status: 400 });
  }

  const url = new URL("https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getHoliDeInfo");
  url.searchParams.set("serviceKey", apiKey);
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
