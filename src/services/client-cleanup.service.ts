// src/services/client-cleanup.service.ts
// 대상자를 지울 때 함께 정리하는 것(설계 D4-01 · E17) — 지움 확인 창의 건수와 정리.
// 건수는 count()만(≈3읽기), 정리는 문서 id를 받아 **일반 경로**(PATCH 패턴 활성 · DELETE 근무 · DELETE 할 일)로 보낸다 — 가산 재배분·
// 캐시·신호·변경 이력을 서버가 평소처럼 처리한다. 관리자 전용이다(대상자 지움이 관리자만이고, 세 조회는 admin rules로 읽는다 —
// staff에게는 담당 밖 문서가 섞이면 쿼리 전체가 거부된다).
import { collection, getCountFromServer, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firestore";
import { COLLECTIONS } from "@/constants";
import { deleteSchedulesBatch } from "./schedule.service";
import { deleteTodosBatch } from "./todo.service";
import { togglePatternActive } from "./pattern.service";

/** `fromDate`(YYYY-MM-DD, 포함)부터의 근무·할 일 수와 켜진 반복 패턴 수. */
export interface ClientFollowUps {
  schedules: number;
  todos: number;
  activePatterns: number;
}

function followUpQueries(clientId: string, fromDate: string) {
  return {
    // 색인: schedules (clientId, date) · todos (clientId, date) — 패턴은 등호 둘이라 단일 필드 색인으로 된다.
    schedules: query(collection(db, COLLECTIONS.SCHEDULES), where("clientId", "==", clientId), where("date", ">=", fromDate)),
    todos: query(collection(db, COLLECTIONS.TODOS), where("clientId", "==", clientId), where("date", ">=", fromDate)),
    activePatterns: query(collection(db, COLLECTIONS.PATTERNS), where("clientId", "==", clientId), where("isActive", "==", true)),
  };
}

export async function countClientFollowUps(clientId: string, fromDate: string): Promise<ClientFollowUps> {
  const queries = followUpQueries(clientId, fromDate);
  const [schedules, todos, activePatterns] = await Promise.all([
    getCountFromServer(queries.schedules),
    getCountFromServer(queries.todos),
    getCountFromServer(queries.activePatterns),
  ]);
  return { schedules: schedules.data().count, todos: todos.data().count, activePatterns: activePatterns.data().count };
}

/** 지금까지 정리한 것 — 실패해도 여기까지는 끝났다(다시 누르면 남은 것만 다시 센다). */
export interface ClientCleanupDone {
  patternsOff: number;
  schedulesDeleted: number;
  todosDeleted: number;
}

/** 정리 도중 실패 — 그때까지 한 것(`done`)과 원래 오류(`reason` — 화면 문구는 이것의 코드로 고른다). */
export class ClientCleanupError extends Error {
  constructor(readonly done: ClientCleanupDone, readonly reason: unknown) {
    super("client-cleanup-failed");
  }
}

/**
 * 켜진 패턴을 끄고(늘 — 지운 대상자의 패턴은 새 근무를 만들 수 없다), `removeRecords`면 `fromDate`부터의 근무·할 일을 지운다.
 * 순서는 패턴 → 근무 → 할 일 — 패턴을 먼저 꺼야 정리하는 동안 패턴 적용이 새 근무를 만들지 않는다. `known`(확인 창이 센 건수)에서
 * 0인 것은 조회를 건너뛴다. 문서를 받는 읽기 = 정리할 문서 수.
 */
export async function cleanUpClientFollowUps(
  clientId: string,
  fromDate: string,
  { removeRecords, known }: { removeRecords: boolean; known?: ClientFollowUps | null },
): Promise<ClientCleanupDone> {
  const queries = followUpQueries(clientId, fromDate);
  const done: ClientCleanupDone = { patternsOff: 0, schedulesDeleted: 0, todosDeleted: 0 };
  try {
    if (known?.activePatterns !== 0) {
      for (const pattern of (await getDocs(queries.activePatterns)).docs) {
        await togglePatternActive(pattern.id, false);
        done.patternsOff += 1;
      }
    }
    if (removeRecords && known?.schedules !== 0) {
      const ids = (await getDocs(queries.schedules)).docs.map((doc) => doc.id);
      await deleteSchedulesBatch(ids, (count) => { done.schedulesDeleted = count; });
      done.schedulesDeleted = ids.length;
    }
    if (removeRecords && known?.todos !== 0) {
      const ids = (await getDocs(queries.todos)).docs.map((doc) => doc.id);
      await deleteTodosBatch(ids, (count) => { done.todosDeleted = count; });
      done.todosDeleted = ids.length;
    }
  } catch (error) {
    throw new ClientCleanupError({ ...done }, error);
  }
  return done;
}
