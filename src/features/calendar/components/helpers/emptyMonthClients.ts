// src/features/calendar/components/helpers/emptyMonthClients.ts
// 빈 달 안내 — 고른 대상자 중 이달 근무가 한 건도 없는 대상자.
//
// 새 달을 열면 대부분 먼저 "지난달 복사"나 "패턴 적용"을 한다. 비어 있다는 것을 그 자리에서
// 알려 주고 버튼을 바로 내면 메뉴를 열어 찾지 않아도 된다. 판정은 이미 받아 둔 근무로만
// 한다 — 이 안내 때문에 새로 읽는 문서는 없다.
import type { Schedule } from "@/types";

/**
 * 고른 순서를 지킨다(안내 문구의 "○○ 님 외 n명"이 화면의 선택 순서와 맞게).
 * 공휴일 자동 카운트(`isPublicHolidaySession`)는 근무 기록이 아니라서 세지 않는다.
 */
export function clientsWithoutSchedules(
  selectedClientIds: string[],
  schedules: Pick<Schedule, "clientId" | "date" | "isPublicHolidaySession">[],
  monthPrefix: string,
): string[] {
  const scheduled = new Set(
    schedules
      .filter((schedule) => schedule.date.startsWith(monthPrefix) && !schedule.isPublicHolidaySession)
      .map((schedule) => schedule.clientId),
  );
  return selectedClientIds.filter((id) => !scheduled.has(id));
}

/**
 * 한 사람이 맡는 정도(담당 대상자 수)까지만 "일부가 비었다"를 알린다. 관리자가 전체 대상자를
 * 펼치면 이달 이용이 없는 대상자가 늘 몇 명 있어, 그때마다 안내가 뜨면 소음이 된다.
 */
export const PARTIAL_EMPTY_NOTICE_MAX_CLIENTS = 15;

/**
 * 빈 달 안내에 올릴 대상자. 고른 대상자가 **전부** 비었으면(새 달을 막 연 경우) 인원과 무관하게
 * 알리고, 일부만 비었으면 담당 규모 이하로 고른 경우에만 알린다. 알릴 것이 없으면 빈 배열.
 */
export function emptyMonthNoticeClients(
  selectedClientIds: string[],
  schedules: Pick<Schedule, "clientId" | "date" | "isPublicHolidaySession">[],
  monthPrefix: string,
): string[] {
  const emptyIds = clientsWithoutSchedules(selectedClientIds, schedules, monthPrefix);
  if (emptyIds.length === selectedClientIds.length) return emptyIds;
  return selectedClientIds.length <= PARTIAL_EMPTY_NOTICE_MAX_CLIENTS ? emptyIds : [];
}
