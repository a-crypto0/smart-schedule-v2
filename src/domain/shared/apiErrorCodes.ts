// src/domain/shared/apiErrorCodes.ts
// 서버 오류 코드표 — 정본(설계 D5-05). 코드 → 묶음·HTTP 상태·기본 문구.
//
// 서버는 오류를 코드만 싣는다(`server/http/apiErrorResponse.ts`). 상태는 `apiErrorStatus`가, 화면 문구는 `apiErrorText`가
// 이 표 하나에서 읽는다 — 같은 코드는 어디서나 같은 문구다. 화면은 기능에 따라 더 알려 줄 것이 있을 때만 덮어쓴다
// (`ApiErrorOverrides` — 예: 근무 다시 계산의 '한 시간에 20번까지'). 경로마다 다른 상태는 지금 계약대로 둔다:
// 근무 저장·삭제(`/api/schedules`)는 `*-not-found`를 400으로 낸다(`server/http/scheduleMutationErrorStatus.ts`).
//
// ⚠️ 새 코드는 이 표에 함께 넣는다 — 서버가 던지는 코드가 표에 있는지, 표의 코드를 누가 던지는지는
// `src/architecture/api-error-codes.test.ts`가 본다. 문서 표는 `docs/설계-체계/06-코드표.md` '오류 코드'.
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/domain/shared/inputLimits";

export type ApiErrorGroup =
  | "auth" | "role" | "common" | "schedule" | "client" | "todo" | "pattern" | "scenario" | "coach"
  | "availability" | "holiday" | "payroll" | "account" | "signup" | "ai";

export interface ApiErrorSpec {
  group: ApiErrorGroup;
  status: number;
  /** 화면 기본 문구 — 고령 사용자도 따라 할 수 있게, 무엇을 하면 되는지까지. */
  message: string;
}

const RELOAD = "화면을 새로고침해 주세요.";

export const API_ERROR_CODES = {
  // 인증·세션 — 끝난 세션(401 토큰·403 사용 중지)은 `domain/access/sessionEnd.ts`가 이 문구로 알린다.
  "missing-token": { group: "auth", status: 401, message: "로그인이 만료되었습니다. 다시 로그인해 주세요." },
  "invalid-token": { group: "auth", status: 401, message: "로그인이 만료되었습니다. 다시 로그인해 주세요." },
  "active-user-required": { group: "auth", status: 403, message: "계정이 사용 중지되었습니다. 관리자에게 문의하세요." },
  // 임시 비밀번호 미변경·오래된 로그인은 인증 실패(401)가 아니라 거부(403)다 — 다시 로그인해도 비밀번호를 바꾸기 전에는
  // 같은 답이어야 화면이 로그인 반복에 빠지지 않는다(B5-005).
  "must-change-password": {
    group: "auth", status: 403,
    message: "임시 비밀번호를 먼저 바꿔야 합니다. 로그아웃한 뒤 관리자에게 받은 비밀번호로 다시 로그인해 주세요.",
  },
  "recent-login-required": {
    group: "auth", status: 403,
    message: "보안을 위해 로그인한 지 오래되면 비밀번호를 바꿀 수 없습니다. 로그아웃한 뒤 다시 로그인해서 바꿔 주세요.",
  },
  "maintenance-mode": { group: "auth", status: 503, message: "지금은 점검 중입니다. 잠시 후 다시 시도해 주세요." },

  // 역할
  "admin-required": { group: "role", status: 403, message: "관리자만 할 수 있습니다." },
  "editor-required": { group: "role", status: 403, message: "근무표를 편집할 권한이 없습니다." },
  "worker-required": { group: "role", status: 403, message: "지원인력 계정만 볼 수 있습니다." },
  "worker-target-required": { group: "role", status: 403, message: "지원인력 계정만 다룰 수 있습니다." },

  // 공용
  "invalid-json": { group: "common", status: 400, message: `요청 형식이 올바르지 않습니다. ${RELOAD}` },
  "request-too-large": { group: "common", status: 413, message: "한 번에 보낸 내용이 너무 큽니다. 나눠서 다시 시도해 주세요." },
  "rate-limit-exceeded": { group: "common", status: 429, message: "요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요." },
  "invalid-report-params": { group: "common", status: 400, message: "조회 조건(연/월)이 올바르지 않습니다." },
  "server-credentials-missing": {
    group: "common", status: 500,
    message: "서버 설정이 누락됐습니다(Firebase 관리자 시크릿). 배포 환경변수 설정이 필요합니다.",
  },

  // 근무 — 한도·정원·쓰기 상한·비활성 대상자는 업무 거부라 409다(공용 매핑에서도 — 예전에는 근무 경로 밖에서 500).
  "schedule-overlap": {
    group: "schedule", status: 409,
    message: "서버 기준 최신 일정과 시간이 겹쳐 저장이 거부됐습니다. 달력을 새로고침한 뒤 다시 확인해 주세요.",
  },
  "schedule-not-found": { group: "schedule", status: 404, message: `이미 삭제되거나 변경된 근무입니다. ${RELOAD}` },
  // 같은 날짜를 여럿이 동시에 저장해 락 경합이 SDK 재시도를 넘겼다 — 근무와 주거코치 근무가 같은 date-* 락을 잡는다
  // (A3-024, 사용자 결정 2026-11-18 — 자동 재시도 없음).
  "schedule-busy": {
    group: "schedule", status: 409,
    message: "같은 날짜를 다른 사람이 동시에 저장하고 있어 이번 저장이 반영되지 않았습니다. 잠시 후 다시 시도해 주세요.",
  },
  // 실행 취소의 전제(`domain/schedule/undoPrecondition.ts`) — 되돌리려는 근무를 그 사이 누가 고쳤다. 화면은 그래도 되돌릴지 묻는다.
  "schedule-changed-since-edit": {
    group: "schedule", status: 409,
    message: "그 사이 다른 사람이 이 근무를 고쳐 되돌리지 않았습니다. 달력에서 지금 모습을 확인해 주세요.",
  },
  "schedule-rate-limit-exceeded": { group: "schedule", status: 429, message: "저장 요청이 너무 잦습니다. 잠시(1분 이내) 후 다시 시도해 주세요." },
  "schedule-batch-writes-exceeded": { group: "schedule", status: 409, message: "한 번에 저장할 근무가 너무 많습니다. 기간을 나눠 다시 시도해 주세요." },
  "daily-limit-exceeded": { group: "schedule", status: 409, message: "해당 날짜의 서비스 일일 한도를 초과해 저장이 거부됐습니다." },
  "annual-limit-exceeded": { group: "schedule", status: 409, message: "돌봄코치 연간 한도를 초과해 저장이 거부됐습니다." },
  "pair-support-capacity-exceeded": {
    group: "schedule", status: 409,
    message: "같은 시간에 이미 2명이 함께 지원하고 있어 저장이 거부됐습니다. 2인 동시 지원은 2명까지입니다.",
  },
  "invalid-pair-support": { group: "schedule", status: 400, message: "2인 동시 지원은 활동지원·자부담·돌봄코치·일용근로에만 체크할 수 있습니다." },
  "invalid-assignment": {
    group: "schedule", status: 400,
    message: "선택한 지원인력에게 배정할 수 없습니다(비활성 계정이거나 지원인력 역할이 없음).",
  },
  "invalid-schedule-input": { group: "schedule", status: 400, message: "입력값이 올바르지 않아 저장이 거부됐습니다. 시간·날짜를 다시 확인해 주세요." },
  "invalid-time-range": { group: "schedule", status: 400, message: "시작·종료 시각이 올바르지 않습니다. 시간을 다시 확인해 주세요." },
  "invalid-schedule-ids": { group: "schedule", status: 400, message: `근무 목록이 올바르지 않습니다(같은 근무가 두 번 들어 있거나 잘못된 근무). ${RELOAD}` },
  "invalid-schedule-batch-size": { group: "schedule", status: 400, message: "한 번에 저장할 수 있는 근무 수를 넘었습니다. 나눠서 저장해 주세요." },
  "invalid-schedule-batch-span": { group: "schedule", status: 400, message: "한 번에 저장하는 근무의 날짜 범위가 너무 넓습니다. 기간을 나눠 저장해 주세요." },
  "invalid-recalc-range": { group: "schedule", status: 400, message: "날짜를 확인하세요 — 시작일이 종료일보다 늦거나 기간이 너무 깁니다." },
  "invalid-recalc-services": { group: "schedule", status: 400, message: "다시 계산할 서비스를 하나 이상 고르세요." },
  "invalid-recalc-apply": { group: "schedule", status: 400, message: `다시 계산 요청이 올바르지 않습니다. ${RELOAD}` },
  "invalid-recalc-client": { group: "schedule", status: 400, message: `다시 계산할 대상자를 찾지 못했습니다. ${RELOAD}` },
  "invalid-recalc-too-many": { group: "schedule", status: 400, message: "고른 날짜의 근무가 너무 많습니다. 날짜를 나눠 여러 번 실행하세요." },

  // 대상자
  // 사회복지사가 지운(비활성) 대상자를 고치면 없는 대상자와 같은 답이다(사용자 결정 2026-11-25). 근무 경로는 400.
  "client-not-found": { group: "client", status: 404, message: `대상자를 찾을 수 없습니다. ${RELOAD}` },
  "inactive-client": { group: "client", status: 409, message: "비활성화된 대상자입니다. 대상자 목록을 새로고침해 주세요." },
  "unassigned-client": { group: "client", status: 403, message: "담당하지 않는 대상자입니다." },
  "client-has-records": { group: "client", status: 409, message: "근무·할일·패턴 이력이 있어 완전 삭제할 수 없습니다." },
  "invalid-client": { group: "client", status: 400, message: `사용 중지됐거나 없는 대상자입니다. ${RELOAD}` },
  "invalid-client-batch": { group: "client", status: 400, message: `대상자 목록이 올바르지 않습니다. ${RELOAD}` },
  "invalid-client-field": { group: "client", status: 400, message: "고칠 수 없는 항목이 들어 있습니다." },
  "invalid-client-input": { group: "client", status: 400, message: "대상자 입력값이 올바르지 않습니다. 이름·서비스·한도를 다시 확인해 주세요." },
  "invalid-ltc-grade": { group: "client", status: 400, message: "장기요양 등급은 1등급~5등급·인지지원등급 중에서 골라 주세요." },
  "client-activity-total-mismatch": {
    group: "client", status: 400,
    message: "활동지원 월 한도는 재원(복지부·서울시·지역구) 합계와 같아야 합니다. 재원 칸을 다시 확인해 주세요.",
  },
  "invalid-team": { group: "client", status: 400, message: "팀 목록에 없는 팀입니다. 관리 › 대상자의 팀 목록에 먼저 추가해 주세요." },
  "invalid-assigned-staff": {
    group: "client", status: 400,
    message: `담당자로 넣을 수 없는 계정이 있습니다(사용 중지됐거나 사회복지사·지원인력이 아님). ${RELOAD}`,
  },
  // 대상자 문서의 연간 한도 값이 숫자가 아니다 — 입력값 안내로 번역되면 고칠 곳을 못 찾는다.
  "invalid-client-limit": { group: "client", status: 400, message: "대상자의 돌봄코치 연간 한도 값이 올바르지 않습니다. 관리 › 대상자에서 고쳐 주세요." },

  // 할 일
  "todo-not-found": { group: "todo", status: 404, message: `할 일을 찾을 수 없습니다. ${RELOAD}` },
  "invalid-todo-input": { group: "todo", status: 400, message: "할 일 입력값이 올바르지 않습니다. 날짜·내용을 다시 확인해 주세요." },
  "todo-changed-since-edit": {
    group: "todo", status: 409,
    message: "그 사이 다른 사람이 이 할 일을 고쳐 되돌리지 않았습니다. 달력에서 지금 모습을 확인해 주세요.",
  },
  "invalid-todo-batch": { group: "todo", status: 400, message: `할 일 목록이 올바르지 않습니다. ${RELOAD}` },

  // 반복 패턴
  "pattern-not-found": { group: "pattern", status: 404, message: `반복 패턴을 찾을 수 없습니다. ${RELOAD}` },
  "invalid-pattern-input": { group: "pattern", status: 400, message: "반복 패턴 입력값이 올바르지 않습니다. 요일·시간·서비스를 다시 확인해 주세요." },
  "invalid-pattern-batch": { group: "pattern", status: 400, message: `반복 패턴 목록이 올바르지 않습니다. ${RELOAD}` },

  // 시나리오
  "scenario-not-found": { group: "scenario", status: 404, message: "시나리오를 찾을 수 없습니다. 목록을 새로고침해 주세요." },
  "scenario-forbidden": { group: "scenario", status: 403, message: "이 시나리오는 만든 사람과 관리자만 고칠 수 있습니다." },
  "scenario-month-mismatch": { group: "scenario", status: 409, message: "시나리오의 달이 맞지 않아 저장하지 않았습니다. 시나리오를 다시 열어 주세요." },
  "invalid-scenario": { group: "scenario", status: 400, message: "시나리오 입력값이 올바르지 않습니다. 이름과 달을 다시 확인해 주세요." },

  // 주거코치
  "house-coach-shift-not-found": { group: "coach", status: 404, message: `이미 삭제되거나 변경된 근무입니다. ${RELOAD}` },
  "house-coach-shift-overlap": { group: "coach", status: 409, message: "같은 사람의 다른 근무와 시간이 겹쳐 저장이 거부됐습니다." },
  "house-coach-day-conflict": {
    group: "coach", status: 409,
    message: "해당 날짜의 기록과 충돌합니다(주휴·연차 날에는 근무를 배정할 수 없고, 하루에 마커는 1개만 가능합니다).",
  },
  // 서버가 저장 날짜가 속한 주(월~일) 전체로 잰다 — 달 경계 주는 앞뒤 달 근무도 함께 센다(A2-042).
  "coach-weekly-hour-limit-exceeded": {
    group: "coach", status: 409,
    message: "같은 주(월~일) 근무가 52시간을 넘어 저장이 거부됐습니다. 그 주의 다른 근무를 줄이거나 다른 코치에게 배정해 주세요.",
  },
  "invalid-coach": { group: "coach", status: 400, message: "선택한 주거코치에게 배정할 수 없습니다(비활성 계정이거나 코치 역할이 없음)." },
  "invalid-house-coach-shift-input": { group: "coach", status: 400, message: "주거코치 근무 입력값이 올바르지 않습니다. 날짜·시간을 다시 확인해 주세요." },
  "invalid-house-coach-shift-batch": { group: "coach", status: 400, message: `주거코치 근무 목록이 올바르지 않습니다. ${RELOAD}` },
  "invalid-house-coach-config": { group: "coach", status: 400, message: "근무 코드 설정이 올바르지 않습니다. 코드·시간을 다시 확인해 주세요." },
  "invalid-house-coach-code": {
    group: "coach", status: 400,
    message: "근무 코드로 주휴·연차·교육·회의나 '공'으로 시작하는 글자는 쓸 수 없고, 대소문자만 다른 코드도 함께 둘 수 없습니다.",
  },

  // 근무 불가·인력
  "invalid-worker": { group: "availability", status: 400, message: "배정할 수 없는 지원인력입니다(사용 중지됐거나 역할·담당이 없음)." },
  "invalid-worker-availability-input": { group: "availability", status: 400, message: "근무 불가 입력값이 올바르지 않습니다. 날짜·시간·사유를 다시 확인해 주세요." },
  "availability-month-expired": {
    group: "availability", status: 400,
    message: "보존 기간(1년)이 지난 달이라 근무 불가를 적지 않습니다. 이 달 기록은 지워집니다.",
  },

  // 공휴일
  "holiday-not-found": { group: "holiday", status: 404, message: `공휴일을 찾을 수 없습니다. ${RELOAD}` },
  "invalid-holiday-input": { group: "holiday", status: 400, message: "공휴일 입력값이 올바르지 않습니다. 날짜·이름을 다시 확인해 주세요." },
  "invalid-holiday-batch": { group: "holiday", status: 400, message: `공휴일 목록이 올바르지 않습니다. ${RELOAD}` },
  "invalid-holiday-years": { group: "holiday", status: 400, message: `공휴일 연도가 올바르지 않습니다. ${RELOAD}` },
  "invalid-holiday-period": { group: "holiday", status: 400, message: "공휴일을 받아 올 연·월이 올바르지 않습니다." },
  "invalid-holiday-api-key": { group: "holiday", status: 400, message: "공휴일 API 키를 입력해 주세요." },
  "holiday-api-key-missing": { group: "holiday", status: 400, message: "공휴일 API 키가 저장돼 있지 않습니다. 관리 › 공휴일에서 키를 먼저 저장해 주세요." },
  "holiday-api-failed": { group: "holiday", status: 502, message: "공휴일 정보를 받아 오지 못했습니다. API 키와 공공데이터포털 상태를 확인해 주세요." },

  // 단가·시급·근태
  "unit-price-not-found": { group: "payroll", status: 404, message: `단가를 찾을 수 없습니다. ${RELOAD}` },
  "invalid-unit-price-input": { group: "payroll", status: 400, message: "단가 입력값이 올바르지 않습니다. 금액·적용 시작일을 다시 확인해 주세요." },
  "invalid-unit-price-batch": { group: "payroll", status: 400, message: `단가 목록이 올바르지 않습니다. ${RELOAD}` },
  "invalid-monthly-rate-input": { group: "payroll", status: 400, message: "월 시급 입력값이 올바르지 않습니다. 연·월·금액을 다시 확인해 주세요." },
  "invalid-monthly-rate-target": {
    group: "payroll", status: 400,
    message: `시급을 정할 수 없는 사람이 들어 있습니다(없는 계정·대상자이거나 역할이 맞지 않음). ${RELOAD}`,
  },
  "staff-attendance-not-found": { group: "payroll", status: 404, message: `근태 기록을 찾을 수 없습니다. ${RELOAD}` },
  "invalid-staff": { group: "payroll", status: 400, message: `근태를 기록할 수 없는 직원입니다. ${RELOAD}` },
  "invalid-staff-attendance-input": { group: "payroll", status: 400, message: "근태 입력값이 올바르지 않습니다. 날짜·종류를 다시 확인해 주세요." },
  "invalid-staff-attendance-batch": { group: "payroll", status: 400, message: `근태 목록이 올바르지 않습니다. ${RELOAD}` },
  "invalid-staff-entitlement-input": { group: "payroll", status: 400, message: "연차 부여값이 올바르지 않습니다. 숫자로 입력해 주세요." },

  // 계정
  "login-id-taken": { group: "account", status: 409, message: "이미 사용 중인 아이디입니다." },
  "invalid-login-id": { group: "account", status: 400, message: "아이디는 영문+숫자 3~20자여야 합니다." },
  "invalid-password": {
    group: "account", status: 400,
    message: `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상 ${PASSWORD_MAX_LENGTH}자 이하로 입력해 주세요.`,
  },
  "invalid-name": { group: "account", status: 400, message: "이름을 올바르게 입력해 주세요." },
  "invalid-roles": { group: "account", status: 400, message: "역할을 1개 이상 선택해 주세요. 목록에 있는 역할만 저장할 수 있습니다." },
  "invalid-uid": { group: "account", status: 400, message: `계정 정보가 올바르지 않습니다. ${RELOAD}` },
  "invalid-active-state": { group: "account", status: 400, message: `사용 상태 값이 올바르지 않습니다. ${RELOAD}` },
  "invalid-empty-update": { group: "account", status: 400, message: "바꿀 내용이 없습니다." },
  "invalid-action": { group: "account", status: 400, message: `가입 신청 처리 요청이 올바르지 않습니다. ${RELOAD}` },
  "user-not-found": { group: "account", status: 404, message: `계정을 찾을 수 없습니다. ${RELOAD}` },
  "signup-not-pending": { group: "account", status: 409, message: "이미 처리된 가입 신청입니다. 화면을 새로 고쳐 주세요." },
  // 승인 대기 계정은 가입 승인으로만 켠다(설계 D4-02 ⑤) — 사용 켜기(`/active`)로 켜면 역할·승인 기록 없이 열린다.
  "account-pending-approval": { group: "account", status: 409, message: "승인 대기 중인 계정입니다. 가입 신청 목록에서 승인해 주세요." },
  "cannot-remove-own-admin": { group: "account", status: 400, message: "본인 계정의 관리자 역할은 제거할 수 없습니다." },
  "cannot-deactivate-self": { group: "account", status: 400, message: "본인 계정은 사용 중지할 수 없습니다." },
  // 마지막 활성 관리자를 끄거나 관리자 역할을 빼려 했다 — 지금 상태(남은 관리자 수)와 부딪힌다(B5-015). 본인 사용 중지는 400.
  "cannot-remove-last-admin": { group: "account", status: 409, message: "남은 관리자가 없게 되어 바꿀 수 없습니다. 다른 관리자 계정을 먼저 켜 주세요." },
  // 계정 정합성 — 앞서 바꾼 저장소를 되돌렸거나(mutation-failed) 되돌리기마저 실패했다(repair-required). 서버 실패라 500.
  "account-mutation-failed": { group: "account", status: 500, message: "계정을 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요." },
  "account-consistency-repair-required": {
    group: "account", status: 500,
    message: "계정을 바꾸다 멈췄습니다. 로그인 정보와 계정 목록이 어긋났을 수 있으니 관리자에게 알려 주세요.",
  },
  // 비밀번호는 바뀌었는데 임시 표시 끄기·변경 이력을 쓰지 못했다(D10-05) — 화면이 '바뀌었다'고 알리고 다시 로그인한다.
  "password-changed-record-failed": {
    group: "account", status: 500,
    message: "비밀번호는 바뀌었습니다 — 이제부터 새 비밀번호로 로그인하세요. 기록이 늦어 한 번 더 바꾸라고 나올 수 있습니다.",
  },
  "invalid-confirmation": { group: "account", status: 400, message: "확인 문구가 맞지 않습니다. 안내된 문구를 그대로 입력해 주세요." },
  "data-reset-in-progress": { group: "account", status: 409, message: "다른 초기화가 진행 중입니다. 상태를 확인하세요." },
  "data-reset-failed": { group: "account", status: 500, message: "초기화 중 오류가 발생했습니다. 상태를 확인한 뒤 '이어서 초기화'를 눌러 주세요." },

  // 가입·최초 설정
  // 가입 대기·일일 상한은 서버 오류가 아니라 한도다(500이면 오류 모니터링이 오염된다).
  "signup-paused": { group: "signup", status: 429, message: "승인을 기다리는 가입 신청이 많아 지금은 받지 않습니다. 센터 관리자에게 문의해 주세요." },
  "signup-daily-limit": { group: "signup", status: 429, message: "오늘은 가입 신청을 더 받을 수 없습니다. 내일 다시 시도하거나 센터 관리자에게 문의해 주세요." },
  "setup-not-configured": { group: "signup", status: 503, message: "서버에 최초 설정 비밀값이 없습니다. 배포 환경변수 설정이 필요합니다." },
  "setup-forbidden": { group: "signup", status: 403, message: "최초 설정 비밀값이 맞지 않습니다. 설정 주소를 다시 확인해 주세요." },
  "setup-completed": { group: "signup", status: 409, message: "이미 계정이 있습니다. 로그인 화면에서 로그인해 주세요." },
  "setup-in-progress": { group: "signup", status: 409, message: "다른 화면에서 최초 설정을 하고 있습니다. 잠시 후 로그인 화면에서 확인해 주세요." },

  // AI — 제공자 거부·형식 오류는 서버 오류가 아니라 바깥 서비스 실패라 502, 한도 429, 시간 초과 504.
  // 기능별 문구(근무 불가 해석·근무표 조정)는 `services/ai-provider-error.ts`가 덮어쓴다.
  "ai-not-configured": { group: "ai", status: 503, message: "AI 기능이 설정돼 있지 않습니다." },
  "ai-provider-quota-exceeded": { group: "ai", status: 429, message: "Gemini API 사용 한도에 도달했습니다. 잠시 후 다시 시도해 주세요." },
  "ai-provider-key-invalid": { group: "ai", status: 502, message: "Gemini API 키 설정을 확인해야 합니다. 관리자에게 문의해 주세요." },
  "ai-provider-request-invalid": { group: "ai", status: 502, message: "Gemini가 요청 형식을 거부했습니다. 관리자에게 문의해 주세요." },
  "ai-provider-permission-denied": { group: "ai", status: 502, message: "Gemini API 사용 권한이 거부되었습니다. 관리자에게 문의해 주세요." },
  "ai-provider-precondition-failed": { group: "ai", status: 502, message: "Google 프로젝트에서 Gemini 사용 조건을 충족하지 못했습니다. 관리자에게 문의해 주세요." },
  "ai-provider-model-unavailable": { group: "ai", status: 502, message: "설정된 Gemini 모델을 사용할 수 없습니다. 관리자에게 문의해 주세요." },
  "ai-provider-unavailable": { group: "ai", status: 503, message: "Gemini 연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요." },
  "ai-provider-timeout": { group: "ai", status: 504, message: "Gemini 응답 시간이 초과되었습니다. 나눠서 다시 시도해 주세요." },
  "ai-parse-refused": { group: "ai", status: 502, message: "이 내용은 해석할 수 없습니다." },
  "ai-parse-invalid-output": { group: "ai", status: 502, message: "해석 결과를 읽지 못했습니다. 문장을 나눠 다시 시도해 보세요." },
  "ai-roster-refused": { group: "ai", status: 502, message: "이 요청은 AI가 해석할 수 없습니다. 근무표 조정 내용을 다시 적어 주세요." },
  "ai-roster-invalid-output": {
    group: "ai", status: 502,
    message: "AI 해석 결과를 검증하지 못했습니다. 날짜와 시간 또는 연장량을 명확히 적어 다시 요청해 주세요.",
  },
  "invalid-ai-parse-input": { group: "ai", status: 400, message: "입력이 너무 길거나 비어 있습니다." },
  "invalid-ai-roster-input": { group: "ai", status: 400, message: "요청을 2,000자 이내로 입력하고 대상자와 지원인력 선택을 확인해 주세요." },
} as const satisfies Record<string, ApiErrorSpec>;

export type ApiErrorCode = keyof typeof API_ERROR_CODES;

/** 기능별 문구 — 표 문구보다 더 알려 줄 것이 있을 때만 쓴다(키는 표의 코드만). */
export type ApiErrorOverrides = Partial<Record<ApiErrorCode, string>>;

/** 코드가 아닌 예외를 서버가 바꿔 싣는 일반 문구(`server/http/apiErrorResponse.ts`). */
export const UNEXPECTED_API_ERROR = "Internal server error";

export function isApiErrorCode(value: unknown): value is ApiErrorCode {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(API_ERROR_CODES, value);
}

/** 오류(또는 코드 문자열)에서 메시지를 꺼낸다. */
export function errorMessageOf(error: unknown): string {
  return (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
}

const HANGUL = /[가-힣]/;

/**
 * 오류 → 화면 문구. 모든 화면이 같은 규칙이다(설계 D5-05).
 *  - 표의 코드 → 기능 문구(`overrides`) 또는 표 문구
 *  - 앱이 만든 한국어 문장(서비스가 던진 안내) → 그대로
 *  - 빈 값·서버가 지운 예외(`Internal server error`) → `fallback`
 *  - 그 밖(표에 없는 코드 — 서버 코드는 모두 표에 있으므로 화면이 만든 진단 코드(`assigned-clients-403`)뿐이다 —, 브라우저·SDK 원문)
 *    → `fallback (원문)` — 원격 지원 때 무엇이 막았는지 말로 전할 수 있게 문구 **뒤에** 붙인다(원문만 띄우지 않는다).
 */
export function apiErrorText(error: unknown, fallback: string, overrides?: ApiErrorOverrides): string {
  const message = errorMessageOf(error);
  if (isApiErrorCode(message)) return overrides?.[message] ?? API_ERROR_CODES[message].message;
  if (!message || message === UNEXPECTED_API_ERROR) return fallback;
  return HANGUL.test(message) ? message : `${fallback} (${message})`;
}
