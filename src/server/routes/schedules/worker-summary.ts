// src/server/routes/schedules/worker-summary.ts
// 지원인력 근무표 열람의 "대상자별 현황" — 고른 인력 1명·1달의 근무를 대상자 → 서비스로 합쳐
// 실근무·가산·장기요양 금액을 돌려준다.
//
// 왜 서버인가: 열람 대상 인력은 다른 팀일 수 있고, 그 근무의 대상자는 사회복지사가 rules상 못
// 읽는다. `/api/schedules/by-workers`가 대상자 필드를 빼고 돌려주는 것과 같은 이유로, 여기서도
// 담당·팀 밖 대상자는 **이름·id 없이** 익명 라벨로만 내보낸다. 장기요양 금액은 대상자 등급이
// 있어야 계산되는데 등급을 내보내지 않으려고 금액까지 서버에서 계산한다.
//
// 읽기: 인력 디렉터리 1건 + 인력 월 캐시(by-workers와 공유) + 대상자 문서(그 달 대상자 수만큼) +
// 요양급여 근무가 있을 때만 그 해 단가·그 달 공휴일. 버튼을 눌렀을 때만 부르는 경로다.
//
// ⚠️ 인력 월 캐시는 미스 때 `reportCaches`에 문서를 쓴다 — by-workers와 같이 id 형식(`isValidEntityId`,
// 아니면 400)과 디렉터리 소속(`knownWorkerIds`)을 먼저 본다. by-workers만 거르면 이 경로로 지어낸 id마다
// 캐시 문서를 만들 수 있었다(B5-006). 디렉터리 밖 id는 빈 현황을 돌려준다(캐시를 부르지 않는다).
import { NextRequest, NextResponse } from "next/server";
import { FieldPath } from "firebase-admin/firestore";
import { getAdminDb, requireActiveUser } from "@/server/firebase/admin";
import { getOrComputeWorkerMonthSchedules } from "@/server/cache/reportCache";
import { knownWorkerIds } from "@/server/directory/knownWorkerIds";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { hasAnyRole, hasRole } from "@/domain/access/roles";
import { staffCanViewClient } from "@/domain/access/permissions";
import { isValidEntityId } from "@/domain/schedule/scheduleMutation";
import { buildMonthPrefix } from "@/domain/schedule/monthlyAttribution";
import { getMonthRange } from "@/domain/shared/dateHelpers";
import { isLtcRateService } from "@/domain/voucher/voucherPricing";
import { summarizeWorkerMonthByClient, type SummaryClientInfo } from "@/domain/voucher/workerMonthClientSummary";
import type { Client, UnitPrice } from "@/types";

export const runtime = "nodejs";

function parseParams(searchParams: URLSearchParams): { workerId: string; year: number; month: number } {
  const workerId = searchParams.get("workerId") ?? "";
  const year = Number(searchParams.get("year"));
  const month = Number(searchParams.get("month"));
  if (
    !isValidEntityId(workerId) ||
    !Number.isInteger(year) || year < 2020 || year > 2100 ||
    !Number.isInteger(month) || month < 1 || month > 12
  ) {
    throw new Error("invalid-report-params");
  }
  return { workerId, year, month };
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireActiveUser(request.headers.get("authorization"));
    // 근무표를 짜는 역할(admin·staff)만 — by-workers와 같은 범위다.
    if (!hasAnyRole(user, ["admin", "staff"])) throw new Error("editor-required");

    const { workerId, year, month } = parseParams(new URL(request.url).searchParams);
    const monthPrefix = buildMonthPrefix(year, month);
    const db = getAdminDb();
    const isKnownWorker = (await knownWorkerIds(db, [workerId])).length > 0;
    const schedules = isKnownWorker
      ? (await getOrComputeWorkerMonthSchedules(db, workerId, year, month, false))
        .filter((s) => s.workerId === workerId && s.date.startsWith(monthPrefix))
      : [];

    const clientIds = [...new Set(schedules.map((s) => s.clientId))];
    const clientSnaps = clientIds.length > 0
      ? await db.getAll(...clientIds.map((id) => db.collection("clients").doc(id)))
      : [];
    const isAdmin = hasRole(user, "admin");
    const clients = new Map<string, SummaryClientInfo>();
    for (const snap of clientSnaps) {
      const client = snap.data() as Client | undefined;
      if (!client) continue;
      clients.set(snap.id, {
        name: client.name,
        ltcGrade: client.장기요양Grade,
        // 활성 대상자의 담당 ∪ 팀 — rules(`clients` read)·by-clients와 같은 판정. 정의가 갈리면 이름이 새거나
        // 내 대상자가 가려진다. 지운 대상자는 assignedStaffIds·team이 남아 담당 술어만 보면 이전 담당·팀
        // 사회복지사에게 실명과 금액이 나갔다(B5-012) — rules처럼 isActive를 먼저 본다.
        visible: isAdmin || (client.isActive === true && staffCanViewClient(user, client)),
      });
    }

    const needsLtc = schedules.some((s) => isLtcRateService(s.service) && !s.isPublicHolidaySession);
    const [unitPrices, holidaySet] = needsLtc
      ? await Promise.all([fetchUnitPrices(db, year), fetchMonthHolidaySet(db, year, month)])
      : [[] as UnitPrice[], new Set<string>()];

    return NextResponse.json(summarizeWorkerMonthByClient({
      schedules, workerId, monthPrefix, clients, unitPrices, holidaySet,
    }));
  } catch (error) {
    return apiErrorResponse(error);
  }
}

async function fetchUnitPrices(db: ReturnType<typeof getAdminDb>, year: number): Promise<UnitPrice[]> {
  const snap = await db.collection("unitPrices").where("year", "==", year).get();
  // 클라이언트 조회(fetchUnitPricesByYear)와 같은 순서 — 단가 매칭이 첫 일치라 순서가 같아야 금액이 같다.
  return snap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() } as UnitPrice))
    .sort((a, b) => a.service.localeCompare(b.service) || a.minMinutes - b.minMinutes);
}

/** 장기요양 가산(일요일·공휴일) 판정용. 그 달 공휴일만 읽는다. */
async function fetchMonthHolidaySet(db: ReturnType<typeof getAdminDb>, year: number, month: number): Promise<Set<string>> {
  const { from, to } = getMonthRange(year, month);
  const snap = await db.collection("holidays")
    .where(FieldPath.documentId(), ">=", from)
    .where(FieldPath.documentId(), "<=", to)
    .get();
  return new Set(snap.docs.map((doc) => doc.id));
}
