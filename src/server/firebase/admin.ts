// src/server/firebase/admin.ts
import { getApps, initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "@/server/firebase/firestore";
import {
  WorkloadIdentityCredential,
  createWorkloadIdentityFirestore,
  readWorkloadIdentityConfig,
} from "@/server/firebase/workloadIdentity";
import { getUserRoles, hasAnyRole, hasRole, primaryRole } from "@/domain/access/roles";
import { isDataResetLockActive } from "@/domain/admin/dataReset";
import type { UserRole } from "@/types";

function buildCredential() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey) return cert(JSON.parse(serviceAccountKey));

  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (projectId && clientEmail && privateKey) return cert({ projectId, clientEmail, privateKey });

  // 키가 없으면 키 없는 연결(Vercel OIDC → 워크로드 아이덴티티) — 정본 `src/server/firebase/workloadIdentity.ts`.
  const workloadIdentity = readWorkloadIdentityConfig();
  if (workloadIdentity) return new WorkloadIdentityCredential(workloadIdentity);

  // 운영자용 상세는 서버 로그에만 남기고, 응답에는 코드만 나간다(B5-017 — 무인증 경로에도 실린다).
  console.error(
    "Firebase Admin credentials are missing. Configure FIREBASE_SERVICE_ACCOUNT_KEY, FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY,"
      + " or GCP_PROJECT_NUMBER/GCP_WORKLOAD_IDENTITY_POOL_ID/GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID/GCP_SERVICE_ACCOUNT_EMAIL with FIREBASE_PROJECT_ID.",
  );
  throw new Error("server-credentials-missing");
}

function getAdminApp() {
  if (getApps().length > 0) return getApps()[0];
  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  // 에뮬레이터(e2e/통합 테스트)에서는 실제 자격증명이 필요 없다. FIRESTORE_EMULATOR_HOST가
  // 있으면 projectId만으로 초기화한다(프로덕션에는 이 변수가 없으므로 종전대로 cert 사용).
  if (process.env.FIRESTORE_EMULATOR_HOST) return initializeApp({ projectId: projectId ?? "demo-emulator" });
  return initializeApp({ credential: buildCredential(), projectId });
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}

let workloadIdentityDb: Firestore | null = null;

export function getAdminDb() {
  const app = getAdminApp();
  // firebase-admin `getFirestore`는 키·ADC가 아닌 credential을 거부한다 — 키 없는 연결은 Firestore를 따로 만든다.
  if (app.options.credential instanceof WorkloadIdentityCredential) {
    const config = readWorkloadIdentityConfig();
    if (config) return (workloadIdentityDb ??= createWorkloadIdentityFirestore(config));
  }
  return getFirestore(app);
}

/**
 * Google Cloud REST API(Cloud Monitoring 등)를 부를 OAuth 토큰. Admin SDK 서비스 계정의
 * `cloud-platform` 범위 토큰이다. 에뮬레이터 모드에는 자격증명이 없어 null이다.
 */
export async function getAdminAccessToken(): Promise<string | null> {
  const credential = getAdminApp().options.credential;
  if (!credential) return null;
  return (await credential.getAccessToken()).access_token;
}

/** Admin SDK가 붙은 프로젝트 id — 환경 변수가 없으면 서비스 계정 키의 `project_id`. */
export function getAdminProjectId(): string | null {
  const options = getAdminApp().options;
  const fromCredential = (options.credential as { projectId?: unknown } | undefined)?.projectId;
  return options.projectId ?? (typeof fromCredential === "string" ? fromCredential : null);
}

/**
 * 점검 모드 플래그의 프로세스 내 캐시.
 *
 * `systemOperations/data-reset`은 1년에 몇 번 바뀌는 문서인데 **모든 `/api/*` 호출마다**
 * 1회 읽기였다. 짧은 TTL로 웜 인스턴스의 반복 읽기를 없앤다.
 *
 * 트레이드오프: 초기화가 시작된 뒤 최대 TTL 동안 통과하는 요청이 있을 수 있다.
 * 원래도 "검사 직후 플래그가 바뀌는" 경쟁은 존재했으므로 창의 크기만 유한하게 커진다 —
 * 그래서 TTL을 초 단위로 짧게 잡는다.
 */
const MAINTENANCE_FLAG_TTL_MS = 10_000;
let maintenanceFlagCache: { running: boolean; readAt: number } | null = null;

async function isMaintenanceRunning(adminDb: Firestore): Promise<boolean> {
  const now = Date.now();
  if (maintenanceFlagCache && now - maintenanceFlagCache.readAt < MAINTENANCE_FLAG_TTL_MS) {
    return maintenanceFlagCache.running;
  }
  const operation = await adminDb.collection("systemOperations").doc("data-reset").get();
  // ⚠️ `running`만 보지 않는다 — 초기화 함수가 시간 제한으로 끊기면 표시가 `running`으로 남아 앱 전체가 503이 됐다.
  // 10분(`DATA_RESET_STALE_AFTER_MS`) 넘게 진행이 갱신되지 않은 표시는 점검으로 보지 않고, 데이터 관리 화면이 '멈춤'과
  // '이어서 초기화'를 보인다(설계 D4-03). 초기화는 묶음마다 `updatedAt`을 고쳐 쓰므로 도는 중에는 풀리지 않는다.
  const running = isDataResetLockActive(operation.data(), now);
  maintenanceFlagCache = { running, readAt: now };
  return running;
}

/** 데이터 초기화가 플래그를 바꾼 직후 같은 인스턴스가 낡은 값을 쓰지 않게 비운다. */
export function invalidateMaintenanceFlagCache(): void {
  maintenanceFlagCache = null;
}

interface ActiveUserOptions {
  /** 데이터 초기화(점검) 중에도 통과 — 초기화 경로 자신과 진행 상태 조회만 쓴다. */
  allowMaintenance?: boolean;
  /**
   * 관리자가 정한 임시 비밀번호를 아직 바꾸지 않은 계정(`mustChangePassword`)도 통과.
   * **비밀번호 변경 경로만** 쓴다 — 강제 변경 화면이 부르는 서버 API는 그것 하나뿐이다.
   */
  allowMustChangePassword?: boolean;
  /**
   * 토큰 폐기(재설정 뒤 `revokeRefreshTokens`·비밀번호 변경·Auth 비활성화)를 Auth 백엔드에 확인한다.
   * 요청마다 Auth 호출이 1번 늘어(Firestore 읽기는 아니다) 지연이 붙으므로 **민감 경로만**
   * (`/api/account/password`·`/api/admin/*`) 켠다. 나머지 경로는 ID 토큰 만료(최대 1시간)까지 통하지만
   * 비활성화는 아래 `isActive` 검사로 바로 막힌다.
   */
  checkRevoked?: boolean;
}

interface ActiveUser {
  uid: string;
  name: string;
  role: UserRole;
  roles: UserRole[];
  teams: string[];
  /** ID 토큰의 `auth_time`(초) — 실제로 비밀번호를 친 시각. 토큰을 갱신해도 바뀌지 않는다. */
  authTime: number;
}

export async function requireActiveUser(
  authorization: string | null,
  options: ActiveUserOptions = {},
): Promise<ActiveUser> {
  if (!authorization?.startsWith("Bearer ")) throw new Error("missing-token");

  const adminAuth = getAdminAuth();
  const adminDb = getAdminDb();
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(authorization.slice("Bearer ".length), options.checkRevoked === true);
  } catch (error) {
    // Firebase SDK 세부 오류를 외부에 노출하지 않고 코드로 정규화한다. 사용 중지된 Auth 계정(민감 경로의 checkRevoked가 알아챈다)은
    // 사용자 문서가 비활성일 때와 같은 `active-user-required`로 — 화면이 "만료" 대신 "사용 중지"를 안내한다(사용자 결정 2026-11-18).
    // 나머지(만료·폐기·위조)는 인증 실패다.
    if ((error as { code?: unknown } | null)?.code === "auth/user-disabled") throw new Error("active-user-required");
    throw new Error("invalid-token");
  }
  const userDoc = await adminDb.collection("users").doc(decoded.uid).get();
  const user = userDoc.data();
  if (!user?.isActive) throw new Error("active-user-required");

  const roles = getUserRoles(user);
  if (roles.length === 0) throw new Error("active-user-required");
  // 임시 비밀번호 상태는 화면 리다이렉트만으로는 강제되지 않는다 — API를 직접 부르면 그대로 일할 수
  // 있었다(B5-005). 이미 읽은 사용자 문서의 필드라 추가 읽기가 없다.
  if (user.mustChangePassword === true && !options.allowMustChangePassword) {
    throw new Error("must-change-password");
  }
  if (!options.allowMaintenance && await isMaintenanceRunning(adminDb)) {
    throw new Error("maintenance-mode");
  }

  // teams는 사회복지사 팀 단위 열람 판정에 쓴다 — 문서를 이미 읽었으므로 추가 비용이 없다.
  const teams = Array.isArray(user.teams) ? user.teams.filter((team: unknown) => typeof team === "string") : [];
  return {
    uid: decoded.uid,
    name: user.name ?? decoded.uid,
    role: primaryRole(user)!,
    roles,
    teams,
    authTime: decoded.auth_time,
  };
}

/**
 * ID 토큰만 확인한다(Auth 1회 — Firestore를 읽지 않는다). 읽기 계측 보고(`POST /api/read-meter`)처럼 사용자 문서·점검 표시를 볼 필요가 없고
 * 읽기 0이어야 하는 경로만 쓴다. 사용 중지·임시 비밀번호 계정도 통과한다 — 그런 경로는 무엇도 바꾸지 않는다.
 */
export async function requireIdToken(authorization: string | null): Promise<{ uid: string }> {
  if (!authorization?.startsWith("Bearer ")) throw new Error("missing-token");
  try {
    const decoded = await getAdminAuth().verifyIdToken(authorization.slice("Bearer ".length));
    return { uid: decoded.uid };
  } catch {
    throw new Error("invalid-token");
  }
}

export async function requireAdmin(
  authorization: string | null,
  options: ActiveUserOptions = {},
): Promise<{ uid: string; name: string }> {
  const user = await requireActiveUser(authorization, options);
  if (!hasRole(user, "admin")) throw new Error("admin-required");
  return { uid: user.uid, name: user.name };
}

export async function requireScheduleEditor(
  authorization: string | null,
  options: ActiveUserOptions = {},
): Promise<{ uid: string; name: string; role: "admin" | "staff" }> {
  const user = await requireActiveUser(authorization, options);
  if (!hasAnyRole(user, ["admin", "staff"])) throw new Error("editor-required");
  // admin 권한이 staff보다 우선(담당 제약 없음). 정규화된 단일 편집자 역할을 반환.
  return { uid: user.uid, name: user.name, role: hasRole(user, "admin") ? "admin" : "staff" };
}
