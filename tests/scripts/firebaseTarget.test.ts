// tests/scripts/firebaseTarget.test.ts
// 운영 스크립트는 Firebase에 붙기 전에 대상(프로젝트·에뮬레이터)을 먼저 보이고, 설정한 프로젝트와 서비스 계정 키가 다르면
// 아무것도 하지 않고 멈춘다(종합분석 B5-021 · A7-011). 예전에는 대상을 출력하지 않아 운영 키가 남은 셸의 실수를 알 수 없었다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import targetModule from "../../scripts/lib/firebaseTarget.js";

type Target = { kind: string; projectId?: string; emulatorHost?: string; keyProjectId?: string; mismatch: boolean; label: string };
const { describeFirebaseTarget, announceFirebaseTarget } = targetModule as unknown as {
  describeFirebaseTarget: (env: Record<string, string | undefined>) => Target;
  announceFirebaseTarget: (env: Record<string, string | undefined>, log?: (line: string) => void) => Target;
};

const key = (projectId: string) => JSON.stringify({ project_id: projectId, client_email: "sa@example.com", private_key: "k" });

describe("describeFirebaseTarget", () => {
  it("에뮬레이터면 주소와 프로젝트를 보인다", () => {
    expect(describeFirebaseTarget({ FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085", FIREBASE_PROJECT_ID: "demo-e2e" }).label)
      .toBe("에뮬레이터 127.0.0.1:8085 (프로젝트 demo-e2e)");
  });

  it("실제 프로젝트는 Admin SDK가 쓰는 순서(설정 → 키)로 고른다", () => {
    expect(describeFirebaseTarget({ FIREBASE_SERVICE_ACCOUNT_KEY: key("prod-a") }).label).toBe("실제 프로젝트 prod-a");
    expect(describeFirebaseTarget({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: "prod-a", FIREBASE_SERVICE_ACCOUNT_KEY: key("prod-a") }).mismatch).toBe(false);
  });

  it("설정한 프로젝트와 키의 프로젝트가 다르면 어긋남으로 표시한다", () => {
    const target = describeFirebaseTarget({ FIREBASE_PROJECT_ID: "prod-a", FIREBASE_SERVICE_ACCOUNT_KEY: key("staging-b") });
    expect(target).toMatchObject({ kind: "project", projectId: "prod-a", keyProjectId: "staging-b", mismatch: true });
  });

  it("자격증명이 없거나 키가 깨졌으면 알 수 없다고 보인다(자격증명 단계가 따로 멈춘다)", () => {
    expect(describeFirebaseTarget({}).label).toContain("알 수 없음");
    expect(describeFirebaseTarget({ FIREBASE_SERVICE_ACCOUNT_KEY: "{broken" }).mismatch).toBe(false);
  });
});

describe("announceFirebaseTarget", () => {
  it("대상 한 줄을 출력하고, 어긋나면 멈춘다", () => {
    const lines: string[] = [];
    announceFirebaseTarget({ FIREBASE_SERVICE_ACCOUNT_KEY: key("prod-a") }, (line) => lines.push(line));
    expect(lines).toEqual(["대상: 실제 프로젝트 prod-a"]);
    expect(() => announceFirebaseTarget({ FIREBASE_PROJECT_ID: "prod-a", FIREBASE_SERVICE_ACCOUNT_KEY: key("staging-b") }, () => {}))
      .toThrow(/서비스 계정 키의 프로젝트 staging-b/);
  });
});

describe("getMigrationDb — 붙기 전에 대상부터", () => {
  const calls: string[] = [];
  const savedEnv = { ...process.env };

  beforeEach(() => {
    calls.length = 0;
    vi.resetModules();
    vi.doMock("firebase-admin/app", () => ({
      getApps: () => [],
      initializeApp: (options: { projectId?: string }) => { calls.push(`initializeApp ${options.projectId ?? ""}`); return {}; },
      cert: () => ({}),
      applicationDefault: () => ({}),
    }));
    vi.doMock("firebase-admin/firestore", () => ({ getFirestore: () => ({}) }));
    vi.spyOn(console, "log").mockImplementation((line: unknown) => { calls.push(String(line)); });
    for (const name of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "FIREBASE_SERVICE_ACCOUNT_KEY"]) {
      delete process.env[name];
    }
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    vi.doUnmock("firebase-admin/app");
    vi.doUnmock("firebase-admin/firestore");
    vi.restoreAllMocks();
  });

  it("대상 줄이 initializeApp보다 먼저 나온다", async () => {
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = key("prod-a");
    const { getMigrationDb } = await import("../../scripts/lib/firebaseAdmin");
    getMigrationDb();
    expect(calls).toEqual(["대상: 실제 프로젝트 prod-a", "initializeApp "]);
  });

  it("에뮬레이터도 먼저 보인다", async () => {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8085";
    process.env.FIREBASE_PROJECT_ID = "demo-e2e";
    const { getMigrationDb } = await import("../../scripts/lib/firebaseAdmin");
    getMigrationDb();
    expect(calls).toEqual(["대상: 에뮬레이터 127.0.0.1:8085 (프로젝트 demo-e2e)", "initializeApp demo-e2e"]);
  });

  it("설정한 프로젝트와 키가 다르면 붙지 않고 멈춘다", async () => {
    process.env.FIREBASE_PROJECT_ID = "prod-a";
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY = key("staging-b");
    const { getMigrationDb } = await import("../../scripts/lib/firebaseAdmin");
    expect(() => getMigrationDb()).toThrow(/다릅니다/);
    expect(calls.some((line) => line.startsWith("initializeApp"))).toBe(false);
  });
});
