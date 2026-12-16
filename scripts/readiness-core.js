// scripts/readiness-core.js
/* eslint-env node */

const PUBLIC_FIREBASE_ENV = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
  "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
];

const SPLIT_ADMIN_ENV = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"];
// 키 없는 연결(Vercel OIDC → 워크로드 아이덴티티 — src/server/firebase/workloadIdentity.ts). 프로젝트 id는 FIREBASE_PROJECT_ID
// 또는 NEXT_PUBLIC_FIREBASE_PROJECT_ID.
const WORKLOAD_IDENTITY_ENV = [
  "GCP_PROJECT_NUMBER",
  "GCP_WORKLOAD_IDENTITY_POOL_ID",
  "GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID",
  "GCP_SERVICE_ACCOUNT_EMAIL",
];
const REQUIRED_FILES = ["firebase.json", "firestore.rules", "firestore.indexes.json", "next.config.js"];
const OPTIONAL_FILES = ["vercel.json", ".firebaserc", ".vercelignore", ".github/workflows"];

/** NEXT_PUBLIC_ 이름에 들어가면 안 되는 서버 전용 비밀값 — Gemini 키·서비스 계정·개인 키·비밀. */
const PUBLIC_SECRET_PATTERN = /GEMINI|SERVICE_ACCOUNT|PRIVATE_KEY|SECRET/i;

function serviceAccountProjectId(raw) {
  try {
    const value = JSON.parse(raw) ?? {};
    const projectId = value.project_id ?? value.projectId;
    return isSet(projectId) ? projectId.trim() : undefined;
  } catch {
    return undefined;
  }
}

function isSet(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isTruthyFlag(value) {
  return ["1", "true", "yes"].includes(String(value ?? "").trim().toLowerCase());
}

function makeCheck(id, status, message, details = {}) {
  return { id, status, message, ...details };
}

function getMissing(env, names) {
  return names.filter((name) => !isSet(env[name]));
}

function parseJson(text, label) {
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `${label} JSON parse failed: ${message}` };
  }
}

function validateServiceAccountJson(raw) {
  const parsed = parseJson(raw, "FIREBASE_SERVICE_ACCOUNT_KEY");
  if (parsed.error) return parsed;

  const value = parsed.value ?? {};
  const missing = [];
  if (!isSet(value.project_id) && !isSet(value.projectId)) missing.push("project_id");
  if (!isSet(value.client_email) && !isSet(value.clientEmail)) missing.push("client_email");
  if (!isSet(value.private_key) && !isSet(value.privateKey)) missing.push("private_key");

  if (missing.length > 0) {
    return { error: `FIREBASE_SERVICE_ACCOUNT_KEY is missing ${missing.join(", ")}` };
  }

  return { value };
}

function evaluateReadiness(options = {}) {
  const env = options.env ?? process.env;
  const fileExists = options.fileExists ?? (() => false);
  const readTextFile = options.readTextFile ?? (() => "");
  const checks = [];

  const missingPublic = getMissing(env, PUBLIC_FIREBASE_ENV);
  checks.push(
    makeCheck(
      "public-firebase-env",
      missingPublic.length === 0 ? "pass" : "warn",
      missingPublic.length === 0
        ? "All public Firebase environment variables are present."
        : `Missing public Firebase environment variables: ${missingPublic.join(", ")}`,
      { strictEnv: true },
    ),
  );

  const serviceAccountKey = env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (isSet(serviceAccountKey)) {
    const validation = validateServiceAccountJson(serviceAccountKey);
    checks.push(
      makeCheck(
        "firebase-admin-env",
        validation.error ? "fail" : "pass",
        validation.error ?? "Firebase Admin service account JSON is present and parseable.",
        { strictEnv: true },
      ),
    );
  } else {
    const missingSplit = getMissing(env, SPLIT_ADMIN_ENV);
    const missingWorkloadIdentity = getMissing(env, WORKLOAD_IDENTITY_ENV);
    const workloadIdentityProject = isSet(env.FIREBASE_PROJECT_ID) || isSet(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
    const workloadIdentityReady = missingWorkloadIdentity.length === 0 && workloadIdentityProject;
    checks.push(
      makeCheck(
        "firebase-admin-env",
        missingSplit.length === 0 || workloadIdentityReady ? "pass" : "warn",
        missingSplit.length === 0
          ? "Split Firebase Admin credentials are present."
          : workloadIdentityReady
            ? "Keyless Firebase Admin credentials (Vercel OIDC + workload identity federation) are configured."
            : `Missing Firebase Admin credentials: FIREBASE_SERVICE_ACCOUNT_KEY, ${missingSplit.join(", ")},`
              + ` or keyless ${[...missingWorkloadIdentity, ...(workloadIdentityProject ? [] : ["FIREBASE_PROJECT_ID"])].join(", ")}`,
        { strictEnv: true },
      ),
    );
  }

  const setupSecretPresent = isSet(env.SETUP_BOOTSTRAP_SECRET);
  const setupSecretRotated = isTruthyFlag(env.SETUP_BOOTSTRAP_SECRET_ROTATED);
  checks.push(
    makeCheck(
      "setup-bootstrap-secret",
      setupSecretPresent || setupSecretRotated ? "pass" : "warn",
      setupSecretPresent
        ? "SETUP_BOOTSTRAP_SECRET is present."
        : setupSecretRotated
          ? "SETUP_BOOTSTRAP_SECRET is marked as rotated or removed after initial provisioning."
          : "SETUP_BOOTSTRAP_SECRET is missing; setup POST will be unavailable until configured.",
      { strictEnv: true },
    ),
  );

  // 서버(Admin SDK)·브라우저·서비스 계정 키가 모두 같은 프로젝트를 가리켜야 한다 — 다른 프로젝트 키도 예전에는
  // 통과했다(A7-016 · B5-021). 키가 깨졌으면 firebase-admin-env가 따로 실패시킨다.
  const keyProjectId = isSet(serviceAccountKey) ? serviceAccountProjectId(serviceAccountKey) : undefined;
  const projectSources = [
    ["FIREBASE_PROJECT_ID", env.FIREBASE_PROJECT_ID],
    ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", env.NEXT_PUBLIC_FIREBASE_PROJECT_ID],
    ["FIREBASE_SERVICE_ACCOUNT_KEY.project_id", keyProjectId],
  ].filter(([, value]) => isSet(value));
  if (new Set(projectSources.map(([, value]) => value.trim())).size > 1) {
    checks.push(
      makeCheck(
        "firebase-project-match",
        "fail",
        `Firebase project ids differ: ${projectSources.map(([name, value]) => `${name}=${value}`).join(", ")}`,
      ),
    );
  } else {
    checks.push(makeCheck("firebase-project-match", "pass", "Firebase project ids are not conflicting."));
  }

  // 서버 전용 비밀값에 NEXT_PUBLIC_를 붙이면 브라우저 번들에 실린다(A1-032 — GEMINI_API_KEY 등).
  const leakedPublicSecrets = Object.keys(env)
    .filter((name) => /^NEXT_PUBLIC_/.test(name) && PUBLIC_SECRET_PATTERN.test(name) && isSet(env[name]));
  checks.push(
    makeCheck(
      "no-public-server-secrets",
      leakedPublicSecrets.length > 0 ? "fail" : "pass",
      leakedPublicSecrets.length > 0
        ? `Server-only secrets must not use the NEXT_PUBLIC_ prefix (bundled into the browser): ${leakedPublicSecrets.join(", ")}`
        : "No server-only secret uses the NEXT_PUBLIC_ prefix.",
    ),
  );

  for (const relativePath of REQUIRED_FILES) {
    checks.push(
      makeCheck(
        `required-file:${relativePath}`,
        fileExists(relativePath) ? "pass" : "fail",
        fileExists(relativePath) ? `${relativePath} exists.` : `${relativePath} is missing.`,
      ),
    );
  }

  if (fileExists("firebase.json")) {
    const parsed = parseJson(readTextFile("firebase.json"), "firebase.json");
    if (parsed.error) {
      checks.push(makeCheck("firebase-json", "fail", parsed.error));
    } else {
      const firestoreConfig = parsed.value?.firestore;
      const rulesPath = Array.isArray(firestoreConfig) ? firestoreConfig[0]?.rules : firestoreConfig?.rules;
      const indexesPath = Array.isArray(firestoreConfig) ? firestoreConfig[0]?.indexes : firestoreConfig?.indexes;
      const referencesExist = rulesPath && indexesPath && fileExists(rulesPath) && fileExists(indexesPath);
      checks.push(
        makeCheck(
          "firebase-json",
          referencesExist ? "pass" : "fail",
          referencesExist
            ? "firebase.json references existing Firestore rules and indexes files."
            : "firebase.json must reference existing Firestore rules and indexes files.",
        ),
      );
    }
  }

  if (fileExists("firestore.indexes.json")) {
    const parsed = parseJson(readTextFile("firestore.indexes.json"), "firestore.indexes.json");
    checks.push(
      makeCheck(
        "firestore-indexes-json",
        parsed.error || !Array.isArray(parsed.value?.indexes) ? "fail" : "pass",
        parsed.error ?? "firestore.indexes.json contains an indexes array.",
      ),
    );
  }

  for (const relativePath of OPTIONAL_FILES) {
    checks.push(
      makeCheck(
        `optional-file:${relativePath}`,
        fileExists(relativePath) ? "pass" : "warn",
        fileExists(relativePath)
          ? `${relativePath} exists.`
          : `${relativePath} is not present; this is acceptable if the deployment uses platform defaults.`,
      ),
    );
  }

  return checks;
}

function summarizeReadiness(checks, options = {}) {
  const strictEnv = options.strictEnv === true;
  const failureCount = checks.filter((check) => check.status === "fail" || (strictEnv && check.strictEnv && check.status === "warn")).length;
  const warningCount = checks.filter((check) => check.status === "warn" && !(strictEnv && check.strictEnv)).length;
  return { failureCount, warningCount };
}

module.exports = {
  evaluateReadiness,
  summarizeReadiness,
};
