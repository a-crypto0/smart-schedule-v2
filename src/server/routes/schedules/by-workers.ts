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
//
// ⚠️ **캐시 미스는 `reportCaches`에 문서를 쓴다** — 그래서 받은 id를 그대로 쓰면 안 된다(B5-006).
// 형식이 이상한 id(`a/b`·`a/b/c`·2000자)는 400으로 끊고, 인력 디렉터리에 없는 id(없는 사람·비활성·
// 지원인력/주거코치가 아닌 계정·`vacant`)는 조용히 뺀다 — 화면이 고르는 인력은 늘 디렉터리 안이다.
// 비용: 디렉터리 1건(완전하지 않으면 users를 고른 인원만큼). 인력당 캐시 4건에 비하면 작다.
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireScheduleEditor } from "@/server/firebase/admin";
import type { Firestore } from "@/server/firebase/firestore";
import { getOrComputeWorkerMonthSchedules } from "@/server/cache/reportCache";
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { MAX_WORKERS_PER_REQUEST } from "@/constants/collections";
import { isValidEntityId } from "@/domain/schedule/scheduleMutation";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  isCompleteWorkerDirectory,
  workerDirectoryEntryOf,
} from "@/domain/access/workerDirectory";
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
  if (ids.length > MAX_WORKERS_PER_REQUEST || !ids.every(isValidEntityId)) throw new Error("invalid-report-params");
  return ids;
}

/**
 * 요청한 id 중 **인력 디렉터리에 있는 사람**(활성 지원인력·주거코치)만 남긴다. 화면이 고르는 목록
 * (`subscribeWorkers`)과 같은 정의다. 디렉터리가 완전하면 문서 1건으로 끝나고, 조각이거나 없으면
 * users 원본으로 같은 술어(`workerDirectoryEntryOf`)를 다시 판정한다.
 */
async function knownWorkerIds(db: Firestore, requested: string[]): Promise<string[]> {
  const directory = (await db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID).get()).data();
  if (isCompleteWorkerDirectory(directory)) {
    const entries = (directory?.entries ?? {}) as Record<string, unknown>;
    return requested.filter((id) => Object.hasOwn(entries, id));
  }
  const snaps = await db.getAll(...requested.map((id) => db.collection("users").doc(id)));
  const known = new Set(snaps.filter((snap) => workerDirectoryEntryOf(snap.data()) !== null).map((snap) => snap.id));
  return requested.filter((id) => known.has(id));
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
    const known = await knownWorkerIds(db, workerIds);
    if (known.length === 0) return NextResponse.json({ shifts: [], workerIds: [] });
    const pages = await Promise.all(
      known.map((workerId) => getOrComputeWorkerMonthSchedules(db, workerId, year, month, false)),
    );
    const shifts = pages
      .flat()
      .map(toWorkerAxisShift)
      .sort((a, b) => {
        const byDate = a.date.localeCompare(b.date);
        return byDate !== 0 ? byDate : a.startTime.localeCompare(b.startTime);
      });

    return NextResponse.json({ shifts, workerIds: known });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
