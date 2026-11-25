/* eslint-env node */
// scripts/lib/firebaseTarget.js
/*
 * 운영 스크립트가 **어느 Firebase 프로젝트에 붙는지** — 무엇을 읽거나 쓰기 전에 먼저 보인다(종합분석 B5-021 · A7-011).
 *
 * 예전 스크립트는 자격증명만 읽고 바로 붙어서, 운영 키가 남은 셸에서 "에뮬레이터에서 미리 보기"를 돌리면
 * 운영 데이터를 읽고 고쳐도 화면에 아무 표시가 없었다. 이제 첫 줄에 대상이 나온다.
 *
 * Admin SDK는 `initializeApp({ projectId })`의 projectId를 키의 project_id보다 먼저 쓴다 — 그래서 실제 대상은
 * FIREBASE_PROJECT_ID → NEXT_PUBLIC_FIREBASE_PROJECT_ID → 서비스 계정 키의 project_id 순이다.
 * 설정한 프로젝트와 키의 프로젝트가 다르면 아무것도 하지 않고 멈춘다(다른 프로젝트 키로 운영 프로젝트를 고치는 사고).
 */

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/** 서비스 계정 키 JSON의 project_id — 키가 없거나 깨졌으면 undefined(자격증명 단계가 따로 알린다). */
function serviceAccountProjectId(env) {
  const raw = nonEmpty(env.FIREBASE_SERVICE_ACCOUNT_KEY);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return nonEmpty(parsed && (parsed.project_id ?? parsed.projectId));
  } catch {
    return undefined;
  }
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ kind: "emulator" | "project", projectId: string | undefined, emulatorHost?: string,
 *   keyProjectId?: string, mismatch: boolean, label: string }}
 */
function describeFirebaseTarget(env = process.env) {
  const configured = nonEmpty(env.FIREBASE_PROJECT_ID) ?? nonEmpty(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const emulatorHost = nonEmpty(env.FIRESTORE_EMULATOR_HOST);
  if (emulatorHost) {
    const projectId = configured ?? "demo-emulator";
    return { kind: "emulator", projectId, emulatorHost, mismatch: false, label: `에뮬레이터 ${emulatorHost} (프로젝트 ${projectId})` };
  }
  const keyProjectId = serviceAccountProjectId(env);
  const projectId = configured ?? keyProjectId;
  const mismatch = Boolean(configured && keyProjectId && configured !== keyProjectId);
  const label = mismatch
    ? `실제 프로젝트 ${configured} — 서비스 계정 키는 ${keyProjectId} 것`
    : `실제 프로젝트 ${projectId ?? "(알 수 없음 — 자격증명을 확인하세요)"}`;
  return { kind: "project", projectId, keyProjectId, mismatch, label };
}

/**
 * 대상을 출력하고, 키와 설정이 어긋나면 멈춘다. 스크립트가 Firebase에 붙기 **전에** 부른다.
 * @param {Record<string, string | undefined>} [env]
 * @param {(line: string) => void} [log]
 */
function announceFirebaseTarget(env = process.env, log = console.log) {
  const target = describeFirebaseTarget(env);
  log(`대상: ${target.label}`);
  if (target.mismatch) {
    throw new Error(
      `FIREBASE_PROJECT_ID(또는 NEXT_PUBLIC_FIREBASE_PROJECT_ID) ${target.projectId}와 서비스 계정 키의 프로젝트 ${target.keyProjectId}가 다릅니다.`
      + " 어느 프로젝트를 고칠지 환경 변수를 맞춘 뒤 다시 실행하세요.",
    );
  }
  return target;
}

module.exports = { describeFirebaseTarget, announceFirebaseTarget };
