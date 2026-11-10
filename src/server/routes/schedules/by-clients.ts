// src/server/routes/schedules/by-clients.ts
// 사회복지사·관리자·주거코치가 **고른 대상자**의 월 근무를 받는 경로.
//
// 이 앱에서 남아 있던 최대 읽기 항목이다. 담당 15명을 펼치면 낱개 구독으로 ≈900건인데,
// 대상자별 버전 게이팅 캐시로 받으면 인가 15 + 대상자당 4 = ≈45건이다.
//
// 인가는 **원본 `clients` 문서로** 한다. 파생 요약으로 판정하면 배정 해제가 늦게 반영될 수
// 있어 권한 판정에는 쓰지 않는다. 관리자는 전체 권한이라 인가 조회가 없지만, 캐시 미스가 `reportCaches`에
// 문서를 쓰므로 **있는(활성) 대상자인지**만 요약 1건으로 확인한다(`knownClientIds`, A3-009).
//
// ⚠️ 주거코치에게는 **열람에 필요한 필드만** 보낸다(B5-004·A3-011). 주거코치는 검색으로 얻은 id면 활성
// 대상자 누구의 근무든 받을 수 있는데(설계 범위), 사회복지사의 메모(`note`)·작성자 같은 운영 기록까지
// 나갈 이유는 없다. 이름(`clientName`)도 싣지 않는다 — 화면은 검색으로 연 대상자 이름을 쓴다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeClientMonthSchedules } from "@/server/cache/reportCache";
import { knownClientIds } from "@/server/directory/knownClientIds";
import { hasRole, isWorkerOnlyUser } from "@/domain/access/roles";
import { staffCanViewClient } from "@/domain/access/permissions";
import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/schedule/clientMonthSignal";
import { isValidEntityId } from "@/domain/schedule/scheduleMutation";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import type { Client, Schedule, UserRole } from "@/types";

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
  // 형식이 이상한 id는 캐시·버전 문서 경로로 들어가기 전에 끊는다(관리자 경로는 원본을 읽지 않는다).
  if (ids.length > MAX_CLIENTS_PER_REQUEST || !ids.every(isValidEntityId)) throw new Error("invalid-report-params");
  return ids;
}

/** 주거코치에게 보내는 근무 필드 — 달력 카드·목록·인쇄가 그리는 것과 겹침 판정에 쓰는 것뿐이다. */
const COACH_VIEW_FIELDS = [
  "id", "date", "clientId", "service", "workerId", "workerName", "startTime", "endTime",
  "hours", "bonusHours", "isOvernightEnd", "isPublicHolidaySession", "pairSupport", "hasWarning",
] as const satisfies readonly (keyof Schedule)[];

export type CoachViewSchedule = Pick<Schedule, (typeof COACH_VIEW_FIELDS)[number]>;

/** 메모·대상자 이름·작성/수정자·시각을 뺀 근무. 없는 선택 필드는 키째 싣지 않는다. */
export function toCoachViewSchedule(schedule: Schedule): CoachViewSchedule {
  const view: Partial<Record<keyof Schedule, unknown>> = {};
  for (const field of COACH_VIEW_FIELDS) {
    if (schedule[field] !== undefined) view[field] = schedule[field];
  }
  return view as CoachViewSchedule;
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

    const pages = await Promise.all(allowed.map(async ({ id, view, ownWorkerId }) => {
      const schedules = await getOrComputeClientMonthSchedules(db, id, year, month, false);
      if (view === "full") return schedules;
      // 주거코치+지원인력 겸직의 **본인 근무**(담당 대상자)는 rules의 worker 분기가 원본을 허락한다 —
      // 본인 근무의 메모(열쇠 위치 같은 안내)까지 지우면 달력에서만 사라진다.
      return schedules.map((schedule) => (schedule.workerId === ownWorkerId ? schedule : toCoachViewSchedule(schedule)));
    }));
    const schedules = pages.flat().sort((a, b) => {
      const byDate = a.date.localeCompare(b.date);
      return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
    });
    return NextResponse.json({ schedules, clientIds: allowed.map(({ id }) => id) });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

/**
 * 대상자 하나에 대한 열람 수준 — 편집자 범위면 원본 그대로, 주거코치로만 열리면 축소본.
 * `ownWorkerId`는 주거코치 축소본 안에서도 원본으로 보낼 본인 근무의 근무자 id(지원인력 겸직 + 담당일 때).
 */
type ClientView = { id: string; view: "full" | "coach"; ownWorkerId?: string };

/**
 * 요청한 대상자 중 이 사용자가 볼 수 있는 것만 남긴다. **거부 대신 필터링**한다 —
 * 화면이 일부 대상자만으로도 동작해야 하고, 어떤 대상자가 존재하는지 응답으로 알려주지 않는다.
 *
 * firestore.rules의 `schedules` 읽기 조건과 같은 범위를 서버에서 다시 판정하는 자리다.
 * 주거코치+사회복지사 겸직은 담당 ∪ 팀이면 원본, 그 밖은 주거코치 축소본이다.
 */
async function authorizeClients(
  db: ReturnType<typeof getAdminDb>,
  user: { uid: string; roles: UserRole[]; teams: string[] },
  requested: string[],
): Promise<ClientView[]> {
  // 관리자는 전체 권한이라 대상자 문서로 인가할 필요는 없다. 다만 받은 id를 그대로 캐시로 넘기면 지어낸 id마다
  // `clientMonth-*` 캐시 문서가 생긴다(A3-009) — 활성 대상자만 남긴다(요약 1건, 다른 역할 경로와 같은 범위).
  if (hasRole(user, "admin")) return (await knownClientIds(db, requested)).map((id) => ({ id, view: "full" }));

  const snaps = await db.getAll(...requested.map((id) => db.collection("clients").doc(id)));
  const allowed: ClientView[] = [];
  for (const snap of snaps) {
    const client = snap.data() as Client | undefined;
    if (!client || client.isActive !== true) continue;
    // 담당 ∪ 팀 — rules·화면 구독과 같은 술어를 쓴다(정의가 갈리면 "규칙은 허용하는데
    // 화면이 안 불러오는" 어긋남이 생긴다).
    if (hasRole(user, "staff") && staffCanViewClient(user, client)) { allowed.push({ id: snap.id, view: "full" }); continue; }
    // 주거코치는 열람 전용이라 활성 대상자면 볼 수 있다(대상자 명단 열거는 rules가 막는다).
    if (hasRole(user, "coach")) {
      const ownShifts = hasRole(user, "worker") && (client.assignedStaffIds ?? []).includes(user.uid);
      allowed.push({ id: snap.id, view: "coach", ...(ownShifts && { ownWorkerId: user.uid }) });
    }
  }
  return allowed;
}
