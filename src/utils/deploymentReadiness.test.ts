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
});
