// src/domain/client/clientName.ts
// 근무·할일·패턴 문서에 **복사 저장된** 대상자 이름을 화면에서 현재 이름으로 되돌린다.
//
// 왜 복사가 있나: 대상자 문서가 손에 없는 화면·경로도 이름을 보여야 한다 — 지운(비활성) 대상자의 근무,
// 대상자 목록을 받기 전의 화면, 변경 이력·내보내기. 저장할 때마다 서버가 그때의 대상자 이름으로 쓴다
// (`src/server/schedules/scheduleWriteAssembly.ts`). 명세서는 저장된 사본이 아니라 현재 이름으로 계산한다(`clientNames` 게이트).
// 문제는 **개명하면 그 복사본이 갱신되지 않는다**는 것이다(docs/errors.md 2026-09-28) — `/api/clients` 수정 경로는
// 대상자 문서·검색 요약·감사 로그 셋만 쓰고, 근무는 수만 건일 수 있어 한 트랜잭션
// (500쓰기 상한)에서 고칠 수도 없다.
//
// 그래서 **화면은 대상자 문서가 손에 있으면 현재 이름을 쓰고**, 저장된 복사본은 백필로
// 맞춘다. 대상자 문서가 없으면(비활성·삭제·담당 밖) 저장된 복사본으로 폴백한다 —
// 여기서 문서 id를 대신 보여주면 담당 밖 대상자의 존재가 드러난다.
import type { Client } from "@/types";

/** 대상자 이름 조회용 최소 맵. `clients` 배열을 매번 훑지 않기 위한 것이다. */
export function buildClientNameMap(clients: Array<Pick<Client, "id" | "name">>): Map<string, string> {
  return new Map(clients.map((client) => [client.id, client.name]));
}

/**
 * 대상자 문서의 현재 이름이 정본. 없으면 문서에 저장된 복사본을 그대로 쓴다.
 * ⚠️ 폴백을 문서 id로 하면 안 된다 — 이름을 못 찾았다는 이유로 id를 노출하면
 * 담당 밖 대상자의 존재가 보인다(`ScenarioComparePanel`이 같은 이유로 행을 아예 뺀다).
 */
export function resolveClientName(
  clientId: string,
  storedName: string,
  nameById: Map<string, string>,
): string {
  return nameById.get(clientId) ?? storedName;
}

/**
 * 근무·할일·패턴 목록의 `clientName`을 현재 이름으로 바꿔 돌려준다.
 *
 * ⚠️ **바뀐 것이 없으면 원본 배열과 원본 객체를 그대로 돌려준다.** 이 목록은 달력 전체가
 * 메모이제이션 의존성으로 쓰기 때문에, 매번 새 배열을 만들면 개명이 없는 평상시에도
 * 화면 전체가 다시 그려지고 검증 조회 effect까지 다시 돈다(읽기 예산에 그대로 얹힌다).
 *
 * 저장 경로에는 영향이 없다 — 근무 저장은 `clientName`을 보내지 않고 서버가 대상자
 * 문서에서 다시 denormalize한다.
 */
export function withCurrentClientNames<
  T extends { clientId?: string | null; clientName?: string },
>(
  items: T[],
  nameById: Map<string, string>,
): T[] {
  let changed = false;
  const next = items.map((item) => {
    // `clientId`가 없으면(할일의 센터 공통 업무) 바꿀 대상자가 없다.
    if (!item.clientId || item.clientName === undefined) return item;
    const current = nameById.get(item.clientId);
    if (current === undefined || current === item.clientName) return item;
    changed = true;
    return { ...item, clientName: current };
  });
  return changed ? next : items;
}
