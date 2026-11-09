import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

const PROJECT_ID = "schedule-manager-rules-test";

let testEnv: RulesTestEnvironment | undefined;

function getTestEnv(): RulesTestEnvironment {
  if (!testEnv) throw new Error("Firestore test environment is not initialized.");
  return testEnv;
}

function scheduleFor(clientId: string, workerId = "worker-1") {
  return {
    date: "2026-06-01",
    clientId,
    clientName: clientId,
    service: "활동지원",
    workerId,
    workerName: workerId,
    startTime: "09:00",
    endTime: "12:00",
    hours: 3,
    note: "",
    createdBy: "admin-1",
    updatedBy: "admin-1",
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z",
  };
}

function todoFor(clientId: string | null) {
  return {
    date: "2026-06-01",
    clientId,
    clientName: clientId ?? "",
    content: "visit",
    isDone: false,
    createdBy: "staff-1",
    updatedBy: "staff-1",
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z",
  };
}

function shiftFor(coachId = "coach-1") {
  return {
    coachId,
    coachName: coachId,
    date: "2026-06-01",
    startTime: "20:00",
    endTime: "08:00",
    isOvernightEnd: true,
    breakMinutes: 60,
    note: "",
    createdBy: coachId,
    updatedBy: coachId,
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z",
  };
}

function patternFor(clientId = "assigned-client") {
  return {
    clientId,
    clientName: clientId,
    dayOfWeek: [1],
    service: "활동지원",
    workerId: "worker-1",
    workerName: "Worker 1",
    startTime: "09:00",
    endTime: "12:00",
    skipHolidays: false,
    note: "",
    isActive: true,
    createdAt: "2026-05-25T00:00:00.000Z",
  };
}

function unitPriceFor() {
  return {
    year: 2026,
    service: "방문요양",
    grade: "1등급",
    minMinutes: 30,
    maxMinutes: 60,
    basePrice: 12000,
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z",
  };
}

function staffAttendanceFor(staffId = "staff-1") {
  return {
    staffId,
    staffName: staffId,
    date: "2026-06-01",
    type: "annual",
    note: "",
    createdBy: "admin-1",
    updatedBy: "admin-1",
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z",
  };
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8085,
    },
  });
}, 30_000);

beforeEach(async () => {
  if (!testEnv) throw new Error("Firestore test environment is not initialized.");
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users", "admin-1"), {
        uid: "admin-1", role: "admin", roles: ["admin"], isActive: true, name: "Admin",
      }),
      setDoc(doc(db, "users", "staff-1"), {
        uid: "staff-1", role: "staff", roles: ["staff"], isActive: true, name: "Staff", teams: ["1팀"],
      }),
      setDoc(doc(db, "users", "coach-1"), {
        uid: "coach-1", role: "coach", roles: ["coach"], isActive: true, name: "Coach",
      }),
      setDoc(doc(db, "users", "worker-1"), {
        uid: "worker-1", role: "worker", roles: ["worker"], isActive: true, name: "Worker 1",
      }),
      setDoc(doc(db, "users", "worker-2"), {
        uid: "worker-2", role: "worker", roles: ["worker"], isActive: true, name: "Worker 2",
      }),
      // 겸직: 주거코치 + 지원인력 (대표 역할 coach)
      setDoc(doc(db, "users", "coach-worker-1"), {
        uid: "coach-worker-1", role: "coach", roles: ["coach", "worker"], isActive: true, name: "Coach Worker",
      }),
      // 레거시: roles 배열이 없는 단일 role 문서 (폴백 동작 확인용)
      setDoc(doc(db, "users", "legacy-worker"), {
        uid: "legacy-worker", role: "worker", isActive: true, name: "Legacy Worker",
      }),
      setDoc(doc(db, "clients", "assigned-client"), {
        name: "Assigned",
        assignedStaffIds: ["staff-1", "worker-1"],
        isActive: true,
      }),
      setDoc(doc(db, "clients", "other-client"), {
        name: "Other",
        assignedStaffIds: ["worker-2"],
        isActive: true,
      }),
      // 팀 열람 테스트용: staff-1은 1팀 소속(위 users 시드). team1은 담당 아님이지만 팀으로 열람 가능.
      setDoc(doc(db, "clients", "team1-client"), {
        name: "Team1", assignedStaffIds: [], isActive: true, team: "1팀",
      }),
      setDoc(doc(db, "clients", "team2-client"), {
        name: "Team2", assignedStaffIds: [], isActive: true, team: "2팀",
      }),
      setDoc(doc(db, "workerAvailability", "2026-06"), {
        id: "2026-06", year: 2026, month: 6,
        byWorker: { "worker-1": [{ date: "2026-06-10" }] },
        updatedBy: "admin-1", updatedAt: "2026-05-25T00:00:00.000Z",
      }),
      setDoc(doc(db, "workerAvailability", "weekly"), {
        byWorker: { "worker-1": { 1: [{ startTime: "09:00", endTime: "18:00" }] } },
        updatedBy: "admin-1", updatedAt: "2026-05-25T00:00:00.000Z",
      }),
      setDoc(doc(db, "schedules", "schedule-for-worker-2"), scheduleFor("other-client", "worker-2")),
      setDoc(doc(db, "schedules", "s1"), scheduleFor("assigned-client")),
      setDoc(doc(db, "schedules", "s-team1"), scheduleFor("team1-client", "worker-2")),
      setDoc(doc(db, "schedules", "s-team2"), scheduleFor("team2-client", "worker-2")),
      setDoc(doc(db, "todos", "todo-assigned"), todoFor("assigned-client")),
      setDoc(doc(db, "todos", "todo-other"), todoFor("other-client")),
      setDoc(doc(db, "todos", "todo-team1"), todoFor("team1-client")),
      setDoc(doc(db, "todos", "todo-center"), todoFor(null)),
      setDoc(doc(db, "houseCoachShifts", "shift-1"), shiftFor()),
      setDoc(doc(db, "patterns", "assigned-pattern"), {
        clientId: "assigned-client", isActive: true,
      }),
      setDoc(doc(db, "patterns", "other-pattern"), {
        clientId: "other-client", isActive: true,
      }),
      setDoc(doc(db, "scheduleMutationLocks", "date-2026-06-01"), {
        updatedAt: "2026-05-25T00:00:00.000Z",
      }),
      setDoc(doc(db, "scheduleMutationRateLimits", "staff-1"), {
        windowStartAt: "2026-06-05T03:00:00.000Z",
        attempts: 30,
      }),
      setDoc(doc(db, "scheduleScenarios", "scenario-admin"), {
        name: "관리자 초안",
        year: 2026,
        month: 8,
        snapshot: [],
        ownerId: "admin-1",
        createdBy: "admin-1",
        updatedBy: "admin-1",
        createdAt: "2026-07-20T00:00:00.000Z",
        updatedAt: "2026-07-20T00:00:00.000Z",
      }),
      setDoc(doc(db, "scheduleScenarios", "scenario-1"), {
        name: "직원A 휴가案",
        year: 2026,
        month: 8,
        snapshot: [],
        ownerId: "staff-1",
        createdBy: "staff-1",
        updatedBy: "staff-1",
        createdAt: "2026-07-20T00:00:00.000Z",
        updatedAt: "2026-07-20T00:00:00.000Z",
      }),
    ]);
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe("schedule and pattern permissions", () => {
  it("denies direct schedule and pattern writes because mutations use server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(addDoc(collection(adminDb, "schedules"), scheduleFor("other-client")));
    await assertFails(deleteDoc(doc(adminDb, "schedules", "s1")));
    await assertFails(deleteDoc(doc(staffDb, "schedules", "s1")));
    await assertFails(addDoc(collection(adminDb, "patterns"), {
      ...patternFor("other-client"),
      workerId: "worker-2",
      workerName: "Worker 2",
    }));
    await assertFails(addDoc(collection(staffDb, "patterns"), patternFor("assigned-client")));
  });

  it("denies staff moving schedules or todos outside their assigned client", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "schedules", "s1"), { clientId: "other-client" }));
    await assertFails(addDoc(collection(staffDb, "todos"), todoFor("other-client")));
    await assertFails(addDoc(collection(staffDb, "todos"), todoFor(null)));
  });

  it("requires staff pattern listeners to be constrained to assigned clients", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(staffDb, "patterns"),
      where("clientId", "in", ["assigned-client"]),
    )));
    await assertFails(getDocs(collection(staffDb, "patterns")));
  });
});

describe("schedule scenario permissions", () => {
  it("lets admin and the owner read scenarios but denies client writes", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    // scenario-1의 ownerId는 staff-1이다.
    await assertSucceeds(getDoc(doc(adminDb, "scheduleScenarios", "scenario-1")));
    await assertSucceeds(getDoc(doc(staffDb, "scheduleScenarios", "scenario-1")));
    // 사회복지사 목록 조회는 ownerId 조건을 함께 걸어야 통과한다.
    await assertSucceeds(getDocs(query(
      collection(staffDb, "scheduleScenarios"),
      where("ownerId", "==", "staff-1"),
      where("year", "==", 2026),
      where("month", "==", 8),
    )));
    // 조건 없는 목록 조회는 남의 문서가 섞이므로 거부된다.
    await assertFails(getDocs(query(
      collection(staffDb, "scheduleScenarios"),
      where("year", "==", 2026),
      where("month", "==", 8),
    )));
    // 쓰기는 서버 경계(/api/schedule-scenarios)만 — 클라이언트 직접 쓰기는 차단
    await assertFails(addDoc(collection(adminDb, "scheduleScenarios"), {
      name: "x", year: 2026, month: 8, snapshot: [],
    }));
    await assertFails(updateDoc(doc(staffDb, "scheduleScenarios", "scenario-1"), { name: "y" }));
    await assertFails(deleteDoc(doc(adminDb, "scheduleScenarios", "scenario-1")));
  });

  it("denies a social worker from reading someone else's scenario", async () => {
    // 스냅샷에 대상자·인력 이름과 시간이 통째로 들어 있어 담당 밖 정보가 새어나간다.
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(getDoc(doc(staffDb, "scheduleScenarios", "scenario-admin")));
    await assertFails(getDocs(query(
      collection(staffDb, "scheduleScenarios"),
      where("ownerId", "==", "admin-1"),
    )));
  });

  it("denies worker and coach from reading scenarios", async () => {
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    await assertFails(getDoc(doc(workerDb, "scheduleScenarios", "scenario-1")));
    await assertFails(getDoc(doc(coachDb, "scheduleScenarios", "scenario-1")));
  });
});

describe("staff read scope (담당 ∪ 팀)", () => {
  it("lets staff read assigned and own-team clients, schedules, and todos", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    // 담당 대상자·근무·할일 — 조회 허용
    await assertSucceeds(getDoc(doc(staffDb, "clients", "assigned-client")));
    await assertSucceeds(getDoc(doc(staffDb, "schedules", "s1")));
    await assertSucceeds(getDoc(doc(staffDb, "todos", "todo-assigned")));
    // 센터 공통(clientId 없음) 할일 — 사회복지사는 조회 허용
    await assertSucceeds(getDoc(doc(staffDb, "todos", "todo-center")));
    // 본인 팀(1팀) 대상자·근무·할일 — 담당이 아니어도 조회 허용
    await assertSucceeds(getDoc(doc(staffDb, "clients", "team1-client")));
    await assertSucceeds(getDoc(doc(staffDb, "schedules", "s-team1")));
    await assertSucceeds(getDoc(doc(staffDb, "todos", "todo-team1")));
    // 비담당·타 팀(2팀) 대상자·근무·할일 — 조회 거부
    await assertFails(getDoc(doc(staffDb, "clients", "other-client")));
    await assertFails(getDoc(doc(staffDb, "clients", "team2-client")));
    await assertFails(getDoc(doc(staffDb, "schedules", "schedule-for-worker-2")));
    await assertFails(getDoc(doc(staffDb, "schedules", "s-team2")));
    await assertFails(getDoc(doc(staffDb, "todos", "todo-other")));
  });

  it("constrains staff client listeners to assigned or own-team queries", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("assignedStaffIds", "array-contains", "staff-1"),
    )));
    // 본인 팀 쿼리 허용
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("team", "in", ["1팀"]),
    )));
    // 타 팀 쿼리는 거부(읽을 수 없는 문서 포함)
    await assertFails(getDocs(query(
      collection(staffDb, "clients"),
      where("team", "in", ["2팀"]),
    )));
    // 담당·팀 필터 없는 전체 목록 조회는 거부
    await assertFails(getDocs(collection(staffDb, "clients")));
  });

  // 근무 편집기(ScheduleModal·드래그·일괄 패널)가 중복 검사용으로 쓰는 조회다.
  // 날짜 범위만 건 무스코프 목록 조회는 담당 밖 문서를 포함하는 순간 쿼리 전체가 거부되므로,
  // 클라이언트는 반드시 대상자 스코프를 함께 걸어야 한다.
  it("constrains staff schedule listeners to assigned or own-team queries", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    // 담당 대상자로 좁힌 조회 — 허용
    await assertSucceeds(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "in", ["assigned-client"]),
      where("date", ">=", "2026-06-01"),
      where("date", "<=", "2026-06-30"),
    )));
    // 담당 ∪ 팀으로 좁힌 조회 — 허용
    await assertSucceeds(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "in", ["assigned-client", "team1-client"]),
    )));
    // 날짜 범위만 건 무스코프 조회 — 거부(담당 밖 근무가 범위에 들어온다)
    await assertFails(getDocs(query(
      collection(staffDb, "schedules"),
      where("date", ">=", "2026-06-01"),
      where("date", "<=", "2026-06-30"),
    )));
    await assertFails(getDocs(collection(staffDb, "schedules")));
  });

  // 위 테스트는 담당 대상자 1명 형태만 봤다. 런타임(ScheduleModal 중복검사)은
  // 담당 ∪ 팀 스코프에 날짜 범위와 orderBy를 함께 건다 — 그 형태를 그대로 고정한다.
  // (⚠ 에뮬레이터는 복합 인덱스를 강제하지 않으므로 이 테스트는 rules만 보증한다.)
  it("allows the staff mutation-validation query shape (assigned ∪ team + date range + orderBy)", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "in", ["assigned-client", "team1-client"]),
      where("date", ">=", "2026-05-31"),
      where("date", "<=", "2026-06-02"),
      orderBy("date"),
    )));
  });

  // 3차 최적화로 도입된 돌봄코치 연간 한도 조회(대상자 1명 + 서비스 고정) 형태.
  it("allows the staff care-coach annual query shape (clientId + service + date range)", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "==", "assigned-client"),
      where("service", "==", "돌봄코치"),
      where("date", ">=", "2025-12-31"),
      where("date", "<=", "2026-12-31"),
      orderBy("date"),
    )));
  });

  // 회귀 방지: 문서 접근 호출(get/exists) 상한은 **쿼리당 20회**다. 대상자 1명당 2회를 쓰면
  // `IN_QUERY_CHUNK_SIZE`(10) 가득 찬 청크에서 21회가 되어 쿼리 전체가 거부됐다 —
  // 담당 대상자 10명 이상인 사회복지사의 달력·할일·중복검사 조회가 모두 실패하던 실제 버그다.
  // 대상자당 1회로 줄였으므로 가득 찬 청크가 통과해야 한다.
  it("allows a full IN-chunk (10 clients) staff query within the rules get() budget", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (let i = 0; i < 10; i += 1) {
        // 담당·팀 두 경로를 섞는다 — 둘 다 같은 대상자 문서를 캐시로 공유해야 예산 안에 든다.
        await setDoc(doc(db, "clients", `bulk-${i}`), {
          name: `Bulk${i}`,
          assignedStaffIds: i % 2 === 0 ? ["staff-1"] : [],
          isActive: true,
          team: "1팀",
        });
        await setDoc(doc(db, "schedules", `bulk-s-${i}`), scheduleFor(`bulk-${i}`));
        await setDoc(doc(db, "todos", `bulk-t-${i}`), todoFor(`bulk-${i}`));
      }
    });
    const ids = Array.from({ length: 10 }, (_, i) => `bulk-${i}`);
    await assertSucceeds(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "in", ids),
      where("date", ">=", "2026-05-31"),
      where("date", "<=", "2026-06-02"),
      orderBy("date"),
    )));
    // 할일·패턴도 같은 헬퍼를 쓰므로 함께 고정한다.
    await assertSucceeds(getDocs(query(
      collection(staffDb, "todos"),
      where("clientId", "in", ids),
      where("date", ">=", "2026-05-31"),
      where("date", "<=", "2026-06-02"),
    )));
  });

  // 예산을 줄였어도 담당·팀 밖은 여전히 막혀야 한다(스코프 축소가 권한 완화가 아님을 고정).
  it("still denies a chunk that includes a client outside assigned ∪ team", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "in", ["assigned-client", "other-client"]),
    )));
  });

  it("still lets admin read all clients and schedules, but no longer the coach", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    await assertSucceeds(getDoc(doc(adminDb, "clients", "other-client")));
    await assertSucceeds(getDoc(doc(adminDb, "schedules", "schedule-for-worker-2")));
    // 주거코치는 서버 경계(/api/clients/search · /api/schedules/by-clients)로만 본다.
    await assertFails(getDoc(doc(coachDb, "clients", "other-client")));
    await assertFails(getDoc(doc(coachDb, "schedules", "schedule-for-worker-2")));
  });
});

describe("direct write schema validation", () => {
  it("denies direct todo writes because todos are mutated through server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(addDoc(collection(adminDb, "todos"), todoFor(null)));
    await assertFails(addDoc(collection(staffDb, "todos"), todoFor("assigned-client")));
    await assertFails(addDoc(collection(adminDb, "todos"), {
      ...todoFor(null),
      isDone: "false",
    }));
    await assertFails(addDoc(collection(staffDb, "todos"), {
      ...todoFor("assigned-client"),
      canSeeAdminNotes: true,
    }));
  });

  it("denies direct pattern writes even when fields are valid or malformed", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(addDoc(collection(adminDb, "patterns"), patternFor("other-client")));
    await assertFails(addDoc(collection(staffDb, "patterns"), patternFor("assigned-client")));
    await assertFails(addDoc(collection(staffDb, "patterns"), {
      ...patternFor("assigned-client"),
      skipHolidays: "no",
    }));
    await assertFails(addDoc(collection(adminDb, "patterns"), {
      ...patternFor("other-client"),
      payrollRate: 999999,
    }));
  });

  it("denies direct house coach shift writes because shifts are mutated through server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(addDoc(collection(adminDb, "houseCoachShifts"), shiftFor()));
    await assertFails(addDoc(collection(staffDb, "houseCoachShifts"), shiftFor()));
    await assertFails(addDoc(collection(adminDb, "houseCoachShifts"), {
      ...shiftFor(),
      breakMinutes: -30,
    }));
    await assertFails(addDoc(collection(staffDb, "houseCoachShifts"), {
      ...shiftFor(),
      privateRate: 1000000,
    }));
  });

  it("denies direct unit price writes because unit prices are mutated through server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();

    await assertFails(addDoc(collection(adminDb, "unitPrices"), unitPriceFor()));
    await assertFails(addDoc(collection(adminDb, "unitPrices"), {
      ...unitPriceFor(),
      maxMinutes: 10,
    }));
    await assertFails(addDoc(collection(adminDb, "unitPrices"), {
      ...unitPriceFor(),
      internalMemo: "secret",
    }));
  });

  // 가용성 문서 1건에 **전 인력의 근무 불가와 사유**가 들어 있다. 근무표를 짜는 사람은
  // 봐야 하지만, 주거코치·지원인력에게 열면 인력 명단 열거와 남의 개인 사정 열람이
  // 한 번에 일어난다.
  it("lets schedule editors read worker availability but hides it from coaches and workers", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();

    await assertSucceeds(getDoc(doc(adminDb, "workerAvailability", "2026-06")));
    await assertSucceeds(getDoc(doc(staffDb, "workerAvailability", "2026-06")));
    await assertSucceeds(getDoc(doc(staffDb, "workerAvailability", "weekly")));

    await assertFails(getDoc(doc(coachDb, "workerAvailability", "2026-06")));
    await assertFails(getDoc(doc(workerDb, "workerAvailability", "2026-06")));
    await assertFails(getDoc(doc(workerDb, "workerAvailability", "weekly")));
    // 본인 문서를 콕 집는 것도 막는다 — 문서가 인력별로 나뉘어 있지 않다.
    await assertFails(getDocs(collection(workerDb, "workerAvailability")));
  });

  // 한 문서를 여럿이 나눠 쓰므로 브라우저가 직접 쓰면 남의 인력 항목을 통째로 덮는다.
  it("denies direct worker availability writes because they are mutated through the server API", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(setDoc(doc(adminDb, "workerAvailability", "2026-07"), {
      id: "2026-07", year: 2026, month: 7, byWorker: {},
      updatedBy: "admin-1", updatedAt: "2026-06-25T00:00:00.000Z",
    }));
    await assertFails(setDoc(doc(staffDb, "workerAvailability", "weekly"), {
      byWorker: { "worker-1": {} },
      updatedBy: "staff-1", updatedAt: "2026-06-25T00:00:00.000Z",
    }));
    await assertFails(deleteDoc(doc(adminDb, "workerAvailability", "2026-06")));
  });

  it("denies direct staff attendance writes because attendance is mutated through server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(addDoc(collection(adminDb, "staffAttendance"), staffAttendanceFor()));
    await assertFails(addDoc(collection(staffDb, "staffAttendance"), staffAttendanceFor()));
    await assertFails(addDoc(collection(adminDb, "staffAttendance"), {
      ...staffAttendanceFor(),
      type: "vacation-with-pay",
    }));
    await assertFails(addDoc(collection(adminDb, "staffAttendance"), {
      ...staffAttendanceFor(),
      privateMemo: "salary-sensitive",
    }));
  });

  it("denies direct monthly rate writes because rates are mutated through server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();

    await assertFails(setDoc(doc(adminDb, "monthlyRates", "payroll-2026-06"), {
      scope: "payroll",
      year: 2026,
      month: 6,
      defaultRate: 12000,
      rates: { "worker-1": 15000 },
      createdAt: "2026-05-25T00:00:00.000Z",
      updatedAt: "2026-05-25T00:00:00.000Z",
    }));
    await assertFails(addDoc(collection(adminDb, "monthlyRates"), {
      scope: "selfPay",
      year: 2026,
      month: 6,
      defaultRate: 9000,
      rates: {},
      createdAt: "2026-05-25T00:00:00.000Z",
    }));
  });

  it("denies direct holiday and settings writes because mutations use server APIs", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();

    await assertFails(setDoc(doc(adminDb, "holidays", "2026-01-01"), {
      name: "신정",
    }));
    await assertFails(setDoc(doc(adminDb, "settings", "apiConfig"), {
      holidayApiKey: "secret",
    }));
  });

  it("keeps the housing coach out of client, schedule and todo data entirely", async () => {
    // 주거코치는 대상자 데이터를 **직접** 읽지 않는다. 예전에는 조건 없이 전체를 읽어
    // 바우처·장기요양 금액이 든 문서를 센터 전원분 볼 수 있었다. 지금은 열거도 단건도 막고
    // `/api/clients/search`·`/api/schedules/by-clients` 서버 경계만 남긴다.
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();

    await assertFails(getDoc(doc(coachDb, "clients", "assigned-client")));
    await assertFails(getDocs(collection(coachDb, "clients")));
    await assertFails(getDoc(doc(coachDb, "schedules", "s1")));
    await assertFails(getDocs(collection(coachDb, "schedules")));
    await assertFails(getDoc(doc(coachDb, "todos", "todo-assigned")));
    await assertFails(getDocs(collection(coachDb, "todos")));
    // 센터 공통 할일도 보지 않는다.
    await assertFails(getDoc(doc(coachDb, "todos", "todo-center")));
  });

  it("keeps the housing coach's own roster and shared reference data readable", async () => {
    // 좁히는 것은 대상자 데이터뿐이다 — 본인 업무 데이터와 공용 참조는 그대로 읽는다.
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    await assertSucceeds(getDocs(collection(coachDb, "houseCoachShifts")));
    await assertSucceeds(getDoc(doc(coachDb, "settings", "houseCoachConfig")));
  });

  it("scopes the calendar dirty signal to roles that can be scoped, and never lets it be written", async () => {
    // 달력이 실시간으로 듣는 "이 대상자가 바뀌었다" 신호. 담당·팀 판정이 되는 역할만 듣는다 —
    // 주거코치·지원인력에게 열면 대상자 명단을 열거하는 통로가 된다.
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "scheduleVersions", "assigned-client"), { clientId: "assigned-client", version: 3 });
      await setDoc(doc(db, "scheduleVersions", "other-client"), { clientId: "other-client", version: 1 });
    });

    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDoc(doc(adminDb, "scheduleVersions", "other-client")));

    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDoc(doc(staffDb, "scheduleVersions", "assigned-client")));
    // 담당 밖 대상자는 단건도, 그 문서가 섞인 `in` 쿼리도 거부된다(쿼리 전체가 막힌다).
    await assertFails(getDoc(doc(staffDb, "scheduleVersions", "other-client")));
    await assertFails(getDocs(query(
      collection(staffDb, "scheduleVersions"),
      where("clientId", "in", ["assigned-client", "other-client"]),
    )));
    await assertSucceeds(getDocs(query(
      collection(staffDb, "scheduleVersions"),
      where("clientId", "in", ["assigned-client"]),
    )));

    for (const uid of ["coach-1", "worker-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "scheduleVersions", "assigned-client")));
    }
    await assertFails(
      setDoc(doc(adminDb, "scheduleVersions", "assigned-client"), { clientId: "assigned-client", version: 9 }),
    );
  });

  it("keeps the worker directory readable by center viewers only and never writable", async () => {
    // users를 낱개로 읽던 것을 대신하는 요약 문서 — 읽기 범위가 users list 규칙보다 넓어지면 안 된다.
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "directories", "workers"), {
        entries: { "worker-1": { name: "인력", roles: ["worker"] } },
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
    });

    for (const uid of ["admin-1", "staff-1", "coach-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertSucceeds(getDoc(doc(db, "directories", "workers")));
    }
    // 지원인력은 인력 디렉터리를 볼 화면이 없다 — 원본 users list 규칙과 같게 막는다.
    await assertFails(
      getDoc(doc(getTestEnv().authenticatedContext("worker-1").firestore(), "directories", "workers")),
    );
    await assertFails(
      setDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "directories", "workers"), {
        entries: {},
      }),
    );
  });

  it("keeps the client directory summary server-only — 이름 열거 통로가 되면 안 된다", async () => {
    // 검색 API가 읽는 요약에는 센터 전 대상자의 이름·팀이 들어 있다. 직접 읽게 두면
    // clients를 담당 ∪ 팀으로 좁힌 것과 주거코치의 "검색만" 경계가 한 번에 무너진다.
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "directories", "clients"), {
        entries: { "assigned-client": { name: "대상자", team: "1팀" } },
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
    });

    for (const uid of ["admin-1", "staff-1", "coach-1", "worker-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "directories", "clients")));
    }
  });

  it("lets every active role read the holiday index but never write it", async () => {
    // 달력이 낱개 공휴일 대신 읽는 연 1건짜리 파생 문서 — 원본과 같은 읽기 범위여야 한다.
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "holidayIndex", "2026"), {
        dates: { "2026-01-01": "신정" },
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
    });

    for (const uid of ["admin-1", "staff-1", "coach-1", "worker-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertSucceeds(getDoc(doc(db, "holidayIndex", "2026")));
    }
    await assertFails(
      setDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "holidayIndex", "2026"), {
        dates: {},
      }),
    );
    await assertFails(getDoc(doc(getTestEnv().unauthenticatedContext().firestore(), "holidayIndex", "2026")));
  });

  it("allows staff and coach to read house coach config while other settings stay admin-only", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "settings", "houseCoachConfig"), { presets: [], coachParams: {} });
      await setDoc(doc(db, "settings", "apiConfig"), { holidayApiKey: "secret" });
    });
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();

    await assertSucceeds(getDoc(doc(staffDb, "settings", "houseCoachConfig")));
    await assertSucceeds(getDoc(doc(coachDb, "settings", "houseCoachConfig")));
    await assertFails(getDoc(doc(workerDb, "settings", "houseCoachConfig")));
    // API 키 등 다른 settings 문서는 여전히 admin 전용 읽기
    await assertFails(getDoc(doc(staffDb, "settings", "apiConfig")));
    // 쓰기는 역할과 무관하게 서버 경계(/api/house-coach-config)만 가능
    await assertFails(setDoc(doc(staffDb, "settings", "houseCoachConfig"), { presets: [], coachParams: {} }));
    await assertFails(setDoc(doc(coachDb, "settings", "houseCoachConfig"), { presets: [], coachParams: {} }));
  });
});

describe("read-only roles and audit boundary", () => {
  it("limits non-admin user list queries to active worker and coach directory records", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(staffDb, "users"),
      where("roles", "array-contains-any", ["worker", "coach"]),
      where("isActive", "==", true),
    )));
    await assertSucceeds(getDocs(query(
      collection(staffDb, "users"),
      where("roles", "array-contains", "worker"),
      where("isActive", "==", true),
    )));
    await assertFails(getDocs(collection(staffDb, "users")));
    await assertFails(getDocs(query(
      collection(staffDb, "users"),
      where("roles", "array-contains-any", ["admin", "staff"]),
      where("isActive", "==", true),
    )));
  });

  it("limits non-admin single user get to self or active worker/coach directory records", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    // 본인 문서와 활성 worker/coach 문서는 조회 가능
    await assertSucceeds(getDoc(doc(staffDb, "users", "staff-1")));
    await assertSucceeds(getDoc(doc(staffDb, "users", "worker-1")));
    await assertSucceeds(getDoc(doc(staffDb, "users", "coach-1")));
    // admin·다른 staff 문서 단건 조회는 차단 (uid 기반 PII 노출 봉쇄)
    await assertFails(getDoc(doc(staffDb, "users", "admin-1")));
    // admin은 전체 단건 조회 가능
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDoc(doc(adminDb, "users", "staff-1")));
  });

  it("gives a dual-role coach+worker the shift roster but not other people's schedules", async () => {
    const coachWorkerDb = getTestEnv().authenticatedContext("coach-worker-1").firestore();
    // 주거코치 근무표는 coach 권한으로 그대로 조회 가능하다.
    await assertSucceeds(getDoc(doc(coachWorkerDb, "houseCoachShifts", "shift-1")));
    // 근무는 이제 coach 권한으로 열리지 않는다 — worker 권한(본인 근무 + 담당 대상자)만 남는다.
    await assertFails(getDoc(doc(coachWorkerDb, "schedules", "schedule-for-worker-2")));
    // 겸직자도 디렉터리에 노출됨 (coach 사용자가 조회)
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(coachDb, "users"),
      where("roles", "array-contains-any", ["worker", "coach"]),
      where("isActive", "==", true),
    )));
  });

  // 홈(오늘~7일) 근무 구독의 축(A6-004). 주거코치+지원인력 겸직은 schedules를 worker 분기로만 읽는다 —
  // workerId 조건 없는 `clientId in …`은 담당 대상자에 남의 근무가 한 건만 있어도 쿼리 전체가 거부되고,
  // `subscribeSchedulesByDateRangeForUser`가 고르는 본인 workerId 축은 통과해야 한다.
  it("lets a coach+worker read home schedules only on the own-worker axis", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "clients", "cw-client"), {
        name: "CW", assignedStaffIds: ["coach-worker-1", "worker-2"], isActive: true,
      });
      await setDoc(doc(db, "schedules", "cw-own"), scheduleFor("cw-client", "coach-worker-1"));
      await setDoc(doc(db, "schedules", "cw-other"), scheduleFor("cw-client", "worker-2"));
    });
    const coachWorkerDb = getTestEnv().authenticatedContext("coach-worker-1").firestore();
    const homeRange = [where("date", ">=", "2026-06-01"), where("date", "<=", "2026-06-08"), orderBy("date"), orderBy("startTime")];
    await assertFails(getDocs(query(
      collection(coachWorkerDb, "schedules"),
      where("clientId", "in", ["cw-client"]),
      ...homeRange,
    )));
    await assertSucceeds(getDocs(query(
      collection(coachWorkerDb, "schedules"),
      where("workerId", "==", "coach-worker-1"),
      where("clientId", "in", ["cw-client"]),
      ...homeRange,
    )));
  });

  it("denies coach writing a house coach shift", async () => {
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    await assertFails(addDoc(collection(coachDb, "houseCoachShifts"), shiftFor()));
  });

  it("allows constrained worker schedule reads and blocks unassigned schedule data", async () => {
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(workerDb, "schedules"),
      where("workerId", "==", "worker-1"),
      where("clientId", "in", ["assigned-client"]),
      where("date", ">=", "2026-06-01"),
      where("date", "<=", "2026-06-30"),
    )));
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "schedules", "malicious-worker-assignment"), scheduleFor("other-client", "worker-1"));
    });
    await assertFails(getDoc(doc(workerDb, "schedules", "schedule-for-worker-2")));
    await assertFails(getDoc(doc(workerDb, "schedules", "malicious-worker-assignment")));
    await assertFails(getDoc(doc(workerDb, "houseCoachShifts", "shift-1")));
  });

  it("limits monthly rate reads to admins", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "monthlyRates", "payroll-2026-06"), {
        scope: "payroll",
        year: 2026,
        month: 6,
        defaultRate: 12000,
        rates: {},
        createdAt: "2026-05-25T00:00:00.000Z",
        updatedAt: "2026-05-25T00:00:00.000Z",
      });
    });

    await assertSucceeds(getDoc(doc(adminDb, "monthlyRates", "payroll-2026-06")));
    await assertFails(getDoc(doc(staffDb, "monthlyRates", "payroll-2026-06")));
  });

  it("denies clients creating audit log records", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertFails(addDoc(collection(adminDb, "auditLogs"), {
      action: "create",
      resource: "schedules",
      userId: "admin-1",
      timestamp: "2026-05-25T00:00:00.000Z",
    }));
  });

  it("denies all client access to server-only mutation guard documents", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(getDoc(doc(adminDb, "scheduleMutationLocks", "date-2026-06-01")));
    await assertFails(deleteDoc(doc(adminDb, "scheduleMutationLocks", "date-2026-06-01")));
    await assertFails(setDoc(doc(adminDb, "scheduleMutationLocks", "date-2026-06-02"), {
      updatedAt: "2026-05-25T00:00:00.000Z",
    }));
    await assertFails(getDoc(doc(adminDb, "scheduleMutationRateLimits", "staff-1")));
    await assertFails(deleteDoc(doc(adminDb, "scheduleMutationRateLimits", "staff-1")));
    await assertFails(setDoc(doc(staffDb, "scheduleMutationRateLimits", "staff-1"), {
      windowStartAt: "2026-06-05T03:00:00.000Z",
      attempts: 0,
    }));
  });
});

describe("client assignment permissions", () => {
  it("denies staff removing their own client assignment", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "clients", "assigned-client"), {
      assignedStaffIds: ["worker-1"],
    }));
  });

  it("denies staff changing any client assignments", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "clients", "assigned-client"), {
      assignedStaffIds: ["staff-1", "worker-1", "worker-2"],
    }));
  });

  it("denies staff deactivating an assigned client", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "clients", "assigned-client"), {
      isActive: false,
    }));
  });

  it("denies staff editing service settings directly", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "clients", "assigned-client"), {
      serviceLimits: { 활동지원: 40 },
      활동지원InitialCarryover: 5.5,
      updatedAt: "2026-05-25T00:00:00.000Z",
    }));
  });

  it("denies malformed care coach annual limits from staff", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "clients", "assigned-client"), {
      돌봄코치AnnualLimit: "unlimited",
      updatedAt: "2026-05-25T00:00:00.000Z",
    }));
    await assertFails(updateDoc(doc(staffDb, "clients", "assigned-client"), {
      돌봄코치AnnualLimit: -1,
      updatedAt: "2026-05-25T00:00:00.000Z",
    }));
  });

  it("denies admins writing clients directly outside the server API", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertFails(addDoc(collection(adminDb, "clients"), {
      name: "New Client",
      assignedStaffIds: ["staff-1"],
      isActive: true,
      createdAt: "2026-05-25T00:00:00.000Z",
    }));
    await assertFails(updateDoc(doc(adminDb, "clients", "assigned-client"), {
      name: "Changed Client",
      updatedAt: "2026-05-25T00:00:00.000Z",
    }));
    await assertFails(deleteDoc(doc(adminDb, "clients", "assigned-client")));
  });
});
