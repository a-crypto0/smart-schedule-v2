// src/server/firebase/workloadIdentity.ts
/**
 * 키 없는 Admin SDK 연결 — Vercel OIDC 토큰 → Google 워크로드 아이덴티티 제휴 → 서비스 계정 가장.
 *
 * 조직 정책(`iam.disableServiceAccountKeyCreation`)이 서비스 계정 키 생성을 막는 프로젝트를 위해 둔다(사용자 결정 2026-12-16).
 * 키(`FIREBASE_SERVICE_ACCOUNT_KEY`·분리 키)가 있으면 그쪽이 먼저다 — `src/server/firebase/admin.ts`.
 *
 * 두 갈래인 이유: firebase-admin은 Firestore를 서비스 계정 키나 ADC로만 만든다(`getFirestoreOptions` — 다른 credential이면
 * `invalid-credential`). 그래서 Auth·Monitoring은 아래 `WorkloadIdentityCredential`(토큰 교환을 직접 한다)로, Firestore는 같은
 * 설정을 google-auth-library의 `external_account` 자격증명으로 넘겨 Firestore 클라이언트가 스스로 교환하게 한다.
 * ⚠️ Firestore에 직접 만든 인증 객체(`authClient`)를 넘기지 않는다 — google-gax는 자기 google-auth-library 사본을 쓰고
 * 사본끼리 헤더 형식이 달라질 수 있다. JSON 설정은 그 사본이 해석한다.
 */
import { Firestore } from "firebase-admin/firestore";

/** Vercel이 요청마다 넣는 OIDC 토큰 헤더와, 함수 밖(로컬 `vercel env pull`·빌드)의 환경 변수. */
const VERCEL_OIDC_HEADER = "x-vercel-oidc-token";
/** Vercel 런타임이 요청 문맥을 걸어 두는 전역 심벌 — `@vercel/oidc`의 `getVercelOidcTokenSync`와 같은 자리를 읽는다. */
const VERCEL_REQUEST_CONTEXT = Symbol.for("@vercel/request-context");

const STS_TOKEN_URL = "https://sts.googleapis.com/v1/token";
const JWT_TOKEN_TYPE = "urn:ietf:params:oauth:token-type:jwt";
const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
/** firebase-admin이 ADC에 요청하는 범위와 같다 — Auth(identitytoolkit)·Monitoring(cloud-platform). */
const ADMIN_SCOPES = [
  CLOUD_PLATFORM_SCOPE,
  "https://www.googleapis.com/auth/firebase.database",
  "https://www.googleapis.com/auth/firebase.messaging",
  "https://www.googleapis.com/auth/identitytoolkit",
  "https://www.googleapis.com/auth/userinfo.email",
];
/** 만료 5분 전이면 새로 받는다. */
const REFRESH_BEFORE_EXPIRY_MS = 5 * 60 * 1000;

export interface WorkloadIdentityConfig {
  projectId: string;
  projectNumber: string;
  poolId: string;
  providerId: string;
  serviceAccountEmail: string;
}

type Env = Record<string, string | undefined>;

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** 키 없는 연결에 필요한 다섯 값. 하나라도 없으면 null(키 없는 연결을 쓰지 않는다). */
export function readWorkloadIdentityConfig(env: Env = process.env): WorkloadIdentityConfig | null {
  const projectId = nonEmpty(env.FIREBASE_PROJECT_ID) ?? nonEmpty(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const projectNumber = nonEmpty(env.GCP_PROJECT_NUMBER);
  const poolId = nonEmpty(env.GCP_WORKLOAD_IDENTITY_POOL_ID);
  const providerId = nonEmpty(env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID);
  const serviceAccountEmail = nonEmpty(env.GCP_SERVICE_ACCOUNT_EMAIL);
  if (!projectId || !projectNumber || !poolId || !providerId || !serviceAccountEmail) return null;
  return { projectId, projectNumber, poolId, providerId, serviceAccountEmail };
}

/** STS가 받는 대상(audience) — 풀 공급업체의 전체 리소스 이름. */
export function workloadIdentityAudience(config: WorkloadIdentityConfig): string {
  return `//iam.googleapis.com/projects/${config.projectNumber}/locations/global/workloadIdentityPools/${config.poolId}/providers/${config.providerId}`;
}

function impersonationUrl(config: WorkloadIdentityConfig): string {
  return `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(config.serviceAccountEmail)}:generateAccessToken`;
}

type RequestContextHolder = { [VERCEL_REQUEST_CONTEXT]?: { get?: () => { headers?: Record<string, string | undefined> } } };

/** 지금 요청의 Vercel OIDC 토큰. Vercel 프로젝트에서 OIDC가 꺼져 있으면 헤더가 없다. */
export function readVercelOidcToken(env: Env = process.env): string {
  const context = (globalThis as RequestContextHolder)[VERCEL_REQUEST_CONTEXT]?.get?.();
  const token = nonEmpty(context?.headers?.[VERCEL_OIDC_HEADER]) ?? nonEmpty(env.VERCEL_OIDC_TOKEN);
  if (!token) {
    // 운영자용 상세는 서버 로그에만(B5-017).
    console.error("Vercel OIDC token is missing. Enable OIDC federation in the Vercel project settings (Settings › Security).");
    throw new Error("server-credentials-missing");
  }
  return token;
}

/** Firestore 클라이언트(google-auth-library `external_account`)에 넘기는 설정. 토큰 공급은 요청마다 `readVercelOidcToken`. */
export function externalAccountCredentials(config: WorkloadIdentityConfig, readToken: () => string = readVercelOidcToken) {
  return {
    type: "external_account",
    audience: workloadIdentityAudience(config),
    subject_token_type: JWT_TOKEN_TYPE,
    token_url: STS_TOKEN_URL,
    service_account_impersonation_url: impersonationUrl(config),
    subject_token_supplier: { getSubjectToken: async () => readToken() },
  };
}

async function postJson(url: string, body: unknown, fetchImpl: typeof fetch, bearer?: string): Promise<Record<string, unknown>> {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    console.error(`Workload identity token request failed: ${url} ${response.status} ${text.slice(0, 500)}`);
    throw new Error("server-credentials-missing");
  }
  return JSON.parse(text) as Record<string, unknown>;
}

/** OIDC 토큰 → STS 연합 토큰 → 서비스 계정 접근 토큰. 반환은 firebase-admin `GoogleOAuthAccessToken` 모양. */
export async function exchangeForServiceAccountToken(
  config: WorkloadIdentityConfig,
  subjectToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ access_token: string; expires_in: number }> {
  const federated = await postJson(STS_TOKEN_URL, {
    grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
    audience: workloadIdentityAudience(config),
    scope: CLOUD_PLATFORM_SCOPE,
    requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
    subjectTokenType: JWT_TOKEN_TYPE,
    subjectToken,
  }, fetchImpl);
  if (typeof federated.access_token !== "string") throw new Error("server-credentials-missing");

  const impersonated = await postJson(impersonationUrl(config), { scope: ADMIN_SCOPES }, fetchImpl, federated.access_token);
  const expireAt = typeof impersonated.expireTime === "string" ? Date.parse(impersonated.expireTime) : NaN;
  if (typeof impersonated.accessToken !== "string" || !Number.isFinite(expireAt)) throw new Error("server-credentials-missing");
  return {
    access_token: impersonated.accessToken,
    expires_in: Math.max(0, Math.floor((expireAt - Date.now()) / 1000)),
  };
}

/**
 * firebase-admin `Credential`(getAccessToken 하나)을 만족한다. 받은 토큰을 인스턴스에 두고 만료 5분 전까지 다시 쓴다 —
 * 요청마다 교환하면 STS·IAM 왕복 2회가 붙는다. 동시에 만료를 본 요청은 교환 1회를 나눠 쓴다.
 */
export class WorkloadIdentityCredential {
  private cached: { token: string; expiresAt: number } | null = null;
  private pending: Promise<{ token: string; expiresAt: number }> | null = null;

  constructor(
    private readonly config: WorkloadIdentityConfig,
    private readonly readToken: () => string = readVercelOidcToken,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async getAccessToken(): Promise<{ access_token: string; expires_in: number }> {
    if (!this.cached || this.cached.expiresAt - this.now() < REFRESH_BEFORE_EXPIRY_MS) {
      this.pending ??= exchangeForServiceAccountToken(this.config, this.readToken(), this.fetchImpl)
        .then((result) => ({ token: result.access_token, expiresAt: this.now() + result.expires_in * 1000 }))
        .finally(() => { this.pending = null; });
      this.cached = await this.pending;
    }
    return { access_token: this.cached.token, expires_in: Math.floor((this.cached.expiresAt - this.now()) / 1000) };
  }
}

/** firebase-admin `getFirestore`를 거치지 않고 같은 Firestore 클래스를 `external_account` 자격증명으로 만든다. */
export function createWorkloadIdentityFirestore(config: WorkloadIdentityConfig): Firestore {
  // Settings 타입은 서비스 계정 키 모양만 적어 두었지만, google-gax가 그대로 GoogleAuth({ credentials })에 넘긴다.
  const credentials = externalAccountCredentials(config) as unknown as { client_email?: string; private_key?: string };
  return new Firestore({ projectId: config.projectId, credentials });
}
