// src/features/settings/components/pastMonthsNotice.ts
// 설정을 바꾸면 지난 달 값도 바뀐다는 알림(설계 D6-02) — 정산·이월은 저장된 값이 아니라 **지금 설정**으로 다시 계산한다.
// 달 마감(그때 값 보존)은 만들지 않았다 — 감사 요구가 생기면 다시 본다.

/** 그 해에서 이미 지난 달 — '2025년 모든 달'·'2026년 1~11월'·'2026년 1월'. 지난 달이 없으면(올해 1월·앞으로의 해) null. */
export function pastMonthsOf(year: number, today: Date = new Date()): string | null {
  const thisYear = today.getFullYear();
  if (year < thisYear) return `${year}년 모든 달`;
  if (year > thisYear) return null;
  const lastPast = today.getMonth(); // 0-based 이번 달 = 1-based 지난달
  if (lastPast < 1) return null;
  return lastPast === 1 ? `${year}년 1월` : `${year}년 1~${lastPast}월`;
}

/** 단가표를 바꿀 때 묻는 말 — 지난 달이 없으면 묻지 않는다(null). */
export function unitPriceChangeNotice(year: number, today: Date = new Date()): string | null {
  const past = pastMonthsOf(year, today);
  if (!past) return null;
  return `${past}의 장기요양 금액도 바뀐 단가로 다시 계산됩니다 — 급여·자부담 정산은 저장된 금액이 아니라 지금 단가표로 셉니다.`;
}
