// tests/firestore/firestore.rules.test.ts
import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc, where } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { RULES_CHECKED_IN_CHUNK_SIZE } from "@/domain/shared/inQueryChunk";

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
    // `subscribeScopedClients`의 모양 — 담당·팀 축마다 활성 조건을 함께 건다.
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("assignedStaffIds", "array-contains", "staff-1"),
      where("isActive", "==", true),
    )));
    // 본인 팀 쿼리 허용
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("team", "in", ["1팀"]),
      where("isActive", "==", true),
    )));
    // 활성 조건이 없으면 지운 대상자가 섞일 수 있어 거부된다(B5-012).
    await assertFails(getDocs(query(
      collection(staffDb, "clients"),
      where("assignedStaffIds", "array-contains", "staff-1"),
    )));
    // 타 팀 쿼리는 거부(읽을 수 없는 문서 포함)
    await assertFails(getDocs(query(
      collection(staffDb, "clients"),
      where("team", "in", ["2팀"]),
      where("isActive", "==", true),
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

  // 회귀 방지: 대상자 1명당 exists + get 2회를 쓰면 10명 청크가 21회가 되어 쿼리 전체가 거부됐다 —
  // 담당 대상자 10명 이상인 사회복지사의 달력·할일·중복검사 조회가 모두 실패하던 실제 버그다(2026-08-12).
  // 대상자당 1회로 줄였으므로 브라우저 청크(`RULES_CHECKED_IN_CHUNK_SIZE`)가 가득 차도 통과해야 한다.
  // ⚠️ 운영의 쿼리 접근 호출 상한은 10회(Firestore 문서)인데 에뮬레이터는 20회까지 통과시킨다 — 이 테스트는 rules의
  // 판정만 보증하고, 1 + 청크 ≤ 10은 `src/domain/shared/inQueryChunk.test.ts`가 고정한다(B5-024).
  it("allows a full browser IN-chunk staff query within the rules get() budget", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (let i = 0; i < RULES_CHECKED_IN_CHUNK_SIZE; i += 1) {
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
    const ids = Array.from({ length: RULES_CHECKED_IN_CHUNK_SIZE }, (_, i) => `bulk-${i}`);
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

  // 가용성 문서 1건에 **전 인력의 근무 불가와 사유**가 들어 있다. 화면은 서버 API로만 받으므로 브라우저 직접 읽기는
  // 관리자·사회복지사도 닫는다 — 쓰지 않는 허용은 새는 길만 된다(설계 D3-06).
  it("denies direct worker availability reads to every role because screens read it through the server API", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();

    await assertFails(getDoc(doc(adminDb, "workerAvailability", "2026-06")));
    await assertFails(getDoc(doc(staffDb, "workerAvailability", "2026-06")));
    await assertFails(getDoc(doc(staffDb, "workerAvailability", "weekly")));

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
    // users를 낱개로 읽던 것을 대신하는 요약 문서 — staff·coach가 인력 목록을 보는 유일한 경로다
    // (users 읽기는 본인·admin만, B5-003). 지원인력에게까지 넓어지면 안 된다.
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
    // 지원인력은 인력 디렉터리를 볼 화면이 없다 — 막는다.
    await assertFails(
      getDoc(doc(getTestEnv().authenticatedContext("worker-1").firestore(), "directories", "workers")),
    );
    await assertFails(
      setDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "directories", "workers"), {
        entries: {},
      }),
    );
  });

  it("keeps the client directory summary admin-only — 이름 열거 통로가 되면 안 된다", async () => {
    // 검색 API가 읽는 요약에는 센터 전 대상자의 이름·팀이 들어 있다. 관리자 아닌 역할이 직접 읽게 두면
    // clients를 담당 ∪ 팀으로 좁힌 것과 주거코치의 "검색만" 경계가 한 번에 무너진다.
    // 관리자는 clients 원본을 전부 읽으므로 이 요약으로 새로 드러나는 것이 없다 — 관리자 홈이 쓴다(A6-084).
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "directories", "clients"), {
        entries: { "assigned-client": { name: "대상자", team: "1팀" } },
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
    });

    await assertSucceeds(getDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "directories", "clients")));
    for (const uid of ["staff-1", "coach-1", "worker-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "directories", "clients")));
    }
    // 쓰기는 관리자도 막는다 — 원본과 같은 transaction에서 서버만 갱신한다.
    await assertFails(
      setDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "directories", "clients"), { entries: {} }),
    );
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
      await setDoc(doc(db, "settings", "houseCoachConfig"), { presets: [] });
      await setDoc(doc(db, "settings", "houseCoachPayroll"), { coachParams: { "coach-1": { dailyContractHours: 8, weeklyRestEligible: true } } });
      await setDoc(doc(db, "settings", "apiConfig"), { holidayApiKey: "secret" });
    });
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();

    await assertSucceeds(getDoc(doc(staffDb, "settings", "houseCoachConfig")));
    await assertSucceeds(getDoc(doc(coachDb, "settings", "houseCoachConfig")));
    await assertFails(getDoc(doc(workerDb, "settings", "houseCoachConfig")));
    // 코치별 급여 파라미터는 근무 코드와 다른 문서라 admin만 읽는다(설계 D3-06).
    await assertSucceeds(getDoc(doc(adminDb, "settings", "houseCoachPayroll")));
    await assertFails(getDoc(doc(staffDb, "settings", "houseCoachPayroll")));
    await assertFails(getDoc(doc(coachDb, "settings", "houseCoachPayroll")));
    await assertFails(getDoc(doc(workerDb, "settings", "houseCoachPayroll")));
    // 다른 settings 문서는 여전히 admin 전용 읽기
    await assertFails(getDoc(doc(staffDb, "settings", "staffLeaveEntitlements")));
    await assertFails(getDoc(doc(staffDb, "settings", "apiConfig")));
    // 쓰기는 역할과 무관하게 서버 경계(/api/house-coach-config)만 가능
    await assertFails(setDoc(doc(staffDb, "settings", "houseCoachConfig"), { presets: [], coachParams: {} }));
    await assertFails(setDoc(doc(coachDb, "settings", "houseCoachConfig"), { presets: [], coachParams: {} }));
    await assertFails(setDoc(doc(adminDb, "settings", "houseCoachPayroll"), { coachParams: {} }));
  });

  // 팀 목록은 팀을 고르는 관리 화면(대상자·계정·팀 편집 — 관리자·사회복지사)만 읽는다(설계 D3-06).
  it("lets only admins and staff read the team list", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "settings", "teamConfig"), { teams: ["1팀"] });
    });
    for (const uid of ["admin-1", "staff-1"]) {
      await assertSucceeds(getDoc(doc(getTestEnv().authenticatedContext(uid).firestore(), "settings", "teamConfig")));
    }
    for (const uid of ["coach-1", "worker-1"]) {
      await assertFails(getDoc(doc(getTestEnv().authenticatedContext(uid).firestore(), "settings", "teamConfig")));
    }
    await assertFails(setDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "settings", "teamConfig"), { teams: [] }));
  });
});

// B5-027: 공휴일 API 키는 서버만 쓴다. 예전에는 관리자 화면이 settings/apiConfig를 직접 읽어 키 원문을 입력칸에 채웠다 —
// 지금은 저장 여부만 `GET /api/holidays/api-key`로 받는다. 관리자(겸직·레거시 폴백 포함)도 브라우저로는 읽지 못한다.
describe("holiday API key document", () => {
  it("denies every browser read of settings/apiConfig — admin included", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "settings", "apiConfig"), { holidayApiKey: "secret" });
      await setDoc(doc(db, "settings", "staffLeaveEntitlements"), { byStaff: {} });
      await setDoc(doc(db, "users", "legacy-admin"), { uid: "legacy-admin", role: "admin", isActive: true, name: "Legacy Admin" });
      await setDoc(doc(db, "users", "worker-admin"), {
        uid: "worker-admin", role: "worker", roles: ["worker", "admin"], isActive: true, name: "Worker Admin",
      });
    });
    for (const uid of ["admin-1", "legacy-admin", "worker-admin", "staff-1", "coach-1", "worker-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "settings", "apiConfig")));
    }
    await assertFails(getDoc(doc(getTestEnv().unauthenticatedContext().firestore(), "settings", "apiConfig")));
    // 다른 관리자 설정은 그대로 관리자가 읽는다 — 키 문서만 닫았다.
    await assertSucceeds(getDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "settings", "staffLeaveEntitlements")));
    await assertSucceeds(getDoc(doc(getTestEnv().authenticatedContext("worker-admin").firestore(), "settings", "staffLeaveEntitlements")));
  });
});

describe("read-only roles and audit boundary", () => {
  // 인력 목록은 `directories/workers` 1건으로 본다 — users 목록 조회는 admin만(B5-003, 아래 재현 승격 참고).
  it("keeps non-admin user list queries closed — the worker directory is the only list path", async () => {
    for (const uid of ["staff-1", "coach-1", "worker-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertFails(getDocs(query(
        collection(db, "users"),
        where("roles", "array-contains-any", ["worker", "coach"]),
        where("isActive", "==", true),
      )));
      await assertFails(getDocs(collection(db, "users")));
    }
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(adminDb, "users"),
      where("roles", "array-contains-any", ["admin", "staff"]),
    )));
  });

  it("limits non-admin single user get to the user's own document", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDoc(doc(staffDb, "users", "staff-1")));
    // 다른 사용자 문서는 역할과 무관하게 차단 (uid 기반 loginId·email 노출 봉쇄)
    await assertFails(getDoc(doc(staffDb, "users", "worker-1")));
    await assertFails(getDoc(doc(staffDb, "users", "coach-1")));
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
    // 겸직자도 인력 목록에 보인다 — coach는 users가 아니라 디렉터리 요약으로 본다.
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "directories", "workers"), {
        entries: { "coach-worker-1": { name: "Coach Worker", roles: ["coach", "worker"] } },
        complete: true,
      });
    });
    const coachDb = getTestEnv().authenticatedContext("coach-1").firestore();
    await assertSucceeds(getDoc(doc(coachDb, "directories", "workers")));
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

  it("denies all client access to read meter days — the card reads them through /api/admin/read-meter (설계 D7-03)", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();

    await assertFails(getDoc(doc(adminDb, "readMeter", "2026-12-14")));
    await assertFails(getDocs(collection(adminDb, "readMeter")));
    await assertFails(setDoc(doc(adminDb, "readMeter", "2026-12-14"), { server: { "POST /api/schedules": 1 } }));
    await assertFails(setDoc(doc(staffDb, "readMeter", "2026-12-14"), { browser: { teamConfig: { first: 1, changes: 0 } } }));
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

// ─────────────────────────────────────────────────────────────────────────────
// A3-021 — 기본 거부가 실제로 거부하는지. 분석(B5 §3.1)이 에뮬레이터로 확인했지만 테스트가 고정하지
// 않던 세 가지다: 비활성 사용자, 자기 역할 승격, roles 배열이 없는 레거시 문서의 role 폴백.
// ─────────────────────────────────────────────────────────────────────────────
describe("A3-021 — inactive users, self role edits and the legacy role fallback", () => {
  // `rolesOf()`는 `roles`가 없으면 `[role]`로 폴백한다. 시드의 `legacy-worker`가 그 문서다 —
  // 다른 단언보다 먼저, 이 계정이 **지원인력으로** 동작한다는 것을 고정한다.
  it("treats a role-only legacy document as that role through the rolesOf() fallback", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "clients", "legacy-client"), {
        name: "Legacy", assignedStaffIds: ["legacy-worker"], isActive: true,
      });
      await setDoc(doc(db, "schedules", "legacy-own"), scheduleFor("legacy-client", "legacy-worker"));
      await setDoc(doc(db, "schedules", "legacy-other"), scheduleFor("legacy-client", "worker-2"));
    });
    const legacyDb = getTestEnv().authenticatedContext("legacy-worker").firestore();

    // 지원인력 권한: 본인 문서·활성 전원 참조(단가)·본인 근무(지원인력 축 쿼리 — 담당 판정은 rules 안의 대상자 get)
    await assertSucceeds(getDoc(doc(legacyDb, "users", "legacy-worker")));
    await assertSucceeds(getDoc(doc(legacyDb, "unitPrices", "any")));
    await assertSucceeds(getDoc(doc(legacyDb, "schedules", "legacy-own")));
    await assertSucceeds(getDocs(query(
      collection(legacyDb, "schedules"),
      where("workerId", "==", "legacy-worker"),
      where("clientId", "in", ["legacy-client"]),
    )));
    // 그 이상은 아니다: 남의 근무, 담당 대상자 문서(요약은 /api/clients/mine — B5-011), 인력 디렉터리, 근무 불가,
    // 팀 목록, 다른 사용자 문서
    await assertFails(getDoc(doc(legacyDb, "settings", "teamConfig")));
    await assertFails(getDoc(doc(legacyDb, "schedules", "legacy-other")));
    await assertFails(getDoc(doc(legacyDb, "clients", "legacy-client")));
    await assertFails(getDoc(doc(legacyDb, "directories", "workers")));
    await assertFails(getDoc(doc(legacyDb, "workerAvailability", "2026-06")));
    await assertFails(getDoc(doc(legacyDb, "users", "worker-1")));
  });

  // 폴백은 `roles` 키가 **없을 때만**이다. 키가 있으면 그 값만 본다 — 빈 배열이면 어떤 역할도 아니다.
  // domain의 `getUserRoles`는 이 문서를 admin으로 읽는다(A2-059). 규칙이 더 엄격한 쪽이라 상승은 없다.
  it("falls back to role only when the roles key is absent — an empty roles array grants nothing", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "users", "legacy-admin"), {
        uid: "legacy-admin", role: "admin", isActive: true, name: "Legacy Admin",
      });
      await setDoc(doc(db, "users", "empty-roles-admin"), {
        uid: "empty-roles-admin", role: "admin", roles: [], isActive: true, name: "Empty Roles",
      });
    });
    const legacyAdminDb = getTestEnv().authenticatedContext("legacy-admin").firestore();
    await assertSucceeds(getDoc(doc(legacyAdminDb, "clients", "other-client")));
    await assertSucceeds(getDoc(doc(legacyAdminDb, "settings", "staffLeaveEntitlements")));

    const emptyRolesDb = getTestEnv().authenticatedContext("empty-roles-admin").firestore();
    await assertFails(getDoc(doc(emptyRolesDb, "clients", "other-client")));
    await assertFails(getDoc(doc(emptyRolesDb, "settings", "staffLeaveEntitlements")));
    await assertFails(getDoc(doc(emptyRolesDb, "directories", "workers")));
  });

  // 승인 대기·비활성화된 계정. 앱 틀이 '다시 시도'·'로그아웃' 안내를 띄우려면 **본인 문서**는 읽혀야 하고
  // (auth-context), 그 밖의 모든 것은 역할과 무관하게 막혀야 한다.
  it("denies an inactive user everything but their own user document, whatever their roles", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "users", "inactive-admin"), {
        uid: "inactive-admin", role: "admin", roles: ["admin"], isActive: false, name: "Gone Admin",
      });
      await setDoc(doc(db, "users", "inactive-staff"), {
        uid: "inactive-staff", role: "staff", roles: ["staff", "worker"], isActive: false, name: "Gone Staff",
        teams: ["1팀"],
      });
      await setDoc(doc(db, "clients", "inactive-staff-client"), {
        name: "Was Mine", assignedStaffIds: ["inactive-staff"], isActive: true, team: "1팀",
      });
      await setDoc(doc(db, "schedules", "inactive-staff-own"), scheduleFor("inactive-staff-client", "inactive-staff"));
      await setDoc(doc(db, "directories", "workers"), { entries: {}, complete: true });
    });

    for (const uid of ["inactive-admin", "inactive-staff"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertSucceeds(getDoc(doc(db, "users", uid)));
      await assertFails(getDoc(doc(db, "clients", "inactive-staff-client")));
      await assertFails(getDoc(doc(db, "schedules", "inactive-staff-own")));
      await assertFails(getDoc(doc(db, "todos", "todo-center")));
      await assertFails(getDoc(doc(db, "settings", "teamConfig")));
      await assertFails(getDoc(doc(db, "unitPrices", "any")));
      await assertFails(getDoc(doc(db, "directories", "workers")));
      await assertFails(getDoc(doc(db, "users", "worker-1")));
      await assertFails(getDocs(collection(db, "users")));
    }
    // 사용자 문서가 아예 없는 인증 계정·무인증도 같다.
    for (const db of [
      getTestEnv().authenticatedContext("no-user-doc").firestore(),
      getTestEnv().unauthenticatedContext().firestore(),
    ]) {
      await assertFails(getDoc(doc(db, "settings", "teamConfig")));
      await assertFails(getDoc(doc(db, "clients", "assigned-client")));
      await assertFails(getDoc(doc(db, "users", "worker-1")));
    }
  });

  // 권한의 정본이 users 문서라 자기 문서를 고칠 수 있으면 끝이다. 역할·활성 상태·소속은 `/api/admin/*`만 바꾼다.
  it("denies every direct users write — including promoting or reactivating yourself", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "users", "inactive-worker"), {
        uid: "inactive-worker", role: "worker", roles: ["worker"], isActive: false, name: "Paused",
      });
    });
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    await assertFails(updateDoc(doc(workerDb, "users", "worker-1"), { roles: ["worker", "admin"] }));
    await assertFails(updateDoc(doc(workerDb, "users", "worker-1"), { role: "admin" }));
    await assertFails(setDoc(doc(workerDb, "users", "worker-1"), {
      uid: "worker-1", role: "admin", roles: ["admin"], isActive: true, name: "Worker 1",
    }));
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(updateDoc(doc(staffDb, "users", "staff-1"), { roles: ["staff", "admin"] }));
    await assertFails(updateDoc(doc(staffDb, "users", "staff-1"), { teams: ["1팀", "2팀"] }));
    await assertFails(updateDoc(doc(staffDb, "users", "worker-1"), { memo: "x" }));
    const inactiveDb = getTestEnv().authenticatedContext("inactive-worker").firestore();
    await assertFails(updateDoc(doc(inactiveDb, "users", "inactive-worker"), { isActive: true }));
    // 관리자도 직접 쓰지 않는다 — 감사 로그와 인력 디렉터리 갱신이 서버 batch에 묶여 있다.
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertFails(updateDoc(doc(adminDb, "users", "worker-1"), { roles: ["worker", "staff"] }));
    await assertFails(addDoc(collection(adminDb, "users"), { role: "admin", roles: ["admin"], isActive: true }));
    await assertFails(deleteDoc(doc(adminDb, "users", "worker-2")));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2-A rules 최소권한 — B5 보안 분석의 에뮬레이터 재현을 단언으로 승격한다(B5-003·011·012·013, §3.1 ④).
// 분석 때의 재현 코드는 저장소 밖에 있어 남지 않았다 — 같은 시나리오를 여기서 다시 세운다.
// 고친 것(003·012)은 '막힌다'를, 알고 남긴 것(011·013)은 지금 동작과 남긴 이유를 고정한다.
// ─────────────────────────────────────────────────────────────────────────────
describe("B5 reproductions — rules least privilege (2-A)", () => {
  async function seedDualRoleAccounts() {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "users", "admin-worker-1"), {
        uid: "admin-worker-1", role: "admin", roles: ["admin", "worker"], isActive: true, name: "센터장",
        loginId: "boss", email: "boss@center.local", mustChangePassword: true,
      });
      await setDoc(doc(db, "users", "staff-worker-1"), {
        uid: "staff-worker-1", role: "staff", roles: ["staff", "worker"], isActive: true, name: "팀장",
        loginId: "lead", email: "lead@center.local",
      });
    });
  }

  // B5-003: users get·list가 `roles.hasAny([worker, coach])`만 봐서, worker를 겸한 admin·staff 계정 문서가
  // staff·coach에게 통째로(loginId·email·mustChangePassword) 열렸다. 분석이 제안한 부정 조건
  // `!roles.hasAny(["admin","staff"])`로는 목록을 막지 못한다 — 목록 조회는 실제 문서가 아니라 쿼리 조건으로
  // 판정되는데, `array-contains-any [worker, coach]`만으로는 admin·staff가 없다는 것을 증명할 수 없어
  // 에뮬레이터가 겸직 문서까지 그대로 돌려줬다(2026-11-10 확인). 그래서 admin이 아닌 역할의 users 읽기는
  // 본인 문서만 남기고, 인력 목록은 화면이 쓰는 필드만 담은 `directories/workers` 1건으로만 본다.
  it("B5-003: staff and coach read only their own user document — dual admin/staff accounts included", async () => {
    await seedDualRoleAccounts();
    for (const uid of ["staff-1", "coach-1"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertSucceeds(getDoc(doc(db, "users", uid)));
      for (const target of ["admin-worker-1", "staff-worker-1", "worker-1", "coach-worker-1", "legacy-worker"]) {
        await assertFails(getDoc(doc(db, "users", target)));
      }
      await assertFails(getDocs(query(
        collection(db, "users"),
        where("roles", "array-contains-any", ["worker", "coach"]),
        where("isActive", "==", true),
      )));
      await assertFails(getDocs(query(
        collection(db, "users"),
        where("roles", "array-contains", "worker"),
        where("isActive", "==", true),
      )));
    }
  });

  it("B5-003: admin keeps every user read — account screens and the admin-only directory fallback", async () => {
    await seedDualRoleAccounts();
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDoc(doc(adminDb, "users", "admin-worker-1")));
    await assertSucceeds(getDoc(doc(adminDb, "users", "legacy-worker")));
    await assertSucceeds(getDocs(collection(adminDb, "users")));
    await assertSucceeds(getDocs(query(
      collection(adminDb, "users"),
      where("roles", "array-contains-any", ["worker", "coach"]),
      where("isActive", "==", true),
    )));
  });

  // B5-011(업무 결정 2026-11-10 — 지원인력에게는 필요한 것만 요약해 준다): rules는 필드를 거르지 못해, 지원인력이
  // 담당 대상자 문서를 읽으면 장기요양 등급·월 금액·바우처·한도까지 함께 갔다. 지원인력의 `clients` 읽기를 닫고
  // 화면이 쓰는 이름·서비스 이름은 `/api/clients/mine`이 준다. 근무·할 일의 담당 판정은 rules 안의 get()이라
  // 그대로 동작해야 한다 — rules get()은 읽기 규칙을 타지 않는다.
  async function seedSensitiveAssignedClient() {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "clients", "assigned-client"), {
        장기요양Grade: "3등급",
        장기요양MonthlyAmount: 1_500_000,
        활동지원Voucher: { 복지부: 120, 서울시: 20 },
        serviceLimits: { 활동지원: 140, 방문요양: 1_500_000 },
      }, { merge: true });
    });
  }

  it("B5-011: a worker can no longer get or list client documents — assigned ones included", async () => {
    await seedSensitiveAssignedClient();
    for (const uid of ["worker-1", "coach-worker-1", "legacy-worker"]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      await assertFails(getDoc(doc(db, "clients", "assigned-client")));
      await assertFails(getDoc(doc(db, "clients", "other-client")));
      // 예전 지원인력 화면의 조회 모양(`subscribeScopedClients`) — 담당 + 활성. 이제는 거부된다.
      await assertFails(getDocs(query(
        collection(db, "clients"),
        where("assignedStaffIds", "array-contains", uid),
        where("isActive", "==", true),
      )));
      await assertFails(getDocs(query(collection(db, "clients"), where("isActive", "==", true))));
    }
  });

  it("B5-011: the worker's own schedules still pass — assignment is judged by a rules-internal get()", async () => {
    await seedSensitiveAssignedClient();
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    await assertSucceeds(getDoc(doc(workerDb, "schedules", "s1")));
    await assertSucceeds(getDocs(query(
      collection(workerDb, "schedules"),
      where("workerId", "==", "worker-1"),
      where("clientId", "in", ["assigned-client"]),
      where("date", ">=", "2026-06-01"),
      where("date", "<=", "2026-06-30"),
    )));
    await assertFails(getDoc(doc(workerDb, "schedules", "schedule-for-worker-2")));
  });

  it("B5-011: staff and admin read clients as before, and dual staff/admin+worker keep that access (union)", async () => {
    await seedSensitiveAssignedClient();
    await seedDualRoleAccounts();
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "clients", "lead-client"), {
        name: "Lead", assignedStaffIds: ["staff-worker-1"], isActive: true,
      });
    });
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    const snap = await getDoc(doc(staffDb, "clients", "assigned-client"));
    expect(snap.data()).toMatchObject({ 장기요양MonthlyAmount: 1_500_000 });
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("assignedStaffIds", "array-contains", "staff-1"),
      where("isActive", "==", true),
    )));
    await assertSucceeds(getDoc(doc(getTestEnv().authenticatedContext("admin-1").firestore(), "clients", "other-client")));

    const staffWorkerDb = getTestEnv().authenticatedContext("staff-worker-1").firestore();
    await assertSucceeds(getDoc(doc(staffWorkerDb, "clients", "lead-client")));
    await assertSucceeds(getDocs(query(
      collection(staffWorkerDb, "clients"),
      where("assignedStaffIds", "array-contains", "staff-worker-1"),
      where("isActive", "==", true),
    )));
    await assertSucceeds(getDoc(doc(getTestEnv().authenticatedContext("admin-worker-1").firestore(), "clients", "other-client")));
  });

  // B5-012: 대상자를 지워도(soft-delete) `assignedStaffIds`가 남아, 이전 담당 지원인력·사회복지사가 그 대상자
  // 문서와 근무를 기간 제한 없이 계속 읽었다. 대상자 `isActive`를 함께 본다 — 근무·할 일·패턴·신호는
  // `assignedToClient`·`clientTeamVisible`이 이미 get한 대상자 문서를 쓰므로 get() 호출은 늘지 않는다.
  async function softDeleteAssignedClient() {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "clients", "deleted-client"), {
        name: "Deleted", assignedStaffIds: ["staff-1", "worker-1"], isActive: false, team: "1팀",
      });
      await setDoc(doc(db, "schedules", "deleted-s1"), scheduleFor("deleted-client"));
      await setDoc(doc(db, "todos", "deleted-t1"), todoFor("deleted-client"));
      await setDoc(doc(db, "patterns", "deleted-p1"), { clientId: "deleted-client", isActive: true });
      await setDoc(doc(db, "scheduleVersions", "deleted-client"), { clientId: "deleted-client", version: 2 });
    });
  }

  it("B5-012: former assignees lose a soft-deleted client and everything hanging off it", async () => {
    await softDeleteAssignedClient();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(getDoc(doc(staffDb, "clients", "deleted-client")));
    await assertFails(getDoc(doc(staffDb, "schedules", "deleted-s1")));
    await assertFails(getDoc(doc(staffDb, "todos", "deleted-t1")));
    await assertFails(getDoc(doc(staffDb, "patterns", "deleted-p1")));
    await assertFails(getDoc(doc(staffDb, "scheduleVersions", "deleted-client")));
    await assertFails(getDocs(query(
      collection(staffDb, "schedules"),
      where("clientId", "in", ["assigned-client", "deleted-client"]),
    )));

    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    await assertFails(getDoc(doc(workerDb, "clients", "deleted-client")));
    await assertFails(getDoc(doc(workerDb, "schedules", "deleted-s1")));
    await assertFails(getDoc(doc(workerDb, "todos", "deleted-t1")));
    await assertFails(getDocs(query(
      collection(workerDb, "schedules"),
      where("workerId", "==", "worker-1"),
      where("clientId", "in", ["deleted-client"]),
    )));
  });

  it("B5-012: active clients, the real staff/worker query shapes and admin restore reads are unchanged", async () => {
    await softDeleteAssignedClient();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDoc(doc(staffDb, "clients", "assigned-client")));
    await assertSucceeds(getDoc(doc(staffDb, "schedules", "s1")));
    await assertSucceeds(getDoc(doc(staffDb, "todos", "todo-team1")));
    // `subscribeScopedClients`의 두 축(담당·팀)은 활성 조건을 함께 건다 — 지운 대상자가 섞여도 통과한다.
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("assignedStaffIds", "array-contains", "staff-1"),
      where("isActive", "==", true),
    )));
    await assertSucceeds(getDocs(query(
      collection(staffDb, "clients"),
      where("team", "in", ["1팀"]),
      where("isActive", "==", true),
    )));
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    await assertSucceeds(getDocs(query(
      collection(workerDb, "schedules"),
      where("workerId", "==", "worker-1"),
      where("clientId", "in", ["assigned-client"]),
    )));
    // 관리자의 '지운 대상자' 목록·복구는 그대로다.
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDocs(query(collection(adminDb, "clients"), where("isActive", "==", false))));
    await assertSucceeds(getDoc(doc(adminDb, "schedules", "deleted-s1")));
  });

  // B5-013(업무 결정 2026-11-10 — 할 일 공개 범위, 기본은 사회복지사만): 사회복지사가 content에 적은 상담·내부
  // 메모가 담당 지원인력에게 그대로 갔다. 이제 지원인력은 '담당 지원인력에게도 보이기'를 체크한 할 일
  // (`visibleToWorkers == true`)만 읽는다. 필드가 없는 기존 할 일은 사회복지사만이다. rules는 필터가 아니라
  // 거부기라 지원인력의 목록 조회는 같은 조건을 걸어야 한다(`todo.service`).
  async function seedVisibilityTodos() {
    await seedDualRoleAccounts();
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "clients", "dual-client"), {
        name: "Dual", assignedStaffIds: ["coach-worker-1", "staff-worker-1"], isActive: true,
      });
      for (const clientId of ["assigned-client", "dual-client"]) {
        await setDoc(doc(db, "todos", `${clientId}-visible`), { ...todoFor(clientId), content: "약 챙기기", visibleToWorkers: true });
        await setDoc(doc(db, "todos", `${clientId}-hidden`), {
          ...todoFor(clientId), content: "보호자 상담 — 사회복지사 내부 메모", visibleToWorkers: false,
        });
        // 필드가 없는 기존 할 일(시드의 todo-assigned와 같은 모양)
        await setDoc(doc(db, "todos", `${clientId}-legacy`), { ...todoFor(clientId), content: "예전 메모" });
      }
    });
  }

  type TestDb = ReturnType<ReturnType<RulesTestEnvironment["authenticatedContext"]>["firestore"]>;
  // 홈·근무표가 지원인력에게 거는 모양(`todo.service`의 subscribeTodosForClients) 그대로.
  const visibleTodoQuery = (db: TestDb, clientId: string) => query(
    collection(db, "todos"),
    where("clientId", "in", [clientId]),
    where("visibleToWorkers", "==", true),
    where("date", ">=", "2026-06-01"),
    where("date", "<=", "2026-06-30"),
    orderBy("date"),
  );

  it("B5-013: a worker reads only todos opened to workers — hidden and legacy todos stay with staff", async () => {
    await seedVisibilityTodos();
    for (const [uid, clientId] of [["worker-1", "assigned-client"], ["coach-worker-1", "dual-client"]]) {
      const db = getTestEnv().authenticatedContext(uid).firestore();
      const snap = await getDoc(doc(db, "todos", `${clientId}-visible`));
      expect(snap.data()?.content).toBe("약 챙기기");
      await assertFails(getDoc(doc(db, "todos", `${clientId}-hidden`)));
      await assertFails(getDoc(doc(db, "todos", `${clientId}-legacy`)));
      // 화면의 조회 모양 — 같은 대상자에 숨긴 할 일이 있어도 공개 조건을 걸면 통과하고 공개분만 온다.
      const rows = await assertSucceeds(getDocs(visibleTodoQuery(db, clientId)));
      expect(rows.docs.map((row) => row.id)).toEqual([`${clientId}-visible`]);
      // 조건 없이 물으면 숨긴 할 일 때문에 쿼리 전체가 거부된다.
      await assertFails(getDocs(query(
        collection(db, "todos"),
        where("clientId", "in", [clientId]),
        where("date", ">=", "2026-06-01"),
        where("date", "<=", "2026-06-30"),
      )));
    }
    const workerDb = getTestEnv().authenticatedContext("worker-1").firestore();
    await assertFails(getDoc(doc(workerDb, "todos", "todo-center")));
    await assertFails(getDoc(doc(workerDb, "todos", "todo-other")));
    // 남의 담당 대상자 할 일은 공개여도 안 된다.
    await assertFails(getDoc(doc(workerDb, "todos", "dual-client-visible")));
  });

  it("B5-013: staff, admin and staff+worker keep reading every todo of their clients", async () => {
    await seedVisibilityTodos();
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(getDoc(doc(staffDb, "todos", "assigned-client-hidden")));
    await assertSucceeds(getDoc(doc(staffDb, "todos", "assigned-client-legacy")));
    await assertSucceeds(getDocs(query(
      collection(staffDb, "todos"),
      where("clientId", "in", ["assigned-client"]),
      where("date", ">=", "2026-06-01"),
      where("date", "<=", "2026-06-30"),
    )));
    const staffWorkerDb = getTestEnv().authenticatedContext("staff-worker-1").firestore();
    await assertSucceeds(getDoc(doc(staffWorkerDb, "todos", "dual-client-hidden")));
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDoc(doc(adminDb, "todos", "dual-client-legacy")));
  });

  // §3.1 ④: ownerId가 없는 레거시 시나리오는 소유자를 판정할 수 없어 관리자만 읽는다(쓰기 쪽은 B5-026).
  it("keeps a legacy scenario without ownerId admin-only", async () => {
    await getTestEnv().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), "scheduleScenarios", "scenario-legacy"), {
        name: "옛 초안", year: 2026, month: 8, snapshot: [], createdBy: "staff-1",
        createdAt: "2026-07-20T00:00:00.000Z", updatedAt: "2026-07-20T00:00:00.000Z",
      });
    });
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertSucceeds(getDoc(doc(adminDb, "scheduleScenarios", "scenario-legacy")));
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertFails(getDoc(doc(staffDb, "scheduleScenarios", "scenario-legacy")));
  });
});
