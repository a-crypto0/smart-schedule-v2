// src/server/directory/rebuildDerivedDocs.ts
// 파생 요약 문서(`holidayIndex/{YYYY}`·`directories/workers`·`directories/clients`)를 원본에서 통째로 다시 만든다.
//
// 왜 필요한가: 이 문서들은 원본 쓰기와 같은 batch에서 **증분으로만** 갱신된다(그게 쓰기 1건을
// 유지하는 방법이다). 그런데 증분 갱신은 `merge: true`라 문서가 없으면 **만든다** — 최초
// 배포 직후 관리자가 계정 하나만 수정해도 그 한 명만 담긴 조각 문서가 생긴다.
// 그래서 "원본 전체에서 만들었다"는 표시(`complete`)는 이 모듈만 찍고, 읽는 쪽은 그 표시가
// 없으면 원본으로 폴백한다.
//
// 호출 경로는 자가 치유다: 클라이언트가 조각/누락을 감지하면 재생성을 요청하고, 완성되면
// 이미 붙어 있는 onSnapshot이 다시 발화해 폴백이 자동으로 풀린다. 운영자가 할 일은 없다.
import { type Firestore } from "@/server/firebase/firestore";
import { singleFlight } from "@/server/cache/singleFlight";
import { queueReportSourceBumps } from "@/server/cache/reportCache";
import {
  buildHolidayIndexDates,
  DERIVED_DOC_COMPLETE_FIELD,
  HOLIDAY_INDEX_COLLECTION,
  holidayIndexYearId,
  isCompleteHolidayIndex,
  type HolidayIndexDoc,
} from "@/domain/shared/holidayIndex";
import {
  DIRECTORIES_COLLECTION,
  WORKER_DIRECTORY_DOC_ID,
  buildWorkerDirectoryEntries,
  isCompleteWorkerDirectory,
  type WorkerDirectoryDoc,
} from "@/domain/access/workerDirectory";
import {
  CLIENT_DIRECTORY_DOC_ID,
  buildClientDirectoryEntries,
  isCompleteClientDirectory,
  type ClientDirectoryDoc,
} from "@/domain/access/clientDirectory";

interface RebuildResult {
  workerDirectory: boolean;
  clientDirectory: boolean;
  holidayIndex: boolean;
}

/**
 * 공휴일 색인을 만들 연도 창.
 *
 * ⚠️ **데이터가 없는 연도에도 빈 문서를 써야 한다.** 안 그러면 그 해에 공휴일이 하나도 없을 때
 * "아직 안 만들어짐"과 구분되지 않아, 달력을 열 때마다 폴백 + 재생성 요청이 영원히 반복된다.
 * 달력은 `year-1 … year`를 읽으므로 앞뒤로 넉넉히 잡는다.
 */
function holidayYearWindow(
  currentYear: number,
  yearsWithData: Iterable<string>,
  requestedYears: readonly number[],
): string[] {
  const years = new Set<string>(yearsWithData);
  for (let year = currentYear - 2; year <= currentYear + 1; year += 1) {
    years.add(holidayIndexYearId(year));
  }
  for (const year of requestedYears) years.add(holidayIndexYearId(year));
  return [...years].sort();
}

async function rebuildWorkerDirectory(db: Firestore, now: string): Promise<void> {
  const snap = await db.collection("users").get();
  const entries = buildWorkerDirectoryEntries(
    // 문서 id가 정본 — 문서에 남은 `uid` 사본이 덮지 못하게 뒤에 둔다(E15).
    snap.docs.map((doc) => ({ ...doc.data(), uid: doc.id })),
  );
  // merge 없이 통째로 덮어쓴다 — 비활성·삭제된 사람이 요약에 남지 않게 한다.
  // 명세서는 완성된 디렉터리에서만 현재 이름을 쓰므로(설계 D3-04) 같은 batch에서 이름 게이트를 올린다 — 쓰기 +1.
  const batch = db.batch();
  batch.set(db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID), {
    entries,
    [DERIVED_DOC_COMPLETE_FIELD]: true,
    updatedAt: now,
  } satisfies WorkerDirectoryDoc);
  queueReportSourceBumps(batch, db, "workerNames", ["all"], now);
  await batch.commit();
}

async function rebuildClientDirectory(db: Firestore, now: string): Promise<void> {
  const snap = await db.collection("clients").get();
  const entries = buildClientDirectoryEntries(
    snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
  );
  // merge 없이 통째로 덮어쓴다 — 비활성·삭제된 대상자가 검색에 남지 않게 한다.
  await db.collection(DIRECTORIES_COLLECTION).doc(CLIENT_DIRECTORY_DOC_ID).set({
    entries,
    [DERIVED_DOC_COMPLETE_FIELD]: true,
    updatedAt: now,
  } satisfies ClientDirectoryDoc);
}

async function rebuildHolidayIndex(
  db: Firestore,
  now: string,
  currentYear: number,
  requestedYears: readonly number[],
): Promise<void> {
  const snap = await db.collection("holidays").get();
  const byYear = new Map<string, Array<{ date: string; name: string }>>();
  for (const doc of snap.docs) {
    const name = doc.data()?.name;
    if (typeof name !== "string") continue;
    // 문서 id가 "YYYY-MM-DD"라 앞 4자리가 연도다.
    const year = doc.id.slice(0, 4);
    const holidays = byYear.get(year) ?? [];
    holidays.push({ date: doc.id, name });
    byYear.set(year, holidays);
  }

  const batch = db.batch();
  for (const year of holidayYearWindow(currentYear, byYear.keys(), requestedYears)) {
    batch.set(db.collection(HOLIDAY_INDEX_COLLECTION).doc(year), {
      // 색인 모양은 정본 하나(buildHolidayIndexDates)가 정한다 — 테스트가 이 함수를 지킨다(B2-008).
      dates: buildHolidayIndexDates(byYear.get(year) ?? []),
      [DERIVED_DOC_COMPLETE_FIELD]: true,
      updatedAt: now,
    } satisfies HolidayIndexDoc);
  }
  await batch.commit();
}

/**
 * 필요한 것만 다시 만든다.
 *
 * **이미 완전하면 원본을 읽지 않고 끝낸다**(두 디렉터리 + 올해와 요청한 해의 공휴일 색인 — 요청한 해는
 * `MAX_REBUILD_HOLIDAY_YEARS`까지) — 이게 비용 상한을 정하는 장치다.
 * 재생성 요청은 인증된 사용자면 누구나 보낼 수 있으므로, 완성된 뒤에는 항상 싸야 한다.
 * 요청한 해까지 보는 이유: 달력은 보는 해와 그 앞해를 읽는데, 올해만 보면 다른 해의 색인이 없을 때 재생성이
 * 일을 하지 않아 그 화면은 열 때마다 원본으로 폴백한다(설계 D2-03).
 */
async function rebuildOnce(
  db: Firestore,
  force: boolean,
  currentYear: number,
  holidayYears: readonly number[],
): Promise<RebuildResult> {
  const now = new Date().toISOString();
  const checkedYears = [...new Set([currentYear, ...holidayYears])];
  const [workerSnap, clientSnap, ...holidaySnaps] = await Promise.all([
    db.collection(DIRECTORIES_COLLECTION).doc(WORKER_DIRECTORY_DOC_ID).get(),
    db.collection(DIRECTORIES_COLLECTION).doc(CLIENT_DIRECTORY_DOC_ID).get(),
    ...checkedYears.map((year) => db.collection(HOLIDAY_INDEX_COLLECTION).doc(holidayIndexYearId(year)).get()),
  ]);

  const needsWorkers = force || !isCompleteWorkerDirectory(workerSnap.data());
  const needsClients = force || !isCompleteClientDirectory(clientSnap.data());
  const needsHolidays = force || holidaySnaps.some((snap) => !isCompleteHolidayIndex(snap.data()));
  await Promise.all([
    needsWorkers ? rebuildWorkerDirectory(db, now) : Promise.resolve(),
    needsClients ? rebuildClientDirectory(db, now) : Promise.resolve(),
    needsHolidays ? rebuildHolidayIndex(db, now, currentYear, holidayYears) : Promise.resolve(),
  ]);
  return { workerDirectory: needsWorkers, clientDirectory: needsClients, holidayIndex: needsHolidays };
}

/**
 * 배포 직후에는 여러 사용자가 동시에 재생성을 요청한다 — 인스턴스 안에서 하나로 합친다.
 * 강제 재생성(admin의 복구용)은 합치지 않는다.
 */
export function rebuildDerivedDocs(
  db: Firestore,
  options: { force?: boolean; currentYear: number; holidayYears?: readonly number[] },
): Promise<RebuildResult> {
  const { force = false, currentYear, holidayYears = [] } = options;
  if (force) return rebuildOnce(db, true, currentYear, holidayYears);
  const key = `rebuildDerivedDocs-${currentYear}-${[...holidayYears].sort((a, b) => a - b).join(",")}`;
  return singleFlight(key, () => rebuildOnce(db, false, currentYear, holidayYears));
}
