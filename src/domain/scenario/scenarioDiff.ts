// src/domain/scenario/scenarioDiff.ts
// 원본(실제 근무표)과 시나리오 스냅샷을 대조해 추가/삭제/유지 근무를 산출한다.
// 시나리오는 별도 id 네임스페이스라 id로 매칭할 수 없으므로 "자연 키"(대상자·인력·날짜·
// 시간·서비스·2인 동시 지원 표시·휴게 시각)로 근무를 매칭한다. 시간이 바뀐 근무는 삭제+추가로 나타난다(단순·명확).
import type { Schedule, ScenarioSchedule } from "@/types";

export interface ScenarioDiff {
  added: ScenarioSchedule[];   // 시나리오에만 있는 근무
  removed: Schedule[];         // 원본에만 있는 근무
  keptCount: number;           // 양쪽에 동일하게 있는 근무 수
}

/** 근무 한 건의 자연 키 — 동일 근무 판정 기준. */
// ⚠️ 2인 동시 지원 표시도 키에 넣는다. 시나리오에서 짝을 넣으면 근무 창이 기존 근무에도 표시를 붙이는데,
// 키에서 빠지면 그 근무가 "유지"로 잡혀 실제 근무에는 표시가 없는 채 새 짝만 써져 서버가 겹침으로 거부한다.
function naturalKey(s: Pick<Schedule, "clientId" | "workerId" | "date" | "startTime" | "endTime" | "service" | "isOvernightEnd" | "pairSupport" | "breakStart" | "breakEnd">): string {
  const key = [
    s.clientId,
    s.workerId,
    s.date,
    s.startTime,
    s.endTime,
    s.service,
    s.isOvernightEnd ? "1" : "0",
    s.pairSupport ? "pair" : "-",
  ].join("|");
  // 휴게시간 추가는 있는 근무에만 덧붙인다 — 휴게 없는 근무의 키는 예전과 같다.
  // 키에서 빠지면 휴게만 바꾼 근무가 "유지"로 잡혀 반영되지 않는다.
  return s.breakStart && s.breakEnd ? `${key}|break:${s.breakStart}-${s.breakEnd}` : key;
}

export function buildScenarioDiff(
  original: Schedule[],
  snapshot: ScenarioSchedule[],
): ScenarioDiff {
  // 원본을 키별 큐(중복 근무 대응)로 쌓는다.
  const originalByKey = new Map<string, Schedule[]>();
  for (const s of original) {
    const key = naturalKey(s);
    const bucket = originalByKey.get(key);
    if (bucket) bucket.push(s);
    else originalByKey.set(key, [s]);
  }

  const added: ScenarioSchedule[] = [];
  let keptCount = 0;
  for (const s of snapshot) {
    const bucket = originalByKey.get(naturalKey(s));
    if (bucket && bucket.length > 0) {
      bucket.shift(); // 매칭 소진 → 유지
      keptCount += 1;
    } else {
      added.push(s);
    }
  }
  // 큐에 남은 원본 근무 = 시나리오에서 사라진(삭제된) 근무
  const removed: Schedule[] = [];
  for (const bucket of originalByKey.values()) removed.push(...bucket);

  return { added, removed, keptCount };
}
