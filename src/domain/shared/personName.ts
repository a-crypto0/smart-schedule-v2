// src/domain/shared/personName.ts
// 근무·패턴·주거코치 근무에 **복사 저장된** 사람 이름(지원인력 `workerName`·주거코치 `coachName`)을 보일 때 현재 이름으로 고른다(설계 D3-04).
//
// 사본은 저장할 때 서버가 그 사람 문서의 이름으로 쓴다(`src/server/schedules/scheduleWriteAssembly.ts`·패턴·주거코치 근무 라우트).
// 개명해도 지난 문서의 사본은 그대로다 — 근무는 수만 건일 수 있어 다시 쓰지 않는다. 그래서 보일 때 고른다:
// 현재 이름(인력 디렉터리 `directories/workers` — 활성 지원인력·주거코치, 화면은 이미 구독한다) → 없으면 사본 → 둘 다 없으면 '이름 없음'.
// 사용 중지·역할을 잃은 사람은 디렉터리에 없어 사본이 유일한 이름이다. 대상자 이름은 같은 꼴의 `src/domain/client/clientName.ts`.
//
// 사람을 묶거나 셀 때는 이름이 아니라 id다(docs/errors.md 2026-09-28). 계산 근거·시나리오 스냅샷(작업본)·변경 이력(기록)의
// 이름은 바꾸지 않는다 — 그때의 값이 뜻이다.

/** 현재 이름도 사본도 없을 때. ⚠️ id로 대신하지 않는다 — 담당 밖 사람의 존재·id가 드러난다(clientName과 같은 이유). */
export const UNNAMED_PERSON = "이름 없음";

/** 사람 id → 현재 이름. 빈 이름은 넣지 않는다(사본으로 폴백하게). */
export function buildPersonNameMap(
  people: Iterable<{ id: string; name?: string | null } | null | undefined>,
): Map<string, string> {
  const names = new Map<string, string>();
  for (const person of people) {
    const name = person?.name?.trim();
    if (person && name) names.set(person.id, name);
  }
  return names;
}

/** 현재 이름 → 사본 → '이름 없음'. */
export function resolvePersonName(
  personId: string | null | undefined,
  storedName: string | null | undefined,
  nameById: ReadonlyMap<string, string>,
): string {
  return (personId ? nameById.get(personId) : undefined) || storedName || UNNAMED_PERSON;
}

/**
 * ⚠️ **바뀐 것이 없으면 원본 배열과 원본 객체를 그대로 돌려준다** — 달력은 이 목록을 메모이제이션 의존성으로 쓴다.
 * 매번 새 배열이면 개명이 없는 평상시에도 달력 전체가 다시 그려지고 검증 조회 effect까지 다시 돈다(`withCurrentClientNames`와 같다).
 * 사본이 비어 있으면(공백 근무의 "미배정" 같은 표시 포함) 현재 이름이 있을 때만 바꾼다.
 */
function withCurrentNames<T, I extends keyof T, N extends keyof T>(
  items: T[],
  idKey: I,
  nameKey: N,
  nameById: ReadonlyMap<string, string>,
): T[] {
  if (nameById.size === 0) return items;
  let changed = false;
  const next = items.map((item) => {
    const id = item[idKey];
    if (typeof id !== "string" || !id) return item;
    const current = nameById.get(id);
    if (current === undefined || current === item[nameKey]) return item;
    changed = true;
    return { ...item, [nameKey]: current };
  });
  return changed ? next : items;
}

/** 근무·패턴·명세 항목의 `workerName`을 현재 이름으로. 공백(미배정) 근무의 id는 디렉터리에 없어 그대로다. */
export function withCurrentWorkerNames<T extends { workerId?: string | null; workerName?: string }>(
  items: T[],
  nameById: ReadonlyMap<string, string>,
): T[] {
  return withCurrentNames(items, "workerId", "workerName", nameById);
}

/** 주거코치 근무의 `coachName`을 현재 이름으로. */
export function withCurrentCoachNames<T extends { coachId?: string | null; coachName?: string }>(
  items: T[],
  nameById: ReadonlyMap<string, string>,
): T[] {
  return withCurrentNames(items, "coachId", "coachName", nameById);
}
