// src/server/routes/schedules/by-clients.ts
// 사회복지사·관리자·주거코치가 **고른 대상자**의 월 근무를 받는 경로.
//
// 이 앱에서 남아 있던 최대 읽기 항목이다. 담당 15명을 펼치면 낱개 구독으로 ≈900건인데,
// 대상자별 버전 게이팅 캐시로 받으면 인가 15 + 대상자당 4 = ≈45건이다.
//
// 인가는 **원본 `clients` 문서로** 한다. 파생 요약으로 판정하면 배정 해제가 늦게 반영될 수
// 있어 권한 판정에는 쓰지 않는다(관리자는 전체 권한이라 조회 자체가 필요 없다).
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import { hasRole, isWorkerOnlyUser } from "@/domain/access/roles";
import { staffCanViewClient } from "@/domain/access/permissions";
import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/schedule/clientMonthSignal";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import type { Client, UserRole } from "@/types";

export const runtime = "nodejs";

/** 한 번에 받을 수 있는 대상자 수. 읽기 예산과 인가 조회를 함께 묶는 상한이다.
 *  브라우저가 이 단위로 나눠 보내므로 값은 domain 한 곳에 둔다. */
export const MAX_CLIENTS_PER_REQUEST = BY_CLIENTS_MAX_PER_REQUEST;

function parsePeriod(searchParams: URLSearchParams): { year: number; month: number } {
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  if (
    !Number.isInteger(year) || year < 2020 || year > 2100 ||
    !Number.isInteger(month) || month < 1 || month > 12
  ) {
    throw new Error("invalid-report-params");
  }
  return { year, month };
}

function parseClientIds(searchParams: URLSearchParams): string[] {
  const ids = [...new Set((searchParams.get("clientIds") ?? "").split(",").map((id) => id.trim()).filter(Boolean))];
  if (ids.length > MAX_CLIENTS_PER_REQUEST) throw new Error("invalid-report-params");
  return ids;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 지원인력은 본인 근무만 본다 — 전용 경로가 따로 있다.
    if (isWorkerOnlyUser(user)) throw new Error("editor-required");

    const { searchParams } = new URL(request.url);
    const { year, month } = parsePeriod(searchParams);
    const requested = parseClientIds(searchParams);
    if (requested.length === 0) return NextResponse.json({ schedules: [], clientIds: [] });

    const db = getAdminDb();
    const allowed = await authorizeClients(db, user, requested);
    if (allowed.length === 0) return NextResponse.json({ schedules: [], clientIds: [] });

    const pages = await Promise.all(
      allowed.map((clientId) => getOrComputeClientMonthSchedules(db, clientId, year, month, false)),
    );
    const schedules = pages.flat().sort((a, b) => {
      const byDate = a.date.localeCompare(b.date);
      return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
    });
    return NextResponse.json({ schedules, clientIds: allowed });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/**
 * 요청한 대상자 중 이 사용자가 볼 수 있는 것만 남긴다. **거부 대신 필터링**한다 —
 * 화면이 일부 대상자만으로도 동작해야 하고, 어떤 대상자가 존재하는지 응답으로 알려주지 않는다.
 *
 * firestore.rules의 `schedules` 읽기 조건과 같은 범위를 서버에서 다시 판정하는 자리다.
 */
async function authorizeClients(
  db: ReturnType<typeof getAdminDb>,
  user: { uid: string; roles: UserRole[]; teams: string[] },
  requested: string[],
): Promise<string[]> {
  // 관리자는 전체 권한이라 대상자 문서를 읽을 이유가 없다.
  if (hasRole(user, "admin")) return requested;

  const snaps = await db.getAll(...requested.map((id) => db.collection("clients").doc(id)));
  const allowed: string[] = [];
  for (const snap of snaps) {
    const client = snap.data() as Client | undefined;
    if (!client || client.isActive !== true) continue;
    // 주거코치는 열람 전용이라 활성 대상자면 볼 수 있다(대상자 명단 열거는 rules가 막는다).
    if (hasRole(user, "coach")) { allowed.push(snap.id); continue; }
    // 담당 ∪ 팀 — rules·화면 구독과 같은 술어를 쓴다(정의가 갈리면 "규칙은 허용하는데
    // 화면이 안 불러오는" 어긋남이 생긴다).
    if (hasRole(user, "staff") && staffCanViewClient(user, client)) allowed.push(snap.id);
  }
  return allowed;
}
