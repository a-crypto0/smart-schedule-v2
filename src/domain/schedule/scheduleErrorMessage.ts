// src/domain/schedule/scheduleErrorMessage.ts
// 근무/주거코치 저장·삭제 API의 오류 코드를 사용자 한국어 안내로 변환한다.
// 클라이언트 사전검증을 통과했더라도 서버가 전체 데이터 기준으로 거부한 사유
// (겹침·한도·레이트리밋·동시성)를 뭉개지 않고 그대로 표면화하기 위한 매핑이다.

const MESSAGES: Record<string, string> = {
  "schedule-overlap": "서버 기준 최신 일정과 시간이 겹쳐 저장이 거부됐습니다. 달력을 새로고침한 뒤 다시 확인해 주세요.",
  "house-coach-shift-overlap": "같은 사람의 다른 근무와 시간이 겹쳐 저장이 거부됐습니다.",
  "house-coach-day-conflict": "해당 날짜의 기록과 충돌합니다(주휴·연차 날에는 근무를 배정할 수 없고, 하루에 마커는 1개만 가능합니다).",
  // 서버가 저장 날짜가 속한 주(월~일) 전체로 잰다 — 달 경계 주는 앞뒤 달 근무도 함께 센다(A2-042).
  "coach-weekly-hour-limit-exceeded": "같은 주(월~일) 근무가 52시간을 넘어 저장이 거부됐습니다. 그 주의 다른 근무를 줄이거나 다른 코치에게 배정해 주세요.",
  "schedule-rate-limit-exceeded": "저장 요청이 너무 잦습니다. 잠시(1분 이내) 후 다시 시도해 주세요.",
  "schedule-batch-writes-exceeded": "한 번에 저장할 근무가 너무 많습니다. 기간을 나눠 다시 시도해 주세요.",
  // 같은 날짜를 여러 사람이 동시에 저장해 서버가 순서를 정하지 못했다(A3-024) — 내용 문제가 아니다.
  "schedule-busy": "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.",
  "pair-support-capacity-exceeded": "같은 시간에 이미 2명이 함께 지원하고 있어 저장이 거부됐습니다. 2인 동시 지원은 2명까지입니다.",
  "invalid-pair-support": "2인 동시 지원은 활동지원·자부담·돌봄코치·일용근로에만 체크할 수 있습니다.",
  "daily-limit-exceeded": "해당 날짜의 서비스 일일 한도를 초과해 저장이 거부됐습니다.",
  "annual-limit-exceeded": "돌봄코치 연간 한도를 초과해 저장이 거부됐습니다.",
  // 대상자 문서의 연간 한도 값이 숫자가 아니다 — `invalid-` 묶음(시간·날짜 확인)으로 번역되면 고칠 곳을 못 찾는다.
  "invalid-client-limit": "대상자의 돌봄코치 연간 한도 값이 올바르지 않습니다. 관리 › 대상자에서 고쳐 주세요.",
  "inactive-client": "비활성화된 대상자입니다. 대상자 목록을 새로고침해 주세요.",
  "invalid-assignment": "선택한 지원인력에게 배정할 수 없습니다(비활성 계정이거나 지원인력 역할이 없음).",
  "invalid-coach": "선택한 주거코치에게 배정할 수 없습니다(비활성 계정이거나 코치 역할이 없음).",
  "unassigned-client": "담당하지 않는 대상자입니다.",
  // 사회복지사가 지워진(비활성) 대상자의 근무를 고치거나 지우려 했다 — 없는 대상자와 같은 답이다(사용자 결정 2026-11-25).
  "client-not-found": "대상자를 찾을 수 없습니다. 화면을 새로고침해 주세요.",
  "schedule-not-found": "이미 삭제되거나 변경된 근무입니다. 화면을 새로고침해 주세요.",
  "house-coach-shift-not-found": "이미 삭제되거나 변경된 근무입니다. 화면을 새로고침해 주세요.",
  "missing-token": "로그인 정보가 만료됐습니다. 다시 로그인한 뒤 시도해 주세요.",
  // 토큰이 만료·폐기됐다(서버 401, 웹 SDK가 갱신을 거부해도 api-client가 이 코드로 준다). `invalid-` 묶음(입력값)보다 먼저 —
  // 예전에는 "시간·날짜를 다시 확인해 주세요"로 잘못 번역됐다.
  "invalid-token": "로그인 정보가 만료됐습니다. 다시 로그인한 뒤 시도해 주세요.",
  "editor-required": "근무를 편집할 권한이 없습니다.",
  "active-user-required": "비활성 계정입니다. 관리자에게 문의해 주세요.",
  // 사용 중에 관리자가 비밀번호를 초기화한 경우 — 화면은 아직 모른다(로그인 때만 사용자 문서를 읽는다).
  "must-change-password": "임시 비밀번호를 먼저 바꿔야 합니다. 로그아웃한 뒤 관리자에게 받은 비밀번호로 다시 로그인해 주세요.",
};

/** 서버 오류 코드 → 사용자 안내. 모르는 코드는 fallback 문구에 코드를 병기해 진단을 돕는다. */
export function scheduleErrorMessage(raw: unknown, fallback: string): string {
  const msg = (raw instanceof Error ? raw.message : typeof raw === "string" ? raw : "").trim();
  if (!msg) return fallback;
  if (MESSAGES[msg]) return MESSAGES[msg];
  if (msg.startsWith("invalid-")) return "입력값이 올바르지 않아 저장이 거부됐습니다. 시간·날짜를 다시 확인해 주세요.";
  return `${fallback} (${msg})`;
}
