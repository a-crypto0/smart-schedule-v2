// tests/integration/reportCache.route.test.ts
// 급여·자부담 캐시 미스의 조회를 **필요한 서비스만**으로 좁혀도 결과가 같아야 한다.
//
// 예전에는 미스 때 그 달 근무 전체(≈6,000건)를 읽고 대부분을 버렸다. 지금은 급여 대상 서비스만,
// 자부담은 자부담 근무 + 그 근무자들의 같은 범위 근무만 읽는다. 여기서는 섞인 데이터를 넣고
// "좁힌 조회로 만든 요약 = 전체를 읽어 만든 요약"을 고정한다.
// 인력·코치 이름은 인력 디렉터리(`directories/workers`)의 현재 이름이 먼저이고, 없는 사람(사용 중지)은 근무의 사본이다(설계 D3-04).
// 이름이 바뀌면 `workerNames` 게이트가 올라 캐시가 다시 계산된다.
//
// 실행: npm run test:integration (Firestore 에뮬레이터 필요).
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getOrComputePayrollSummary, getOrComputeSelfPaySummary } from "@/server/cache/reportCache";
import { summarizePayroll } from "@/domain/payroll/payroll";
import { summarizeSelfPay } from "@/domain/payroll/selfPay";
import { withCurrentClientNames } from "@/domain/client/clientName";
import type { Schedule } from "@/types";

let db: Firestore;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:integration으로 실행하세요.");
  }
  // 다른 통합 테스트 파일과 데이터가 섞이지 않게 프로젝트를 나눈다(파일은 병렬로 돈다).
  const app = getApps().find((candidate) => candidate.name === "report-cache")
    ?? initializeApp({ projectId: "report-cache-integration" }, "report-cache");
  db = getFirestore(app);
});

const NOW = "2026-06-01T00:00:00.000Z";

function schedule(id: string, fields: Partial<Schedule> & Pick<Schedule, "date" | "service" | "workerId" | "clientId">): Schedule {
  return {
    id,
    clientName: `옛이름-${fields.clientId}`,
    workerName: `근무자-${fields.workerId}`,
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdAt: NOW,
    updatedAt: NOW,
    ...fields,
  } as Schedule;
}

// 6월 명세서. 5/31·7/1은 자정 넘김 문맥(자부담 캡 배분에 앞뒤 하루가 들어온다).
const SCHEDULES: Schedule[] = [
  // w1: 자부담과 같은 날 활동지원 — 일 4h 가산 캡을 나눠 쓴다(활동지원 우선).
  schedule("sp-1", { date: "2026-06-06", service: "자부담", workerId: "w1", clientId: "c1", startTime: "09:00", endTime: "17:00", hours: 8 }),
  schedule("as-1", { date: "2026-06-06", service: "활동지원", workerId: "w1", clientId: "c2", startTime: "18:00", endTime: "23:00", hours: 5 }),
  schedule("as-ctx", { date: "2026-05-31", service: "활동지원", workerId: "w1", clientId: "c2", startTime: "22:00", endTime: "06:00", isOvernightEnd: true, hours: 8 }),
  schedule("sp-2", { date: "2026-06-30", service: "자부담", workerId: "w1", clientId: "c1", startTime: "20:00", endTime: "02:00", isOvernightEnd: true, hours: 6 }),
  schedule("as-next", { date: "2026-07-01", service: "활동지원", workerId: "w1", clientId: "c2", startTime: "09:00", endTime: "12:00" }),
  // w2: 자부담이 없는 근무자 — 명세서와 무관하다(읽지 않아도 결과가 같아야 한다).
  schedule("as-2", { date: "2026-06-07", service: "활동지원", workerId: "w2", clientId: "c2" }),
  // w3: 급여 대상(돌봄코치·일용근로)과 아닌 것.
  schedule("cc-1", { date: "2026-06-10", service: "돌봄코치", workerId: "w3", clientId: "c1", startTime: "09:00", endTime: "18:00", hours: 8 }),
  schedule("dl-1", { date: "2026-06-11", service: "일용근로", workerId: "w3", clientId: "c2", startTime: "08:00", endTime: "20:00", hours: 11 }),
  schedule("da-1", { date: "2026-06-12", service: "주간활동", workerId: "w4", clientId: "c2" }),
  schedule("cc-out", { date: "2026-07-02", service: "돌봄코치", workerId: "w3", clientId: "c1" }),
];

async function clearAll() {
  for (const name of ["schedules", "clients", "holidays", "houseCoachShifts", "reportCaches", "reportSources", "directories"]) {
    await db.recursiveDelete(db.collection(name));
  }
}

beforeEach(async () => {
  await clearAll();
  const batch = db.batch();
  for (const item of SCHEDULES) {
    const { id, ...data } = item;
    batch.set(db.collection("schedules").doc(id), data);
  }
  batch.set(db.collection("clients").doc("c1"), { name: "새이름-c1", isActive: true, assignedStaffIds: [], createdAt: NOW });
  batch.set(db.collection("clients").doc("c2"), { name: "새이름-c2", isActive: true, assignedStaffIds: [], createdAt: NOW });
  batch.set(db.collection("holidays").doc("2026-06-06"), { name: "현충일" });
  await batch.commit();
});

describe("급여·자부담 미스 — 좁힌 조회 = 전체 조회", () => {
  it("급여는 급여 대상 서비스만 읽어도 요약이 같다", async () => {
    const actual = await getOrComputePayrollSummary(db as never, 2026, 6, true);
    const expected = summarizePayroll({
      schedules: SCHEDULES.filter((item) => item.date >= "2026-06-01" && item.date <= "2026-06-30"),
      houseCoachShifts: [],
      holidaySet: new Set(["2026-06-06"]),
      monthRange: { from: "2026-06-01", to: "2026-06-30" },
    });
    expect(actual).toEqual(expected);
    expect(actual.rows.length).toBeGreaterThan(0);
  });

  it("자부담은 자부담 근무 + 그 근무자 근무만 읽어도 가산 캡 배분·현재 이름까지 같다", async () => {
    const actual = await getOrComputeSelfPaySummary(db as never, 2026, 6, true);
    const names = new Map([["c1", "새이름-c1"], ["c2", "새이름-c2"]]);
    const expected = summarizeSelfPay({
      schedules: withCurrentClientNames(
        SCHEDULES.filter((item) => item.date >= "2026-05-31" && item.date <= "2026-07-01"),
        names,
      ),
      holidaySet: new Set(["2026-06-06"]),
      outputRange: { from: "2026-06-01", to: "2026-06-30" },
    });
    expect(actual).toEqual(expected);
    // 같은 날 활동지원이 캡을 먼저 가져갔는지(형제 근무가 실제로 읽혔는지) 확인한다.
    expect(actual.rows[0].clientName).toBe("새이름-c1");
  });
});

describe("인력 이름 — 현재 이름 먼저(설계 D3-04)", () => {
  const entry = (name: string) => ({ name, role: "worker", roles: ["worker"] });
  const writeDirectory = (entries: Record<string, unknown>, complete = true) =>
    db.collection("directories").doc("workers").set({ entries, complete, updatedAt: NOW });
  const payrollNames = async (forceRefresh: boolean) =>
    (await getOrComputePayrollSummary(db as never, 2026, 6, forceRefresh)).rows.map((row) => [row.workerId, row.workerName]);

  it("급여·자부담 명세는 디렉터리의 현재 이름, 디렉터리에 없는 사람은 근무의 사본", async () => {
    // w3만 디렉터리에 있다 — w1은 사용 중지(사본 그대로).
    await writeDirectory({ w3: entry("새근무자-w3") });
    expect(await payrollNames(true)).toEqual([["w3", "새근무자-w3"]]);
    const selfPay = await getOrComputeSelfPaySummary(db as never, 2026, 6, true);
    expect([...new Set(selfPay.entries.map((row) => row.workerName))]).toEqual(["근무자-w1"]);

    await writeDirectory({ w1: entry("새근무자-w1"), w3: entry("새근무자-w3") });
    const renamed = await getOrComputeSelfPaySummary(db as never, 2026, 6, true);
    expect([...new Set(renamed.entries.map((row) => row.workerName))]).toEqual(["새근무자-w1"]);
  });

  it("디렉터리가 조각이면(complete 없음) 아무도 바꾸지 않는다 — 사람마다 이름 출처가 갈리지 않게", async () => {
    await writeDirectory({ w3: entry("새근무자-w3") }, false);
    expect(await payrollNames(true)).toEqual([["w3", "근무자-w3"]]);
  });

  it("이름 게이트가 오르기 전에는 캐시를 그대로 주고, 오르면 다시 계산한다", async () => {
    await writeDirectory({ w3: entry("새근무자-w3") });
    expect(await payrollNames(false)).toEqual([["w3", "새근무자-w3"]]);
    await writeDirectory({ w3: entry("또새이름-w3") });
    expect(await payrollNames(false)).toEqual([["w3", "새근무자-w3"]]);
    await db.collection("reportSources").doc("workerNames-all").set({ version: 1, updatedAt: NOW });
    expect(await payrollNames(false)).toEqual([["w3", "또새이름-w3"]]);
  });
});
