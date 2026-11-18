// src/domain/schedule/bulkSaveOrder.ts
// 150건을 넘는 일괄 저장(지난달 복사·패턴 적용·CSV 가져오기·시나리오 반영의 새 근무)의 **보내는 순서** — 청크(150건 = 독립 요청 =
// 독립 트랜잭션)에 대상자가 적게 들어가게 대상자 묶음별로 모으되, 서로의 저장 판정에 영향을 줄 수 있는 두 근무는 원래 앞뒤를 지킨다
// (3-4 3-a · B4-001). `services/schedule.service.ts`의 `saveSchedulesBatch`가 보내기 전에 부른다.
//
// 왜: 계획은 날짜순이라 150건 청크 하나가 하루 남짓에 대상자 수십 명을 담았다. 트랜잭션은 청크마다 관여 대상자·근무자 축의
// [첫 날 − 2일, 끝 날 + 2일]을 처음부터 다시 읽어 앞 청크가 막 저장한 근무를 다음 청크들이 거듭 읽었고, 청크마다 대상자 게이트·신호를
// 대상자 수만큼 썼으며(≈60명이면 쓰기 상한 480을 넘어 409 — 그래서 "30명 묶음"), 신호를 받은 달력은 청크마다 그 대상자 전원을 다시 받았다.
// 대상자 묶음별로 보내면 청크가 대상자 몇 명의 한 달이 되어 같은 축·날짜를 다시 읽지 않고 게이트·신호·재요청도 대상자마다 한 번이다
// (계측 `server/schedules/bulkSaveReads.test.ts`). 대신 청크 하나가 그 대상자들의 한 달 날짜 락을 모두 잡는다 — 그동안 같은 달의 다른
// 저장은 잠깐 기다리거나 재시도된다(락 경합이 다하면 409 `schedule-busy`).
//
// ⚠️ 판정은 그대로 서버 트랜잭션이 한다 — 이 파일은 **순서만** 바꾼다. 같은 판정이 나오는 근거:
//  서버는 항목을 순서대로 판정하고 통과한 근무를 다음 항목의 풀에 넣는다(`checkScheduleWriteBatch` — 청크가 나뉘어도 앞 청크는 저장돼 있어
//  풀에 든다). 항목 b의 판정이 보는 같은 일괄의 근무는 `mayAffectWriteCheck(a, b)`인 a뿐이다(인력 축 겹침·일일 한도는 같은 실제 인력의
//  시간이 닿는 날, 대상자 축 겹침·2인 정원·기관 일일 한도·돌봄코치 연간은 같은 대상자). 그런 두 근무의 앞뒤를 지키면 모든 항목이 앞에서
//  보는 "영향 주는 근무"가 같아 — 보내는 순서대로 귀납하면 — 항목마다 같은 판정(같은 오류 코드)이 나온다. 서로 겹치는 두 새 근무 중 어느
//  쪽이 이기는지도 그대로다. 술어가 실제 판정을 덮는지와 원래 순서·바꾼 순서의 판정 대조는 `bulkSaveOrder.test.ts`(무작위),
//  실제 라우트로 보낸 결과 대조는 `server/schedules/bulkSaveOrder.route.test.ts`.
//  수정(id 있음)이 섞이면 바꾸지 않는다 — 수정 전 문서가 다른 대상자·인력·날짜를 가리켜 이 술어로 덮을 수 없다.
import { shiftDate } from "@/domain/shared/dateHelpers";
import { isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";

/** 순서를 정하는 데 쓰는 근무 필드 — 쓰기 계약(`ScheduleWriteInput`)과 CSV 행이 모두 갖는다. */
export interface BulkSaveOrderItem {
  id?: string;
  clientId: string;
  workerId: string;
  date: string;
  isOvernightEnd?: boolean;
}

/**
 * 근무 a가 같은 요청의 풀에 있을 때 근무 b의 저장 판정(`checkScheduleWrite`)이 달라질 **수 있는지** — 대칭이고 넉넉하게 잡는다.
 *  - 같은 대상자: 늘 그렇다고 본다(대상자 축 겹침·2인 정원·기관 서비스 일일 한도·돌봄코치 연간 한도).
 *  - 같은 실제 인력(공백 제외): 같은 날(일일 한도·겹침), 또는 이웃한 날에서 앞 근무가 자정을 넘길 때(겹침). 근무는 시작일 0시부터
 *    익일 24시 안에 있어 그 밖의 두 근무는 시간이 닿지 않는다(`slotsOverlap`). 공백은 인력 축 판정을 건너뛴다(`checkWorkerOverlap`·
 *    `findDailyLimitExcess`).
 */
export function mayAffectWriteCheck(a: BulkSaveOrderItem, b: BulkSaveOrderItem): boolean {
  if (a.clientId === b.clientId) return true;
  if (a.workerId !== b.workerId || isVacantWorkerId(a.workerId)) return false;
  if (a.date === b.date) return true;
  const [earlier, later] = a.date < b.date ? [a, b] : [b, a];
  return earlier.isOvernightEnd === true && shiftDate(earlier.date, 1) === later.date;
}

/**
 * 대상자 사이의 "먼저 보내야 하는" 관계 — 다른 대상자의 근무 a가 b보다 앞에 있고 `mayAffectWriteCheck(a, b)`이면 a의 대상자 → b의 대상자.
 * 다른 대상자 사이의 영향은 같은 실제 인력의 같은 날·이웃 날뿐이라 (인력, 날짜) 칸끼리만 견준다.
 */
function clientPrecedence(items: readonly BulkSaveOrderItem[]): Map<string, Set<string>> {
  const edges = new Map<string, Set<string>>(items.map((item) => [item.clientId, new Set<string>()]));
  const byWorkerDate = new Map<string, number[]>();
  items.forEach((item, index) => {
    if (isVacantWorkerId(item.workerId)) return;
    const key = `${item.workerId}|${item.date}`;
    const cell = byWorkerDate.get(key);
    if (cell) cell.push(index);
    else byWorkerDate.set(key, [index]);
  });
  items.forEach((item, index) => {
    if (isVacantWorkerId(item.workerId)) return;
    for (const offset of [-1, 0, 1]) {
      for (const other of byWorkerDate.get(`${item.workerId}|${shiftDate(item.date, offset)}`) ?? []) {
        const before = items[other];
        if (other < index && before.clientId !== item.clientId && mayAffectWriteCheck(before, item)) {
          edges.get(before.clientId)!.add(item.clientId);
        }
      }
    }
  });
  return edges;
}

/** 강하게 이어진 대상자 묶음(Tarjan, 반복형) — 서로 앞뒤가 엇갈리는 대상자는 한 묶음이 되어 원래 순서대로 섞여 나간다. */
function stronglyConnectedGroups(edges: Map<string, Set<string>>): string[][] {
  const indexOf = new Map<string, number>();
  const lowOf = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  let counter = 0;
  for (const start of edges.keys()) {
    if (indexOf.has(start)) continue;
    const frames: Array<{ node: string; next: Iterator<string> }> = [];
    const open = (node: string) => {
      indexOf.set(node, counter);
      lowOf.set(node, counter);
      counter += 1;
      stack.push(node);
      onStack.add(node);
      frames.push({ node, next: edges.get(node)!.values() });
    };
    open(start);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const step = frame.next.next();
      if (!step.done) {
        const target = step.value;
        if (!indexOf.has(target)) open(target);
        else if (onStack.has(target)) lowOf.set(frame.node, Math.min(lowOf.get(frame.node)!, indexOf.get(target)!));
        continue;
      }
      frames.pop();
      const parent = frames[frames.length - 1];
      if (parent) lowOf.set(parent.node, Math.min(lowOf.get(parent.node)!, lowOf.get(frame.node)!));
      if (lowOf.get(frame.node) === indexOf.get(frame.node)) {
        const group: string[] = [];
        let member: string;
        do {
          member = stack.pop()!;
          onStack.delete(member);
          group.push(member);
        } while (member !== frame.node);
        groups.push(group);
      }
    }
  }
  return groups;
}

/**
 * 일괄 저장 항목을 청크로 나눠 보낼 순서로 — **대상자 묶음별로 모은다.**
 *
 * 다른 대상자의 근무가 서로의 판정에 영향을 줄 수 있으면(같은 인력이 같은 날 두 대상자를 맡는 등) 원래 앞선 쪽 대상자를 먼저 보내야 한다.
 * 그 관계로 대상자를 묶고(앞뒤가 엇갈리는 대상자끼리는 한 묶음), 묶음 사이 순서를 지키며(위상 정렬 — 같으면 원래 먼저 나온 묶음),
 * 묶음 안의 근무는 원래 순서 그대로 내보낸다. 그래서 영향 주는 두 근무의 앞뒤는 늘 원래와 같다.
 * 서로 얽힌 대상자가 많으면(같은 인력이 두 대상자를 날마다 엇갈린 순서로 맡는 식이 이어지면) 그 묶음은 예전처럼 원래(날짜) 순서로
 * 나가 읽기가 줄지 않는다(계측 tangled — 그대로).
 *
 * 150건 이하(요청 1건)나 수정이 섞인 묶음은 원래 순서 그대로다(복사본).
 */
export function orderForChunkedSave<T extends BulkSaveOrderItem>(items: readonly T[]): T[] {
  if (items.length <= MAX_SCHEDULE_BATCH_SIZE || items.some((item) => item.id)) return [...items];

  const edges = clientPrecedence(items);
  const groups = stronglyConnectedGroups(edges);
  const groupOf = new Map<string, number>();
  groups.forEach((group, index) => group.forEach((clientId) => groupOf.set(clientId, index)));
  // 묶음마다 원래 순서의 근무, 처음 나온 자리.
  const members = groups.map(() => [] as number[]);
  items.forEach((item, index) => members[groupOf.get(item.clientId)!].push(index));
  const firstIndex = members.map((indices) => indices[0]);

  // 묶음 사이 위상 정렬 — 들어오는 관계가 다 풀린 묶음 중 원래 먼저 나온 것부터.
  const successors = groups.map(() => new Set<number>());
  const incoming = groups.map(() => 0);
  edges.forEach((targets, from) => targets.forEach((to) => {
    const [a, b] = [groupOf.get(from)!, groupOf.get(to)!];
    if (a !== b && !successors[a].has(b)) {
      successors[a].add(b);
      incoming[b] += 1;
    }
  }));
  const ready = groups.map((_, index) => index).filter((index) => incoming[index] === 0);
  const order: T[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => firstIndex[a] - firstIndex[b]);
    const group = ready.shift()!;
    members[group].forEach((index) => order.push(items[index]));
    successors[group].forEach((next) => {
      incoming[next] -= 1;
      if (incoming[next] === 0) ready.push(next);
    });
  }
  return order;
}
