// src/server/firebase/admin.credential.test.ts
// Admin SDK 자격증명 고르기 — 키가 먼저, 키가 없으면 키 없는 연결(워크로드 아이덴티티), 둘 다 없으면 server-credentials-missing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apps: [] as Array<{ options: Record<string, unknown> }>,
  cert: vi.fn((value: unknown) => ({ kind: "cert", value })),
  getFirestore: vi.fn(() => ({ kind: "admin-firestore" })),
  createWorkloadIdentityFirestore: vi.fn(() => ({ kind: "wif-firestore" })),
}));

vi.mock("firebase-admin/app", () => ({
  getApps: () => mocks.apps,
  initializeApp: (options: Record<string, unknown>) => {
    const app = { options };
    mocks.apps.push(app);
    return app;
  },
  cert: mocks.cert,
}));
vi.mock("firebase-admin/auth", () => ({ getAuth: vi.fn() }));
vi.mock("@/server/firebase/firestore", () => ({ getFirestore: mocks.getFirestore }));
vi.mock("@/server/firebase/workloadIdentity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./workloadIdentity")>()),
  createWorkloadIdentityFirestore: mocks.createWorkloadIdentityFirestore,
}));

const WIF_ENV = {
  FIREBASE_PROJECT_ID: "ahsh-schedule",
  GCP_PROJECT_NUMBER: "271820192067",
  GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel",
  GCP_SERVICE_ACCOUNT_EMAIL: "firebase-adminsdk-fbsvc@ahsh-schedule.iam.gserviceaccount.com",
};
const CREDENTIAL_ENV = [
  "FIREBASE_SERVICE_ACCOUNT_KEY", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "FIRESTORE_EMULATOR_HOST",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID", ...Object.keys(WIF_ENV),
];

beforeEach(() => {
  vi.resetModules();
  mocks.apps.length = 0;
  vi.clearAllMocks();
  for (const name of CREDENTIAL_ENV) vi.stubEnv(name, "");
});
afterEach(() => vi.unstubAllEnvs());

function stubEnv(values: Record<string, string>) {
  for (const [name, value] of Object.entries(values)) vi.stubEnv(name, value);
}

describe("Admin SDK 자격증명", () => {
  it("키가 있으면 키를 쓰고 firebase-admin getFirestore로 만든다(워크로드 아이덴티티 값이 함께 있어도)", async () => {
    stubEnv({ ...WIF_ENV, FIREBASE_SERVICE_ACCOUNT_KEY: JSON.stringify({ project_id: "ahsh-schedule" }) });
    const { getAdminDb } = await import("./admin");
    expect(getAdminDb()).toEqual({ kind: "admin-firestore" });
    expect(mocks.cert).toHaveBeenCalledOnce();
    expect(mocks.createWorkloadIdentityFirestore).not.toHaveBeenCalled();
  });

  it("키가 없고 다섯 값이 있으면 키 없는 연결 — Firestore는 따로 만들어 한 번만", async () => {
    stubEnv(WIF_ENV);
    const { getAdminDb, getAdminProjectId } = await import("./admin");
    const { WorkloadIdentityCredential } = await import("./workloadIdentity");
    expect(getAdminDb()).toEqual({ kind: "wif-firestore" });
    getAdminDb();
    expect(mocks.createWorkloadIdentityFirestore).toHaveBeenCalledOnce();
    expect(mocks.getFirestore).not.toHaveBeenCalled();
    expect(mocks.apps[0]?.options.credential).toBeInstanceOf(WorkloadIdentityCredential);
    expect(getAdminProjectId()).toBe("ahsh-schedule");
  });

  it("아무 자격증명도 없으면 server-credentials-missing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubEnv({ FIREBASE_PROJECT_ID: "ahsh-schedule" });
    const { getAdminDb } = await import("./admin");
    expect(() => getAdminDb()).toThrow("server-credentials-missing");
  });
});
