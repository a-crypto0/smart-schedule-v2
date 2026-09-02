// src/domain/shared/pagination.ts
// 목록을 페이지로 끊는 순수 계산 — 설정의 대상자·계정 목록이 쓴다.
//
// 예전에는 "더 보기"로 20건씩 **누적**해 보여줬다. 목록이 길어지면 아래로 계속 자라
// 100명 뒤의 사람을 보려면 다섯 번 누르고 그만큼 스크롤해야 했고, 지금 몇 번째를 보고
// 있는지도 알 수 없었다. 페이지로 끊으면 화면 길이가 일정하고 "3 / 7"이 위치를 말해준다.

/** 한 페이지에 몇 건 — 대상자·계정 목록이 같은 값을 쓴다. */
export const LIST_PAGE_SIZE = 20;

/** 총 페이지 수. 항목이 없어도 1페이지다(빈 목록도 "1 / 1"로 보여야 한다). */
export function pageCountOf(total: number, pageSize: number = LIST_PAGE_SIZE): number {
  if (pageSize <= 0) return 1;
  return Math.max(1, Math.ceil(total / pageSize));
}

/**
 * 페이지 번호를 유효 범위(1..pageCount)로 눌러 담는다.
 * 마지막 페이지에서 항목이 줄어들면(삭제·검색) 빈 화면이 나오는 것을 막는다.
 */
export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(Math.trunc(page), 1), Math.max(1, pageCount));
}

/** 해당 페이지의 항목. 범위를 벗어난 페이지 번호도 clamp해서 다룬다. */
export function pageItems<T>(items: T[], page: number, pageSize: number = LIST_PAGE_SIZE): T[] {
  const safePage = clampPage(page, pageCountOf(items.length, pageSize));
  const start = (safePage - 1) * pageSize;
  return items.slice(start, start + pageSize);
}

/** 페이지 버튼 줄에 들어갈 항목 — 번호이거나 생략 표시("gap"). */
export type PageToken = number | "gap";

/**
 * 현재 페이지 주변 번호만 보여준다(첫 페이지·마지막 페이지는 항상 포함).
 * 페이지가 20개여도 버튼은 최대 7개라 좁은 화면에서도 한 줄에 들어간다.
 */
export function pageTokens(page: number, pageCount: number, radius = 1): PageToken[] {
  const current = clampPage(page, pageCount);
  const wanted = new Set<number>([1, pageCount]);
  for (let offset = -radius; offset <= radius; offset += 1) {
    const candidate = current + offset;
    if (candidate >= 1 && candidate <= pageCount) wanted.add(candidate);
  }
  const numbers = [...wanted].sort((a, b) => a - b);
  const tokens: PageToken[] = [];
  let previous: number | null = null;
  for (const number of numbers) {
    if (previous !== null && number - previous > 1) tokens.push("gap");
    tokens.push(number);
    previous = number;
  }
  return tokens;
}
