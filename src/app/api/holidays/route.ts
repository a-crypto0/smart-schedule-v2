// src/app/api/holidays/route.ts
import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const year = searchParams.get("year");
  const month = searchParams.get("month");
  const apiKey = searchParams.get("apiKey");

  if (!year || !month || !apiKey) {
    return NextResponse.json({ error: "Missing params" }, { status: 400 });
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
