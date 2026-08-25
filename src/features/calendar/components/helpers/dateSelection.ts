// src/features/calendar/components/helpers/dateSelection.ts
// 달력 날짜 셀의 다중 선택 규칙 — 엑셀의 shift+클릭 범위 선택을 날짜 축으로 옮긴 것.
//
// 범위는 **달력 격자(7열)가 아니라 날짜 순**으로 잡는다. 격자 사각형으로 잡으면
// "6일부터 20일까지"가 요일별로 뚝뚝 끊긴 집합이 되어 근무표 작업과 맞지 않는다.

/** 선택 목록에서 한 날짜를 켜고 끈다(Ctrl+클릭·범위 선택 모드의 개별 토글). */
export function toggleDateSelection(selected: readonly string[], date: string): string[] {
  return selected.includes(date)
    ? selected.filter((entry) => entry !== date)
    : [...selected, date].sort();
}

/**
 * 기준(anchor)과 대상(target) 사이의 날짜를 **양 끝 포함**으로 돌려준다.
 * 두 날짜 중 하나라도 이번 달 목록에 없으면 대상 하나만 돌려준다(격자 밖 셀 방어).
 */
export function resolveDateRange(
  anchor: string,
  target: string,
  monthDates: readonly string[],
): string[] {
  const from = monthDates.indexOf(anchor);
  const to = monthDates.indexOf(target);
  if (from === -1 || to === -1) return monthDates.includes(target) ? [target] : [];
  const [start, end] = from <= to ? [from, to] : [to, from];
  return monthDates.slice(start, end + 1);
}

/**
 * 기존 선택에 범위를 더한다(합집합). 엑셀에서 shift+클릭이 이전 선택을 지우지 않는 것과 같다 —
 * 여러 구간을 이어 붙일 수 있어야 "월·수·금 세 주"처럼 흩어진 선택을 만들 수 있다.
 */
export function mergeDateRange(selected: readonly string[], range: readonly string[]): string[] {
  return [...new Set([...selected, ...range])].sort();
}
