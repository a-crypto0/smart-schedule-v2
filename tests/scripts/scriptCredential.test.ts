// tests/scripts/scriptCredential.test.ts
// 운영 스크립트 자격증명 — 키가 먼저, 키 없는 gcloud 로그인은 FIREBASE_ADMIN_CREDENTIAL=gcloud와 프로젝트 id가 있을 때만.
import { describe, expect, it, vi } from "vitest";
import scriptCredentialModule from "../../scripts/lib/scriptCredential.js";

const { buildScriptCredential } = scriptCredentialModule as {
  buildScriptCredential: (
    factory: { cert: (value: unknown) => unknown; applicationDefault: () => unknown },
    env: Record<string, string | undefined>,
  ) => unknown;
};

function factory() {
  return { cert: vi.fn((value: unknown) => ({ cert: value })), applicationDefault: vi.fn(() => ({ adc: true })) };
}

describe("buildScriptCredential", () => {
  it("키 JSON → 분리 키 순서로 쓴다(gcloud 표시가 있어도 키가 먼저)", () => {
    const f = factory();
    expect(buildScriptCredential(f, { FIREBASE_SERVICE_ACCOUNT_KEY: '{"project_id":"p"}', FIREBASE_ADMIN_CREDENTIAL: "gcloud" }))
      .toEqual({ cert: { project_id: "p" } });
    expect(buildScriptCredential(f, {
      FIREBASE_PROJECT_ID: "p", FIREBASE_CLIENT_EMAIL: "e", FIREBASE_PRIVATE_KEY: "a\\nb",
    })).toEqual({ cert: { projectId: "p", clientEmail: "e", privateKey: "a\nb" } });
    expect(f.applicationDefault).not.toHaveBeenCalled();
  });

  it("FIREBASE_ADMIN_CREDENTIAL=gcloud이면 ADC — 프로젝트 id가 없으면 멈춘다", () => {
    const f = factory();
    expect(buildScriptCredential(f, { FIREBASE_PROJECT_ID: "p", FIREBASE_ADMIN_CREDENTIAL: "gcloud" })).toEqual({ adc: true });
    expect(() => buildScriptCredential(f, { FIREBASE_ADMIN_CREDENTIAL: "gcloud" })).toThrow("needs FIREBASE_PROJECT_ID");
  });

  it("표시 없이 키도 없으면 PC의 gcloud 로그인을 몰래 쓰지 않는다", () => {
    const f = factory();
    expect(() => buildScriptCredential(f, { FIREBASE_PROJECT_ID: "p" })).toThrow("credentials are missing");
    expect(f.applicationDefault).not.toHaveBeenCalled();
  });
});
