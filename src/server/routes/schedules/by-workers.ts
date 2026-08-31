// src/server/routes/schedules/by-workers.ts
// 고른 **지원인력**의 월 근무를 인력 축으로 받는 경로 — 겹침·주 52시간 판정용.
//
// 왜 필요한가: 사회복지사는 rules상 담당 ∪ 팀 대상자만 읽는다. 그런데 같은 인력이 다른
// 사회복지사의 대상자에도 배정돼 있으면 그 근무가 안 보여, 겹침 검사와 주 52시간 합계가
// 조용히 틀린다(CLAUDE.md 남은 과제 #2). 서버가 인력 축으로 읽어 돌려주면 해소된다.
//
// ⚠️ **반환 필드를 줄인다.** clientId·clientName을 빼야 담당 밖 대상자 명단이 새지 않는다.
// 겹침·주 52시간·가용성 판정에 필요한 것은 시각과 서비스뿐이다. 이 축소가 이 경로를
// 열 수 있게 하는 근거이므로, 필드를 늘릴 때는 그 근거가 유지되는지 다시 봐야 한다.
//
// 캐시는 `/api/schedules/mine`이 쓰는 것을 그대로 쓴다(`workerMonth-{uid}-{YYYY-MM}`).
// 인력별 게이팅이라 **남의 근무가 저장돼도 히트를 유지한다**.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import { getOrComputeWorkerMonthSchedules } from "@/server/cache/reportCache";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { MAX_WORKERS_PER_REQUEST } from "@/constants/collections";
import type { Schedule, WorkerAxisShift } from "@/types";

export const runtime = "nodejs";

function toWorkerAxisShift(schedule: Schedule): WorkerAxisShift {
  return {
    id: schedule.id,
    date: schedule.date,
    workerId: schedule.workerId,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    ...(schedule.isOvernightEnd && { isOvernightEnd: true }),
    service: schedule.service,
    hours: schedule.hours ?? 0,
  };
}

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

function parseWorkerIds(searchParams: URLSearchParams): string[] {
  const ids = [...new Set(
    (searchParams.get("workerIds") ?? "").split(",").map((id) => id.trim()).filter(Boolean),
  )];
  if (ids.length > MAX_WORKERS_PER_REQUEST) throw new Error("invalid-report-params");
  return ids;
}

export async function GET(request: NextRequest) {
  try {
    // 근무를 편집하는 역할(admin·staff)만. 지원인력 본인 조회는 /api/schedules/mine이다.
    await requireScheduleEditor(request.headers.get("authorization"));

    const { searchParams } = new URL(request.url);
    const { year, month } = parsePeriod(searchParams);
    const workerIds = parseWorkerIds(searchParams);
    if (workerIds.length === 0) return NextResponse.json({ shifts: [], workerIds: [] });

    // 대상자별 인가가 없다 — 대상자를 식별할 수 있는 필드를 돌려주지 않기 때문이다.
    // admin·staff는 어차피 근무표를 짜는 역할이라 "이 인력이 언제 일하는가"는 봐야 한다.
    const db = getAdminDb();
    const pages = await Promise.all(
      workerIds.map((workerId) => getOrComputeWorkerMonthSchedules(db, workerId, year, month, false)),
    );
    const shifts = pages
      .flat()
      .map(toWorkerAxisShift)
      .sort((a, b) => {
        const byDate = a.date.localeCompare(b.date);
        return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
      });

    return NextResponse.json({ shifts, workerIds });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
