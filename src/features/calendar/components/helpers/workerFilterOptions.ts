// src/features/calendar/components/helpers/workerFilterOptions.ts
// 달력 툴바 "지원인력" 필터에 넣을 사람 목록.
//
// 센터 전체 인력을 그대로 쏟으면 대상자를 골라 놓고도 수십 명을 훑어야 한다. 대상자를
// 골랐다면 **그 대상자와 관계있는 인력만** 남긴다. 다만 목록에서 사람을 지우는 일이라
// 아래 셋은 반드시 남긴다 — 없으면 화면에 보이는 근무를 필터로 집을 수 없게 된다.
//
//   ① 담당(assignedStaffIds) — 기본 근거
//   ② 이번 달 그 대상자의 근무에 실제로 등장하는 인력 — 배정이 나중에 바뀌어 담당에서
//      빠졌어도 카드는 달력에 남아 있다. 목록에서 지우면 그 카드를 좁힐 방법이 사라진다.
//   ③ 지금 필터에 이미 선택된 인력 — 목록에서 사라지면 **해제할 수도 없다**(필터가 걸린
//      채로 아무 근무도 안 보이는 상태에 갇힌다).
//
// 주거코치는 대상자 배정과 무관하다(주거코치 근무는 coachId로만 좁힌다) — 그래서 대상자를
// 고른 순간 ①②의 근거를 하나도 만들 수 없고, 남겨두면 "이 대상자와 관계있는 인력"이라는
// 목록의 뜻이 깨진다. 그래서 대상자를 고르면 코치는 뺀다. 다만 ③(이미 선택된 인력)은 코치에게도
// 그대로 적용되므로 필터에 걸린 코치는 남아 해제할 수 있고, 겸직(코치+지원인력) 계정이 그 대상자를
// 담당하거나 근무가 있으면 ①②로 남는다. 코치 근무만 보려면 대상자 선택을 비우면 된다.
import type { Client, Schedule, Worker } from "@/types";

export interface WorkerFilterOptionsInput {
  /** 지원인력 디렉터리 */
  workers: Worker[];
  /** 주거코치 디렉터리 — 겸직이면 workers와 겹칠 수 있다 */
  coaches: Worker[];
  clients: Client[];
  /** 달력 대상자 필터. 비어 있으면 좁힐 근거가 없다 */
  selectedClientIds: string[];
  /** 이번 달(화면에 로드된) 근무 */
  monthSchedules: Schedule[];
  /** 지원인력 필터에 이미 선택된 id */
  selectedWorkerIds: string[];
}

/**
 * 겸직(주거코치 + 지원인력) 계정은 두 디렉터리에 모두 들어 있어 그대로 이으면 **목록에 두 번**
 * 나온다. id로 합치고 이름 순으로 정렬한다.
 */
function mergeDirectory(workers: Worker[], coaches: Worker[]): Worker[] {
  const byId = new Map<string, Worker>();
  for (const worker of [...workers, ...coaches]) {
    if (!byId.has(worker.id)) byId.set(worker.id, worker);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

export function buildWorkerFilterOptions({
  workers,
  coaches,
  clients,
  selectedClientIds,
  monthSchedules,
  selectedWorkerIds,
}: WorkerFilterOptionsInput): Worker[] {
  const directory = mergeDirectory(workers, coaches);
  if (selectedClientIds.length === 0) return directory;

  const clientIds = new Set(selectedClientIds);
  const keep = new Set<string>(selectedWorkerIds);
  for (const client of clients) {
    if (!clientIds.has(client.id)) continue;
    for (const staffId of client.assignedStaffIds ?? []) keep.add(staffId);
  }
  for (const schedule of monthSchedules) {
    if (clientIds.has(schedule.clientId)) keep.add(schedule.workerId);
  }

  return directory.filter((worker) => keep.has(worker.id));
}
