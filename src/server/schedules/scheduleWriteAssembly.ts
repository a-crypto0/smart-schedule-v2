// src/server/schedules/scheduleWriteAssembly.ts
// 근무 저장·삭제 트랜잭션의 **조립·쓰기 단계** — 판정을 통과한 항목을 저장할 문서로 만들고, 활동지원·자부담 가산을
// 그룹 배분값으로 바꾸고, 문서 쓰기와 감사 로그를 스테이징한다. 라우트에 인라인으로 있던 것을 옮겼다(3-3 / B1 3-B, A3-040).
//
// ⚠️ 여기 `stage*` 함수는 **읽기가 모두 끝난 뒤**에만 부른다(Firestore 트랜잭션은 모든 읽기가 쓰기보다 앞서야 한다).
// 커밋 전 쓰기 수 검사(`assertScheduleTransactionWrites`)는 POST·DELETE 식이 달라 각 라우트에 둔다(A3-022) — 여기서 세지 않는다.
import type { DocumentData, DocumentReference, Firestore, Transaction } from "@/server/firebase/firestore";
import { buildScheduleAuditLog, type AuditActor } from "@/domain/audit/auditLog";
import { siblingAfterBonusUpdate } from "@/server/schedules/scheduleTransaction";
import { reallocateTypeASiblings } from "@/domain/schedule/typeABonusAllocation";
import { VACANT_WORKER_NAME, isVacantWorkerId } from "@/domain/schedule/vacantWorker";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import type { ScheduleWritePass } from "@/domain/schedule/scheduleWriteCheck";
import { staffClientMutationError } from "@/domain/access/permissions";
import type { Client, Schedule, ScheduleWriteInput } from "@/types";

/** 저장할 근무 문서 1건 — 가산 재배분 뒤에 쓴다(트랜잭션 읽기 → 쓰기 순서 유지 겸 같은 문서를 두 번 쓰지 않기 위함). */
export interface PendingScheduleWrite {
  ref: DocumentReference;
  data: Omit<Schedule, "id">;
  action: "schedule.create" | "schedule.update";
  /** 되돌림 저장 — 변경 이력에만 싣는다(`ScheduleWriteInput.undo`). */
  undo?: true;
}

/** 형제 문서의 바뀐 가산 — `applySiblingBonusUpdates`가 쓰고 감사 로그를 남긴다. */
export type SiblingBonusUpdate = { schedule: Schedule; bonusHours: number };

/** 편집자 — 감사 로그 주체이면서 staff 담당 판정의 역할. */
type ScheduleEditor = AuditActor & { role: "admin" | "staff" };

/**
 * 판정을 통과한 항목 → 저장할 문서. 시간·가산은 서버 계산값(`pass.work`)이고, 대상자 이름·자정 분할 여부는 문서에
 * denormalize한다. 수정이면 만든 사람·시각을 수정 전 문서에서 이어받는다.
 */
export function buildPendingScheduleWrite(
  db: Firestore,
  item: ScheduleWriteInput,
  { client, work: result, hasWarning }: Pick<ScheduleWritePass, "client" | "work" | "hasWarning">,
  context: {
    existing: Schedule | undefined;
    workers: ReadonlyMap<string, DocumentData | undefined>;
    editorUid: string;
    now: string;
  },
): PendingScheduleWrite {
  const { existing, workers, editorUid, now } = context;
  const isVacant = isVacantWorkerId(item.workerId);
  const splitBonusAtMidnight = client.splitBonusAtMidnight === true;
  const ref: DocumentReference = item.id
    ? db.collection("schedules").doc(item.id)
    : db.collection("schedules").doc();
  const data: Omit<Schedule, "id"> = {
    date: item.date,
    clientId: item.clientId,
    clientName: client.name,
    service: item.service,
    workerId: item.workerId,
    workerName: isVacant ? VACANT_WORKER_NAME : workers.get(item.workerId)!.name,
    startTime: item.startTime,
    endTime: item.endTime,
    hours: result.effectiveHours,
    ...(result.bonusHours > 0 && { bonusHours: result.bonusHours }),
    ...(item.isOvernightEnd && { isOvernightEnd: true }),
    // 대상자 설정을 문서에 denormalize — 형제 재배분·명세서·삭제 복원이 클라이언트
    // 문서 없이도 자정 분할 여부를 알 수 있게 한다(clientName/bonusHours와 동일 패턴).
    ...(splitBonusAtMidnight && { splitBonusAtMidnight: true }),
    ...(hasWarning && { hasWarning: true }),
    ...(item.pairSupport && { pairSupport: true }),
    note: item.note,
    createdBy: existing?.createdBy ?? editorUid,
    updatedBy: editorUid,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  return { ref, data, action: existing ? "schedule.update" : "schedule.create", ...(item.undo && { undo: true }) };
}

/**
 * 활동지원·자부담 가산 일 4h 캡을 같은 근무자·같은 날짜 단위로 공유 재배분한다 — 저장 항목의 `bonusHours`를 배분값으로
 * 바꾸고(공백은 calcWork 자체 가산 그대로), 값이 바뀌는 저장돼 있던 형제를 돌려준다.
 * 활동지원이 우선 인정되므로, 예를 들어 자부담이 먼저 저장돼 있어도 같은 근무자의 활동지원을 추가하면 기존 자부담 문서의
 * bonusHours가 잔여 한도로 줄어든다(형제 갱신). 삭제 경로와 같은 함수(`reallocateTypeASiblings`) — 계산 입력은 판정을
 * 통과한 풀 전체, 기록 대상은 관여 그룹의 구성원이다.
 */
export function allocateSavedTypeABonus(
  pendingWrites: PendingScheduleWrite[],
  plannedSchedules: Schedule[],
  typeAGroupKeys: Set<string>,
  holidaySet: Set<string>,
): SiblingBonusUpdate[] {
  if (typeAGroupKeys.size === 0) return [];
  // 저장 항목은 형제 갱신에서 빼고 배분값을 아래에서 직접 문서에 싣는다.
  const pendingIds = new Set(pendingWrites.map((pending) => pending.ref.id));
  const { allocation, siblingUpdates } = reallocateTypeASiblings(
    plannedSchedules, typeAGroupKeys, holidaySet, pendingIds,
  );
  for (const pending of pendingWrites) {
    if (!isTypeABonusService(pending.data.service)) continue;
    // 공백은 그룹 배분에서 제외되므로 calcWork가 산출한 자체 가산을 그대로 둔다.
    if (isVacantWorkerId(pending.data.workerId)) continue;
    const bonusHours = (allocation.get(pending.ref.id) ?? 0) / 60;
    if (bonusHours > 0) pending.data.bonusHours = bonusHours;
    else delete pending.data.bonusHours;
  }
  return siblingUpdates;
}

/**
 * 이 트랜잭션이 바꾸는 근무의 **커밋 뒤 모습**(지우면 `null`) — 대상자-월 캐시 write-through(`clientMonthWriteThrough.ts`)의 입력.
 * 저장 문서는 `stageScheduleSaves`가 쓰는 그대로(통째로 set), 형제는 `applySiblingBonusUpdates`의 update를 반영한 것이다. 수정 전 문서는
 * 같은 id의 저장 문서로 대체되므로 따로 넣지 않는다 — 다른 대상자·다른 달로 옮겨 갔으면 그 캐시에서 빠진다.
 */
export function committedScheduleStates(
  changes: { saved?: readonly PendingScheduleWrite[]; deleted?: readonly Schedule[]; siblings?: readonly SiblingBonusUpdate[] },
  actorUid: string,
  now: string,
): Map<string, Schedule | null> {
  const states = new Map<string, Schedule | null>();
  for (const pending of changes.saved ?? []) states.set(pending.ref.id, { id: pending.ref.id, ...pending.data });
  for (const schedule of changes.deleted ?? []) states.set(schedule.id, null);
  for (const { schedule, bonusHours } of changes.siblings ?? []) {
    states.set(schedule.id, siblingAfterBonusUpdate(schedule, bonusHours, actorUid, now));
  }
  return states;
}

/** 저장 문서 쓰기 + 감사 로그(생성·수정) — 항목 순서대로. */
export function stageScheduleSaves(
  transaction: Transaction,
  db: Firestore,
  pendingWrites: PendingScheduleWrite[],
  editor: AuditActor,
  now: string,
): void {
  for (const pending of pendingWrites) {
    transaction.set(pending.ref, pending.data);
    transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
      action: pending.action,
      actor: editor,
      schedule: { id: pending.ref.id, ...pending.data },
      timestamp: now,
      undo: pending.undo,
    }));
  }
}

/**
 * 삭제 + 감사 로그 — 지울 근무 순서대로. staff는 지울 근무의 대상자를 모두 담당해야 한다(하나라도 아니면 — 없는 대상자 포함 —
 * `unassigned-client`로 트랜잭션 전체가 거부돼 아무것도 지워지지 않는다, 설계 D3-05). 지운(비활성) 담당 대상자의 근무는
 * `client-not-found`다 — 사회복지사에게는 없는 대상자다(`staffClientMutationError`, 사용자 결정 2026-11-25). 관리자는 그대로 지운다.
 * 커밋 전 쓰기 수 검사 뒤에 부른다 — 둘 다 걸리면 쓰기 상한 오류가 먼저다(종전 순서).
 */
export function stageScheduleDeletes(
  transaction: Transaction,
  db: Firestore,
  { refs, schedules, clients }: { refs: DocumentReference[]; schedules: Schedule[]; clients: Map<string, Client> },
  editor: ScheduleEditor,
  now: string,
): void {
  schedules.forEach((schedule, index) => {
    const blocked = staffClientMutationError(editor, clients.get(schedule.clientId));
    if (blocked) throw new Error(blocked);
    transaction.delete(refs[index]);
    transaction.set(db.collection("auditLogs").doc(), buildScheduleAuditLog({
      action: "schedule.delete",
      actor: editor,
      schedule,
      timestamp: now,
    }));
  });
}
