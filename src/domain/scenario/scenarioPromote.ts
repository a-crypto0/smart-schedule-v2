// src/domain/scenario/scenarioPromote.ts
// 시나리오를 실제 근무표에 반영할 때 **무엇을 쓸지** 정한다.
//
// 왜 필요한가: 예전 반영은 "대상 대상자의 그 달 근무를 전부 지우고 스냅샷 전체를 다시 저장"
// 하는 전체 교체였다. 사람이 몇 건 손본 시나리오에서는 티가 안 났지만, 자동 생성이 만드는
// 수백 건 규모에서는 세 가지가 한꺼번에 나빠진다.
//   ① 바뀌지 않은 근무까지 문서 id가 새로 생기고 감사 로그가 2배로 쌓인다
//   ② 삭제·저장이 각각 150건 청크로 쪼개져 **부분 실패**가 생긴다
//   ③ 영향 월의 reportSources 버전이 전부 올라 캐시가 통째로 식는다
// 바뀐 것만 쓰면 쓰기량은 줄지만, 청크 간 부분 실패는 여전히 가능하다.
//
// ⚠️ **삭제를 먼저 한다.** 시간이 바뀐 근무는 diff에서 삭제+추가로 나타나는데(자연 키 매칭),
// 저장을 먼저 하면 옛 근무와 시간이 겹쳐 서버가 거부한다.

import { buildScenarioDiff } from "@/domain/scenario/scenarioDiff";
import { isSchedulableClient, scheduleAssignmentIssue, type InvalidAssignmentReason } from "@/domain/schedule/scheduleWriteCheck";
import type { Client, Schedule, ScenarioBaselineItem, ScenarioSchedule, ScheduleWriteInput, Worker } from "@/types";

interface ScenarioPromotePlan {
  /** 지울 실제 문서 id */
  deleteIds: string[];
  /** 새로 만들 근무 */
  writes: ScheduleWriteInput[];
  /** 손대지 않는 근무 수 — 전체 교체 대비 아낀 쓰기다 */
  keptCount: number;
}

/** 실제 근무 문서를 저장 입력으로. hours·가산은 서버가 다시 산출하므로 보내지 않는다. */
export function toScheduleWriteInput(
  schedule: Pick<Schedule, "date" | "clientId" | "service" | "workerId" | "startTime" | "endTime" | "note" | "isOvernightEnd" | "pairSupport">,
): ScheduleWriteInput {
  return {
    date: schedule.date,
    clientId: schedule.clientId,
    service: schedule.service,
    workerId: schedule.workerId,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    note: schedule.note,
    ...(schedule.isOvernightEnd && { isOvernightEnd: true }),
    // 2인 동시 지원 표시가 빠지면 반영·복구가 짝과 겹쳐 서버에서 거부된다.
    ...(schedule.pairSupport && { pairSupport: true }),
  };
}

/**
 * 원본과 스냅샷을 대조해 **바뀐 것만** 쓰는 계획을 만든다.
 *
 * 계획은 현재 실제 근무에서 다시 계산한다. 다만 반영 중 실패하면 복구 과정에서 원본 문서 ID와
 * 갱신 시각이 달라질 수 있으므로 기존 시나리오를 다시 반영하지 않고 새 시나리오를 만든다.
 */
export function buildScenarioPromotePlan(
  original: Schedule[],
  snapshot: ScenarioSchedule[],
): ScenarioPromotePlan {
  const diff = buildScenarioDiff(original, snapshot);
  return {
    deleteIds: diff.removed.map((schedule) => schedule.id),
    writes: diff.added.map(toScheduleWriteInput),
    keptCount: diff.keptCount,
  };
}

/** 반영이 실제로 쓸 문서 수 — 화면이 "얼마나 큰 작업인지"를 미리 보여주는 데 쓴다. */
export function promoteWriteCount(plan: ScenarioPromotePlan): number {
  return plan.deleteIds.length + plan.writes.length;
}

/** 반영하면 서버가 배정 불가(`invalid-assignment`)로 막을 지원인력 한 명 — 이유와 그 인력의 근무 수. */
export interface PromoteAssignmentIssue {
  workerId: string;
  workerName: string;
  reason: InvalidAssignmentReason;
  count: number;
}

/**
 * 반영이 새로 쓸 근무(`diff.added`) 가운데 서버가 배정 불가로 막을 것을 인력·이유별로 센다(이름순).
 * 시나리오 편집은 이런 근무를 막지 않고 경고만 하고 넣는다(사용자 결정 2026-11-18) — 반영 확인 단계가 보내기 전에 보여 주고 막는다.
 * 판정은 서버와 같은 `scheduleAssignmentIssue`다. 대상자가 지워졌으면(비활성) 서버가 다른 이유로 먼저 막으므로 여기서 세지 않고,
 * 그대로 두는 근무는 다시 쓰지 않으므로 보지 않는다.
 */
export function findPromoteAssignmentIssues(
  added: readonly Pick<ScenarioSchedule, "clientId" | "workerId" | "workerName">[],
  clients: readonly Client[],
  workers: readonly Worker[],
): PromoteAssignmentIssue[] {
  const clientById = new Map(clients.map((client) => [client.id, client]));
  const workerById = new Map(workers.map((worker) => [worker.id, worker]));
  const groups = new Map<string, PromoteAssignmentIssue>();
  for (const schedule of added) {
    const client = clientById.get(schedule.clientId);
    if (!isSchedulableClient(client)) continue;
    const reason = scheduleAssignmentIssue(schedule, client, workerById.get(schedule.workerId));
    if (!reason) continue;
    const key = JSON.stringify([schedule.workerId, reason]);
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { workerId: schedule.workerId, workerName: schedule.workerName, reason, count: 1 });
  }
  return [...groups.values()].sort((a, b) => a.workerName.localeCompare(b.workerName, "ko") || a.reason.localeCompare(b.reason));
}

type FingerprintSource = Pick<Schedule, "clientId" | "workerId" | "date" | "startTime" | "endTime" | "service" | "note" | "isOvernightEnd" | "pairSupport">;

/** FNV-1a 32비트. 암호 용도가 아니라 "내용이 같은가"만 본다. */
function fnv1a(text: string, seed: number): string {
  let hash = seed;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 근무 한 건의 **사람이 바꾸는 내용**만의 지문.
 * ⚠️ bonusHours·hours·updatedAt·이름은 넣지 않는다. 같은 인력의 다른 근무를 저장하면 서버가
 *    가산을 재배분하며 이 근무의 bonusHours·updatedAt을 고치는데, 그걸 "수정"으로 보면
 *    아무도 손대지 않은 근무 때문에 반영이 막힌다.
 */
export function scheduleContentFingerprint(schedule: FingerprintSource): string {
  const text = JSON.stringify([
    schedule.clientId, schedule.workerId, schedule.date, schedule.startTime, schedule.endTime,
    schedule.service, schedule.note ?? "", schedule.isOvernightEnd === true,
    // 2인 동시 지원은 켜진 근무에만 붙인다 — 표시 없는 근무의 지문(이미 저장된 baseline)이 그대로 맞게.
    ...(schedule.pairSupport ? ["pair"] : []),
  ]);
  return fnv1a(text, 0x811c9dc5) + fnv1a(text, 0x050c5d1f);
}

/** 시나리오를 만들 때 원본 근무 한 건을 baseline 항목으로 기록한다. */
export function toScenarioBaselineItem(
  schedule: FingerprintSource & Pick<Schedule, "id"> & { updatedAt?: string },
): ScenarioBaselineItem {
  return {
    id: schedule.id,
    clientId: schedule.clientId,
    updatedAt: schedule.updatedAt ?? "",
    fingerprint: scheduleContentFingerprint(schedule),
  };
}

/** 확인 없이 지울 수 없는 근무가 왜 그런지. */
export type UnconfirmedDeletionReason =
  | "added"         // 시나리오를 만든 뒤 생긴 근무
  | "modified"      // 만든 뒤 내용이 바뀐 근무
  | "unverifiable"; // 시나리오에 원본 기록(baseline)이 없다

export interface UnconfirmedDeletion {
  schedule: Schedule;
  reason: UnconfirmedDeletionReason;
}

/**
 * 반영이 지울 근무 중 **사용자 확인이 필요한 것**을 고른다.
 * 복제 당시 그대로인 근무는 시나리오에서 지운 것이 분명하므로 확인 없이 지운다.
 * 그 밖의 근무(이후 추가·수정, 또는 원본 기록 없음)는 지우면 남의 변경을 덮을 수 있어
 * 화면이 목록을 보여주고 명시적 확인을 받는다.
 */
export function findUnconfirmedDeletions(
  removed: Schedule[],
  baseline?: Pick<ScenarioBaselineItem, "id" | "updatedAt" | "fingerprint">[],
): UnconfirmedDeletion[] {
  if (!baseline) return removed.map((schedule) => ({ schedule, reason: "unverifiable" }));
  const originalById = new Map(baseline.map((item) => [item.id, item]));
  const result: UnconfirmedDeletion[] = [];
  for (const schedule of removed) {
    const original = originalById.get(schedule.id);
    if (!original) {
      result.push({ schedule, reason: "added" });
      continue;
    }
    // fingerprint가 없는 예전 시나리오는 갱신 시각으로 판정한다.
    // 복제 당시 updatedAt이 없던 문서는 ""로 기록됐으므로 같은 기준으로 맞춰 비교한다.
    const changed = original.fingerprint
      ? original.fingerprint !== scheduleContentFingerprint(schedule)
      : original.updatedAt !== (schedule.updatedAt ?? "");
    if (changed) result.push({ schedule, reason: "modified" });
  }
  return result;
}

/** 확인 대상 목록이 바뀌면 이전 확인을 무효로 하기 위한 서명. */
export function unconfirmedDeletionSignature(items: UnconfirmedDeletion[]): string {
  return items
    .map(({ schedule, reason }) => `${schedule.id}:${reason}:${scheduleContentFingerprint(schedule)}`)
    .sort()
    .join(",");
}

/** 실패 응답은 커밋 여부를 뜻하지 않는다. 재조회 시점에 보이지 않는 원본만 찾는다. */
export function missingOriginalSchedules(original: Schedule[], current: Schedule[]): Schedule[] {
  const currentIds = new Set(current.map((schedule) => schedule.id));
  return original.filter((schedule) => !currentIds.has(schedule.id));
}
