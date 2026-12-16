// src/server/firebase/workloadIdentity.test.ts
// 키 없는 연결 — 설정 읽기, Vercel OIDC 토큰 찾기, STS → 서비스 계정 가장 교환과 토큰 재사용.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WorkloadIdentityCredential,
  exchangeForServiceAccountToken,
  externalAccountCredentials,
  readVercelOidcToken,
  readWorkloadIdentityConfig,
  workloadIdentityAudience,
} from "./workloadIdentity";

const ENV = {
  FIREBASE_PROJECT_ID: "ahsh-schedule",
  GCP_PROJECT_NUMBER: "271820192067",
  GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel",
  GCP_SERVICE_ACCOUNT_EMAIL: "firebase-adminsdk-fbsvc@ahsh-schedule.iam.gserviceaccount.com",
};
const CONFIG = readWorkloadIdentityConfig(ENV)!;
const CONTEXT = Symbol.for("@vercel/request-context");

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function exchangeFetch(expireTime: string) {
  return vi.fn(async (url: string | URL | Request) => String(url).startsWith("https://sts.")
    ? jsonResponse({ access_token: "federated", token_type: "Bearer", expires_in: 3600 })
    : jsonResponse({ accessToken: "sa-token", expireTime }));
}

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[CONTEXT];
  vi.restoreAllMocks();
});

describe("readWorkloadIdentityConfig", () => {
  it("다섯 값이 다 있어야 켠다 — 프로젝트 id는 서버 값 → 공개 값", () => {
    expect(CONFIG).toEqual({
      projectId: "ahsh-schedule",
      projectNumber: "271820192067",
      poolId: "vercel",
      providerId: "vercel",
      serviceAccountEmail: ENV.GCP_SERVICE_ACCOUNT_EMAIL,
    });
    const { FIREBASE_PROJECT_ID: _, ...rest } = ENV;
    expect(readWorkloadIdentityConfig({ ...rest, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "pub" })?.projectId).toBe("pub");
    expect(readWorkloadIdentityConfig(rest)).toBeNull();
    expect(readWorkloadIdentityConfig({ ...ENV, GCP_SERVICE_ACCOUNT_EMAIL: "  " })).toBeNull();
  });

  it("audience는 풀 공급업체의 전체 리소스 이름이다", () => {
    expect(workloadIdentityAudience(CONFIG)).toBe(
      "//iam.googleapis.com/projects/271820192067/locations/global/workloadIdentityPools/vercel/providers/vercel",
    );
  });
});

describe("readVercelOidcToken", () => {
  it("요청 문맥의 헤더를 환경 변수보다 먼저 읽는다", () => {
    (globalThis as Record<symbol, unknown>)[CONTEXT] = { get: () => ({ headers: { "x-vercel-oidc-token": "from-header" } }) };
    expect(readVercelOidcToken({ VERCEL_OIDC_TOKEN: "from-env" })).toBe("from-header");
  });

  it("요청 문맥이 없으면 VERCEL_OIDC_TOKEN, 둘 다 없으면 server-credentials-missing", () => {
    expect(readVercelOidcToken({ VERCEL_OIDC_TOKEN: "from-env" })).toBe("from-env");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => readVercelOidcToken({})).toThrow("server-credentials-missing");
  });
});

describe("externalAccountCredentials", () => {
  it("Firestore용 external_account 설정은 같은 audience·가장 URL과 요청마다 읽는 토큰 공급자를 싣는다", async () => {
    const credentials = externalAccountCredentials(CONFIG, () => "oidc");
    expect(credentials).toMatchObject({
      type: "external_account",
      audience: workloadIdentityAudience(CONFIG),
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
      token_url: "https://sts.googleapis.com/v1/token",
      service_account_impersonation_url:
        "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/firebase-adminsdk-fbsvc%40ahsh-schedule.iam.gserviceaccount.com:generateAccessToken",
    });
    await expect(credentials.subject_token_supplier.getSubjectToken()).resolves.toBe("oidc");
  });
});

describe("exchangeForServiceAccountToken", () => {
  it("STS에 OIDC 토큰을 주고, 받은 연합 토큰으로 서비스 계정 토큰을 받는다", async () => {
    const expireTime = new Date(Date.now() + 3_600_000).toISOString();
    const fetchImpl = exchangeFetch(expireTime);
    const token = await exchangeForServiceAccountToken(CONFIG, "oidc", fetchImpl as unknown as typeof fetch);
    expect(token.access_token).toBe("sa-token");
    expect(token.expires_in).toBeGreaterThan(3590);

    const [stsUrl, stsInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(stsUrl).toBe("https://sts.googleapis.com/v1/token");
    expect(JSON.parse(String(stsInit.body))).toMatchObject({ subjectToken: "oidc", audience: workloadIdentityAudience(CONFIG) });
    const [, iamInit] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect((iamInit.headers as Record<string, string>).Authorization).toBe("Bearer federated");
    expect(JSON.parse(String(iamInit.body)).scope).toContain("https://www.googleapis.com/auth/identitytoolkit");
  });

  it("거부 응답은 상세를 서버 로그에만 남기고 server-credentials-missing으로 던진다", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "invalid_grant" }, 400));
    await expect(exchangeForServiceAccountToken(CONFIG, "bad", fetchImpl as unknown as typeof fetch))
      .rejects.toThrow("server-credentials-missing");
    expect(String(log.mock.calls[0]?.[0])).toContain("invalid_grant");
  });
});

describe("WorkloadIdentityCredential", () => {
  it("만료 5분 전까지는 다시 교환하지 않고, 동시 요청은 교환 1회를 나눠 쓴다", async () => {
    let now = 1_000_000;
    const fetchImpl = exchangeFetch(new Date(now + 3_600_000).toISOString());
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const readToken = vi.fn(() => "oidc");
    const credential = new WorkloadIdentityCredential(CONFIG, readToken, fetchImpl as unknown as typeof fetch, () => now);

    const [a, b] = await Promise.all([credential.getAccessToken(), credential.getAccessToken()]);
    expect(a.access_token).toBe("sa-token");
    expect(b.access_token).toBe("sa-token");
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    now += 50 * 60 * 1000;
    await credential.getAccessToken();
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    now += 6 * 60 * 1000;
    await credential.getAccessToken();
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(readToken).toHaveBeenCalledTimes(2);
  });
});
