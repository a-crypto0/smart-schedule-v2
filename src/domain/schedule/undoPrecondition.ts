// src/domain/schedule/undoPrecondition.ts
// 실행 취소의 전제 — 되돌릴 근무·할 일이 '내가 저장한 모습' 그대로일 때만 되돌린다. 그 사이 다른 사람(또는 다른 창)이 고쳤으면
// 서버가 409(`schedule-changed-since-edit`·`todo-changed-since-edit`)로 거부하고, 화면은 그래도 되돌릴지 묻는다
// (`features/calendar/components/useUndoStack.ts`). 전제 없이 직전 문서를 다시 쓰면 그 사이의 수정을 말없이 덮어썼다.
//
// 견주는 것은 사람이 적는 칸뿐이다 — 시간·가산·이름 사본·경고 표시·작성 기록은 서버가 다시 계산하고, 같은 인력의 다른 근무를
// 저장해도(가산 재배분) 바뀐다. 그것까지 견주면 아무도 고치지 않았는데 막힌다. 키는 서버와 화면이 이 파일의 함수로 만든다.
import { staffClientMutationError } from "@/domain/access/permissions";
import { MAX_NOTE_LENGTH } from "@/domain/shared/inputLimits";
import type { Client, Schedule, ScheduleWriteInput, Todo } from "@/types";

/** 근무에서 사람이 적는 칸 — 서버는 쓰기 계약 값을 그대로 문서에 싣는다(`server/schedules/scheduleWriteAssembly.ts`). */
export type ScheduleContent = Pick<
  Schedule,
  "date" | "clientId" | "service" | "workerId" | "startTime" | "endTime" | "note" | "isOvernightEnd" | "pairSupport"
>;

/** 할 일에서 사람이 적는 칸 — 서버가 문서에 적는 모양(`writtenTodoContent`). */
export type TodoContent = Pick<Todo, "date" | "clientId" | "content" | "isDone" | "startTime" | "endTime" | "visibleToWorkers">;

/**
 * 전제 키의 길이 상한 — 메모·내용(`MAX_NOTE_LENGTH`)이 JSON 이스케이프로 최대 6배(제어 문자 `\u00XX`)가 되고 나머지 칸이 붙는다.
 * 서버는 이보다 긴 키를 받지 않는다.
 */
export const MAX_CONTENT_KEY_LENGTH = MAX_NOTE_LENGTH * 6 + 512;

export function isContentKey(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_CONTENT_KEY_LENGTH;
}

/** 없는 표시·빈 메모는 false·""와 같다 — 서버는 표시가 true일 때만 싣고, 옛 문서에는 메모가 없다. */
export function scheduleContentKey(schedule: ScheduleContent): string {
  return JSON.stringify([
    schedule.date, schedule.clientId, schedule.service, schedule.workerId, schedule.startTime, schedule.endTime,
    schedule.note ?? "", schedule.isOvernightEnd === true, schedule.pairSupport === true,
  ]);
}

export function todoContentKey(todo: TodoContent): string {
  return JSON.stringify([
    todo.date, todo.clientId ?? null, todo.content, todo.isDone === true,
    todo.startTime ?? "", todo.endTime ?? "", todo.visibleToWorkers === true,
  ]);
}

/** 할 일 저장 요청(`/api/todos` 항목). */
export interface TodoWrite {
  date: string;
  clientId: string | null;
  content: string;
  isDone?: boolean;
  startTime?: string;
  endTime?: string;
  visibleToWorkers?: boolean;
}

/**
 * 할 일 저장 요청 → 서버가 문서에 적는 칸. `/api/todos`가 이것으로 문서를 만들고, 화면은 실행 취소의 '내가 쓴 모습'을 이것으로 센다.
 * - 내용은 앞뒤 공백을 뗀다.
 * - 완료 표시가 빠지면 지금 값을 지킨다(새 할 일은 false).
 * - 공개 범위(B5-013)는 문서를 통째로 바꾸므로 늘 적는다. 빠지면 지금 값을 지킨다 — 끌어 옮기기처럼 필드를 모르는 경로가 공개를
 *   조용히 닫거나 열지 않게. 기본은 false(사회복지사만, 필드가 없던 할 일도 false)이고, 센터 공통(대상자 없음) 할 일은 지원인력이
 *   볼 길이 없으므로(rules) 늘 false다.
 */
export function writtenTodoContent(
  item: TodoWrite,
  existing: Pick<Todo, "isDone" | "visibleToWorkers"> | undefined,
): TodoContent {
  return {
    date: item.date,
    clientId: item.clientId,
    content: item.content.trim(),
    isDone: item.isDone ?? existing?.isDone ?? false,
    ...(item.startTime && item.endTime && { startTime: item.startTime, endTime: item.endTime }),
    visibleToWorkers: item.clientId ? item.visibleToWorkers ?? (existing?.visibleToWorkers === true) : false,
  };
}

/** 견줄 한 건 — `expected`는 화면이 보낸 키, `current`는 지금 문서의 키, `clientIds`는 그 문서가 걸친 대상자(지금·옮겨 갈). */
export interface ContentExpectation {
  id: string;
  expected: string;
  current: string;
  clientIds: readonly (string | null)[];
}

/**
 * 전제가 깨진 첫 문서의 id — 모두 그대로면 null. 사회복지사는 고칠 수 있는 대상자(담당·활성 — `staffClientMutationError`)에만 걸친
 * 문서를 견준다. 아니면 건너뛰어 뒤의 판정이 그 이유(`unassigned-client`·`client-not-found` 등)로 막게 한다 — 범위 밖 문서의 내용을
 * 키로 짐작해 볼 수 없게. 관리자는 모두 견준다. 서버는 다른 판정보다 먼저 부른다 — 바뀐 것을 되돌릴지는 사람이 먼저 정하고,
 * 그래도 되돌리면(전제 없이 다시 보내면) 판정을 그대로 받는다.
 */
export function firstChangedSinceEdit(
  expectations: Iterable<ContentExpectation>,
  editor: { uid: string; role: "admin" | "staff" },
  clients: ReadonlyMap<string, Pick<Client, "isActive" | "assigneeIds">>,
): string | null {
  for (const expectation of expectations) {
    const comparable = editor.role === "admin" || expectation.clientIds.every((clientId) => (
      clientId !== null && staffClientMutationError(editor, clients.get(clientId)) === null
    ));
    if (comparable && expectation.current !== expectation.expected) return expectation.id;
  }
  return null;
}

/** 근무 저장(`/api/schedules` POST)의 전제 — `ifCurrent`가 있는 항목만. 수정 전 문서가 없으면 읽기가 `schedule-not-found`로 먼저 막는다. */
export function scheduleSaveExpectations(
  items: readonly Pick<ScheduleWriteInput, "id" | "clientId" | "ifCurrent">[],
  existingById: ReadonlyMap<string, ScheduleContent>,
): ContentExpectation[] {
  return items.flatMap((item) => {
    const existing = item.id && item.ifCurrent !== undefined ? existingById.get(item.id) : undefined;
    if (!existing) return [];
    return [{
      id: item.id!, expected: item.ifCurrent!, current: scheduleContentKey(existing),
      clientIds: [item.clientId, existing.clientId],
    }];
  });
}

/** 근무 삭제(`/api/schedules` DELETE)의 전제 — 본문 `ifCurrent`(근무 id → 키)에 있는 근무만. */
export function scheduleDeleteExpectations(
  schedules: readonly (ScheduleContent & { id: string })[],
  ifCurrent: ReadonlyMap<string, string>,
): ContentExpectation[] {
  return schedules.flatMap((schedule) => {
    const expected = ifCurrent.get(schedule.id);
    return expected === undefined ? [] : [{
      id: schedule.id, expected, current: scheduleContentKey(schedule), clientIds: [schedule.clientId],
    }];
  });
}

/**
 * 삭제 본문의 `ifCurrent` — 없으면 빈 표, 모양이 틀리면(객체가 아님·지울 id 밖의 키·키 형식) null. 지울 id마다 하나까지다.
 */
export function parseDeleteContentKeys(value: unknown, ids: readonly string[]): Map<string, string> | null {
  if (value === undefined) return new Map();
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const idSet = new Set(ids);
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.some(([id, key]) => !idSet.has(id) || !isContentKey(key))) return null;
  return new Map(entries as [string, string][]);
}
