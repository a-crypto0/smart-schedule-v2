// tests/scripts/deploymentReadiness.test.ts
import { describe, expect, it } from "vitest";
import readinessCore from "../../scripts/readiness-core.js";

const { evaluateReadiness, summarizeReadiness } = readinessCore as {
  evaluateReadiness: (options: {
    env?: Record<string, string | undefined>;
    fileExists?: (relativePath: string) => boolean;
    readTextFile?: (relativePath: string) => string;
  }) => Array<{ id: string; status: "pass" | "warn" | "fail"; strictEnv?: boolean }>;
  summarizeReadiness: (
    checks: Array<{ id: string; status: "pass" | "warn" | "fail"; strictEnv?: boolean }>,
    options?: { strictEnv?: boolean },
  ) => { failureCount: number; warningCount: number };
};

const requiredFiles = new Set(["firebase.json", "firestore.rules", "firestore.indexes.json", "next.config.js"]);

function readDeploymentFixture(relativePath: string): string {
  if (relativePath === "firebase.json") {
    return JSON.stringify({ firestore: { rules: "firestore.rules", indexes: "firestore.indexes.json" } });
  }
  if (relativePath === "firestore.indexes.json") {
    return JSON.stringify({ indexes: [] });
  }
  return "";
}

describe("deployment readiness checks", () => {
  it("treats missing deployment environment variables as warnings by default and failures in strict mode", () => {
    const checks = evaluateReadiness({
      env: {},
      fileExists: (relativePath) => requiredFiles.has(relativePath),
      readTextFile: readDeploymentFixture,
    });

    expect(checks.find((check) => check.id === "public-firebase-env")?.status).toBe("warn");
    expect(checks.find((check) => check.id === "firebase-admin-env")?.strictEnv).toBe(true);
    expect(summarizeReadiness(checks, { strictEnv: false }).failureCount).toBe(0);
    expect(summarizeReadiness(checks, { strictEnv: true }).failureCount).toBe(3);
  });

  it("fails when required repository deployment files are missing", () => {
    const checks = evaluateReadiness({
      env: {
        NEXT_PUBLIC_FIREBASE_API_KEY: "key",
        NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "project.firebaseapp.com",
        NEXT_PUBLIC_FIREBASE_PROJECT_ID: "project",
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "project.appspot.com",
        NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "sender",
        NEXT_PUBLIC_FIREBASE_APP_ID: "app",
        FIREBASE_SERVICE_ACCOUNT_KEY: JSON.stringify({
          project_id: "project",
          client_email: "firebase-adminsdk@example.iam.gserviceaccount.com",
          private_key: "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----",
        }),
        SETUP_BOOTSTRAP_SECRET: "secret",
      },
      fileExists: (relativePath) => relativePath !== "firestore.rules",
      readTextFile: () => JSON.stringify({ indexes: [] }),
    });

    expect(checks.find((check) => check.id === "required-file:firestore.rules")?.status).toBe("fail");
    expect(summarizeReadiness(checks).failureCount).toBe(2);
  });

  it("accepts split Firebase Admin credentials", () => {
    const checks = evaluateReadiness({
      env: {
        NEXT_PUBLIC_FIREBASE_API_KEY: "key",
        NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "project.firebaseapp.com",
        NEXT_PUBLIC_FIREBASE_PROJECT_ID: "project",
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "project.appspot.com",
        NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "sender",
        NEXT_PUBLIC_FIREBASE_APP_ID: "app",
        FIREBASE_PROJECT_ID: "project",
        FIREBASE_CLIENT_EMAIL: "firebase-adminsdk@example.iam.gserviceaccount.com",
        FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----",
        SETUP_BOOTSTRAP_SECRET: "secret",
      },
      fileExists: (relativePath) => requiredFiles.has(relativePath),
      readTextFile: readDeploymentFixture,
    });

    expect(checks.find((check) => check.id === "firebase-admin-env")?.status).toBe("pass");
    expect(summarizeReadiness(checks, { strictEnv: true }).failureCount).toBe(0);
  });

  it("passes keyless Firebase Admin credentials (Vercel OIDC + workload identity) only when every value is set", () => {
    const env = {
      NEXT_PUBLIC_FIREBASE_API_KEY: "key",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "project.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "project",
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "project.appspot.com",
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "sender",
      NEXT_PUBLIC_FIREBASE_APP_ID: "app",
      GCP_PROJECT_NUMBER: "123456789012",
      GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
      GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel",
      GCP_SERVICE_ACCOUNT_EMAIL: "firebase-adminsdk-x@project.iam.gserviceaccount.com",
      SETUP_BOOTSTRAP_SECRET: "secret",
    };
    const evaluate = (overrides: Record<string, string | undefined>) => evaluateReadiness({
      env: { ...env, ...overrides },
      fileExists: (relativePath) => requiredFiles.has(relativePath),
      readTextFile: readDeploymentFixture,
    });

    const checks = evaluate({});
    expect(checks.find((check) => check.id === "firebase-admin-env")?.status).toBe("pass");
    expect(summarizeReadiness(checks, { strictEnv: true }).failureCount).toBe(0);
    expect(evaluate({ GCP_PROJECT_NUMBER: undefined }).find((check) => check.id === "firebase-admin-env")?.status).toBe("warn");
  });

  it("accepts a rotated setup bootstrap secret marker in strict mode", () => {
    const checks = evaluateReadiness({
      env: {
        NEXT_PUBLIC_FIREBASE_API_KEY: "key",
        NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "project.firebaseapp.com",
        NEXT_PUBLIC_FIREBASE_PROJECT_ID: "project",
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "project.appspot.com",
        NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "sender",
        NEXT_PUBLIC_FIREBASE_APP_ID: "app",
        FIREBASE_PROJECT_ID: "project",
        FIREBASE_CLIENT_EMAIL: "firebase-adminsdk@example.iam.gserviceaccount.com",
        FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----",
        SETUP_BOOTSTRAP_SECRET_ROTATED: "true",
      },
      fileExists: (relativePath) => requiredFiles.has(relativePath),
      readTextFile: readDeploymentFixture,
    });

    expect(checks.find((check) => check.id === "setup-bootstrap-secret")?.status).toBe("pass");
    expect(summarizeReadiness(checks, { strictEnv: true }).failureCount).toBe(0);
  });

  // A7-016 · B5-021 — 서버·브라우저·서비스 계정 키가 서로 다른 프로젝트를 가리키면 실패한다(예전에는 키의 project_id를 보지 않았다).
  const consistentEnv = {
    NEXT_PUBLIC_FIREBASE_API_KEY: "key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "project.firebaseapp.com",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "project",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "project.appspot.com",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "sender",
    NEXT_PUBLIC_FIREBASE_APP_ID: "app",
    FIREBASE_SERVICE_ACCOUNT_KEY: JSON.stringify({
      project_id: "project",
      client_email: "firebase-adminsdk@example.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----",
    }),
    SETUP_BOOTSTRAP_SECRET: "secret",
  };
  const evaluate = (env: Record<string, string | undefined>) => evaluateReadiness({
    env,
    fileExists: (relativePath) => requiredFiles.has(relativePath),
    readTextFile: readDeploymentFixture,
  });

  it("서비스 계정 키가 다른 프로젝트 것이면 실패한다", () => {
    const otherKey = JSON.stringify({ ...JSON.parse(consistentEnv.FIREBASE_SERVICE_ACCOUNT_KEY), project_id: "other-project" });
    const checks = evaluate({ ...consistentEnv, FIREBASE_SERVICE_ACCOUNT_KEY: otherKey });
    expect(checks.find((check) => check.id === "firebase-project-match")?.status).toBe("fail");
    expect(summarizeReadiness(checks).failureCount).toBe(1);

    const withServerId = evaluate({ ...consistentEnv, FIREBASE_PROJECT_ID: "project", FIREBASE_SERVICE_ACCOUNT_KEY: otherKey });
    expect(withServerId.find((check) => check.id === "firebase-project-match")?.status).toBe("fail");
  });

  it("키·서버·브라우저 프로젝트가 같으면 통과한다", () => {
    const checks = evaluate({ ...consistentEnv, FIREBASE_PROJECT_ID: "project" });
    expect(checks.find((check) => check.id === "firebase-project-match")?.status).toBe("pass");
    expect(summarizeReadiness(checks, { strictEnv: true }).failureCount).toBe(0);
  });

  it("깨진 서비스 계정 키는 키 검사 하나로만 실패한다(프로젝트 비교는 건너뛴다)", () => {
    const checks = evaluate({ ...consistentEnv, FIREBASE_SERVICE_ACCOUNT_KEY: "{not json" });
    expect(checks.find((check) => check.id === "firebase-admin-env")?.status).toBe("fail");
    expect(checks.find((check) => check.id === "firebase-project-match")?.status).toBe("pass");
  });

  it("서버 전용 비밀값에 NEXT_PUBLIC_를 붙이면 브라우저 번들로 새므로 실패한다(A1-032)", () => {
    const checks = evaluate({ ...consistentEnv, NEXT_PUBLIC_GEMINI_API_KEY: "gemini-key", NEXT_PUBLIC_FIREBASE_PRIVATE_KEY: "pk" });
    const check = checks.find((item) => item.id === "no-public-server-secrets") as { status: string; message: string } | undefined;
    expect(check?.status).toBe("fail");
    expect(check?.message).toContain("NEXT_PUBLIC_GEMINI_API_KEY");
    expect(check?.message).toContain("NEXT_PUBLIC_FIREBASE_PRIVATE_KEY");
    expect(evaluate(consistentEnv).find((item) => item.id === "no-public-server-secrets")?.status).toBe("pass");
  });
});
