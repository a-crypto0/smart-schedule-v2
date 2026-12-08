// src/server/schedules/scheduleUpdateBatches.ts
// 이미 있는 근무 문서 여러 건을 고칠 때 — 근무 갱신과 그 근무의 캐시 게이트·달력 신호를 **같은 배치**로 커밋한다(설계 결정 D2-02).
// 관리 › 데이터의 '근무 다시 계산'(`src/server/routes/admin/schedule-recalc.ts`)과 운영 스크립트(`scripts/lib/migrationRunner.ts`의
// `commitScheduleUpdates`)가 함께 쓴다.
//
// 배치마다 그 배치의 근무만으로 무효화 계획을 세운다 — 저장 경로와 같은 `planScheduleCacheBumps`·`queueScheduleCacheBumps`.
// 중간에 멈춰도 커밋된 배치는 원본과 게이트가 함께 올라가 있어, 캐시가 고친 값을 모른 채 히트하는 틈이 없다.
// ⚠️ 갱신을 다 쓰고 게이트를 나중에 올리는 모양으로 되돌리지 않는다 — 그 사이에 멈추면 다시 돌려도 바뀐 근무가 없어 게이트를
//    올리지 않고, 캐시가 낡은 채 남는다.
import type { DocumentReference, Firestore, Timestamp } from "@/server/firebase/firestore";
import {
  planScheduleCacheBumps,
  queueScheduleCacheBumps,
  type ScheduleCacheBumpSource,
} from "@/server/schedules/scheduleCacheBumps";

/** 근무 문서 1건의 갱신. */
export interface ScheduleDocUpdate {
  ref: DocumentReference;
  /** 캐시 무효화 축 — 근무 문서(수정 전 값)를 그대로 넘겨도 된다. 이 갱신은 대상자·근무자·날짜를 바꾸지 않는다. */
  source: ScheduleCacheBumpSource;
  data: Record<string, unknown>;
  /**
   * 계획을 세울 때 읽은 문서의 `updateTime`. 주면 그 뒤 누가 이 근무를 고쳤을 때 배치가 거부된다(FAILED_PRECONDITION) —
   * 옛 시각으로 계산한 값을 새 근무에 덮어쓰지 않는다. 거부된 배치는 쓰지 않고 `skipped`로 센다(다시 실행하면 그때 값으로 고친다).
   */
  lastUpdateTime?: Timestamp;
}

/** 배치 하나에 담는 근무 수 — 근무 1건 = 갱신 1 + 캐시 축 최대 4(조직 월·근무자 월·대상자 월·신호)라 90건이면 쓰기 450건. */
export const SCHEDULE_UPDATES_PER_BATCH = 90;
const BATCH_WRITE_LIMIT = 500;

/** gRPC `FAILED_PRECONDITION` — 배치의 `lastUpdateTime` 조건이 맞지 않았다. */
const GRPC_FAILED_PRECONDITION = 9;

function isFailedPrecondition(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === GRPC_FAILED_PRECONDITION;
}

/**
 * 진행 — 배치를 커밋할 때마다 늘린다. 호출부가 넘기면 도중에 실패해도 그때까지 커밋한 건수를 안다(변경 이력에 남긴다).
 * `committed` = 커밋된 근무, `skipped` = 그 사이 바뀐 근무가 섞여 쓰지 않은 배치의 근무.
 */
export interface ScheduleUpdateProgress {
  batches: number;
  committed: number;
  skipped: number;
  cacheWrites: number;
}

export function emptyScheduleUpdateProgress(): ScheduleUpdateProgress {
  return { batches: 0, committed: 0, skipped: 0, cacheWrites: 0 };
}

/**
 * 갱신을 90건씩 커밋한다. 조건(`lastUpdateTime`)이 맞지 않은 배치만 건너뛰고 나머지 오류는 던진다 — 던질 때까지의 진행은 `progress`에 남는다.
 */
export async function commitScheduleUpdateBatches(
  db: Firestore,
  updates: readonly ScheduleDocUpdate[],
  now: string,
  progress: ScheduleUpdateProgress = emptyScheduleUpdateProgress(),
): Promise<ScheduleUpdateProgress> {
  for (let offset = 0; offset < updates.length; offset += SCHEDULE_UPDATES_PER_BATCH) {
    const chunk = updates.slice(offset, offset + SCHEDULE_UPDATES_PER_BATCH);
    const { bumps } = planScheduleCacheBumps(chunk.map((update) => update.source));
    if (chunk.length + bumps.length > BATCH_WRITE_LIMIT) {
      throw new Error(`배치 쓰기 ${chunk.length + bumps.length}건이 상한 ${BATCH_WRITE_LIMIT}건을 넘습니다.`);
    }
    const batch = db.batch();
    for (const update of chunk) {
      if (update.lastUpdateTime) batch.update(update.ref, update.data, { lastUpdateTime: update.lastUpdateTime });
      else batch.update(update.ref, update.data);
    }
    queueScheduleCacheBumps(batch, db, bumps, now);
    try {
      await batch.commit();
    } catch (error) {
      if (!isFailedPrecondition(error)) throw error;
      progress.skipped += chunk.length;
      continue;
    }
    progress.batches += 1;
    progress.committed += chunk.length;
    progress.cacheWrites += bumps.length;
  }
  return progress;
}
