import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { addDoc, collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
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
        uid: "admin-1", role: "admin", isActive: true, name: "Admin",
      }),
      setDoc(doc(db, "users", "staff-1"), {
        uid: "staff-1", role: "staff", isActive: true, name: "Staff",
      }),
      setDoc(doc(db, "users", "coach-1"), {
        uid: "coach-1", role: "coach", isActive: true, name: "Coach",
      }),
      setDoc(doc(db, "users", "worker-1"), {
        uid: "worker-1", role: "worker", isActive: true, name: "Worker 1",
      }),
      setDoc(doc(db, "users", "worker-2"), {
        uid: "worker-2", role: "worker", isActive: true, name: "Worker 2",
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
      setDoc(doc(db, "schedules", "schedule-for-worker-2"), scheduleFor("other-client", "worker-2")),
      setDoc(doc(db, "schedules", "s1"), scheduleFor("assigned-client")),
      setDoc(doc(db, "houseCoachShifts", "shift-1"), shiftFor()),
      setDoc(doc(db, "patterns", "assigned-pattern"), {
        clientId: "assigned-client", isActive: true,
      }),
      setDoc(doc(db, "patterns", "other-pattern"), {
        clientId: "other-client", isActive: true,
      }),
    ]);
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe("schedule and pattern permissions", () => {
  it("denies direct schedule writes and allows admin patterns for any client", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertFails(addDoc(collection(adminDb, "schedules"), scheduleFor("other-client")));
    await assertSucceeds(addDoc(collection(adminDb, "patterns"), {
      clientId: "other-client",
      clientName: "Other",
      dayOfWeek: [1],
      service: "활동지원",
      workerId: "worker-2",
      workerName: "Worker 2",
      startTime: "09:00",
      endTime: "12:00",
      skipHolidays: false,
      note: "",
      isActive: true,
    }));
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

describe("read-only roles and audit boundary", () => {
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

  it("denies clients creating audit log records", async () => {
    const adminDb = getTestEnv().authenticatedContext("admin-1").firestore();
    await assertFails(addDoc(collection(adminDb, "auditLogs"), {
      action: "create",
      resource: "schedules",
      userId: "admin-1",
      timestamp: "2026-05-25T00:00:00.000Z",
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

  it("allows staff editing service settings for an assigned client", async () => {
    const staffDb = getTestEnv().authenticatedContext("staff-1").firestore();
    await assertSucceeds(updateDoc(doc(staffDb, "clients", "assigned-client"), {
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
});
