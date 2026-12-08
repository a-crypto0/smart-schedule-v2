// src/features/calendar/components/helpers/stringHash.ts
// 문자열 → 32비트 해시(31배 누적, 부호 없는 값). 색 배정 맵에 없는 id(지난 대상자·퇴사자 근무)에 "늘 같은 색"을 줄 때 쓴다.
// 할 일 카드와 인력색이 같은 누적을 각자 두던 것(A5-060). 인력색은 예전 부호 있는 누적과 같은 값을 내도록 `| 0` 뒤 절댓값을 쓴다.

export function stringHash31(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  return hash;
}
