// src/domain/schedule/scheduleFormValidation.ts
// 근무 입력 폼의 필드 검증 — 저장 버튼을 눌렀을 때 "무엇이 비었는지"를 한 번에 알려준다.
//
// 서버의 `validateScheduleInput`은 잘못된 요청을 **거부**하는 것이 목적이라 첫 오류에서
// throw한다. 화면은 반대로 **다 보여줘야** 한다 — 하나 고치면 또 다른 오류가 나오는 반복을
// 막기 위해서다. 그래서 축이 다른 두 검증이 따로 있다(서버는 여전히 마지막 방어선).
//
// ScheduleModal 안에 있던 것을 옮겼다. 순수 함수라 테스트로 고정할 수 있다.
import { hasBreakDeduction } from "@/domain/service/serviceRegistry";
import { resolveBreakWindow } from "@/domain/schedule/timeMath";

/** "휴게시간 추가" 입력 — 휴게 공제 서비스(돌봄코치·일용근로)에서만 의미가 있다. */
export interface ScheduleBreakFormFields {
  service?: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  extraBreak?: boolean;
  breakStart?: string;
  breakEnd?: string;
}

export interface ScheduleFormFields extends ScheduleBreakFormFields {
  date: string;
  clientId: string;
  workerId: string;
}

export interface ScheduleFieldErrors {
  form?: string;
  client?: string;
  worker?: string;
  time?: string;
  break?: string;
}

export const BREAK_TIME_MISSING_MESSAGE = "휴게 시작·종료 시간을 입력해주세요.";
export const BREAK_TIME_OUTSIDE_MESSAGE =
  "휴게시간은 근무 시간 안에 있어야 합니다. 자정을 넘는 근무는 익일 종료를 확인해주세요.";

/** 휴게시간 추가를 체크했고 이 서비스가 휴게 공제 대상인가 — 아니면 휴게 입력은 무시한다. */
function wantsExtraBreak(form: ScheduleBreakFormFields): boolean {
  return Boolean(form.extraBreak && form.service && hasBreakDeduction(form.service));
}

/** 휴게 입력의 오류 문구. 체크하지 않았거나 휴게 공제 서비스가 아니면 undefined. */
export function breakFieldError(form: ScheduleBreakFormFields): string | undefined {
  if (!wantsExtraBreak(form)) return undefined;
  if (!form.breakStart || !form.breakEnd) return BREAK_TIME_MISSING_MESSAGE;
  const window = resolveBreakWindow(form.startTime, form.endTime, form.isOvernightEnd, form.breakStart, form.breakEnd);
  return window ? undefined : BREAK_TIME_OUTSIDE_MESSAGE;
}

/**
 * 저장·미리보기에 실을 휴게 시각. 체크했고 휴게 공제 서비스이고 두 시각이 모두 있을 때만 싣는다.
 * ⚠️ 서버는 문서를 통째로 다시 쓰므로, 체크를 풀면 필드를 빼서 보내는 것이 곧 휴게 삭제다.
 */
export function activeBreakFields(form: ScheduleBreakFormFields): { breakStart?: string; breakEnd?: string } {
  if (!wantsExtraBreak(form) || !form.breakStart || !form.breakEnd) return {};
  return { breakStart: form.breakStart, breakEnd: form.breakEnd };
}

/** 비어 있거나 앞뒤가 뒤집힌 필드를 모두 모아 돌려준다. 문제가 없으면 빈 객체. */
export function validateScheduleForm(form: ScheduleFormFields): ScheduleFieldErrors {
  const errors: ScheduleFieldErrors = {};
  if (!form.date) errors.form = "날짜를 선택해주세요.";
  if (!form.clientId) errors.client = "대상자를 선택해주세요.";
  if (!form.workerId) errors.worker = "지원인력을 선택해주세요.";
  // 자정을 넘기는 근무는 종료가 시작보다 이르다 — '익일 종료'를 체크했다면 정상이다.
  if (!form.isOvernightEnd && form.startTime >= form.endTime) {
    errors.time = "종료 시간은 시작 시간보다 이후여야 합니다. 자정을 넘기면 '익일 종료'를 체크해주세요.";
  }
  const breakError = breakFieldError(form);
  if (breakError) errors.break = breakError;
  return errors;
}

/** 검증 결과에 오류가 하나라도 있는지 */
export function hasScheduleFieldErrors(errors: ScheduleFieldErrors): boolean {
  return Object.keys(errors).length > 0;
}
