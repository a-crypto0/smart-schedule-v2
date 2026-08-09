// src/domain/schedule/scheduleFormValidation.ts
// 근무 입력 폼의 필드 검증 — 저장 버튼을 눌렀을 때 "무엇이 비었는지"를 한 번에 알려준다.
//
// 서버의 `validateScheduleInput`은 잘못된 요청을 **거부**하는 것이 목적이라 첫 오류에서
// throw한다. 화면은 반대로 **다 보여줘야** 한다 — 하나 고치면 또 다른 오류가 나오는 반복을
// 막기 위해서다. 그래서 축이 다른 두 검증이 따로 있다(서버는 여전히 마지막 방어선).
//
// ScheduleModal 안에 있던 것을 옮겼다. 순수 함수라 테스트로 고정할 수 있다.

export interface ScheduleFormFields {
  date: string;
  clientId: string;
  workerId: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
}

export interface ScheduleFieldErrors {
  form?: string;
  client?: string;
  worker?: string;
  time?: string;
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
  return errors;
}

/** 검증 결과에 오류가 하나라도 있는지 */
export function hasScheduleFieldErrors(errors: ScheduleFieldErrors): boolean {
  return Object.keys(errors).length > 0;
}
