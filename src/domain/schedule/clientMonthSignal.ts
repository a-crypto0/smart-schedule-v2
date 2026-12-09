// src/domain/schedule/clientMonthSignal.ts
// 달력의 "대상자-월" 결과가 낡았는지 판정하는 규칙 — 브라우저 캐시와 신호 문서를 잇는다.
//
// 신호 문서(`scheduleVersions/{clientId}`)는 대상자당 1건이고 그 안에 월별 카운터(`months`)가 있다
// (`server/schedules/scheduleVersions.ts`). 화면이 M월을 보고 있을 때 결과가 바뀔 수 있는 달은
// **서버 캐시 게이트와 똑같이** 전월·당월·익월이다(월 경계 ±1일 근무가 결과에 들어온다).
// 그래서 이 세 값과 "월을 모르는 변경" 수를 묶은 도장(stamp)이 같으면 다시 받을 필요가 없다.

import { BY_CLIENTS_MAX_PER_REQUEST } from "@/domain/shared/batchLimits";
import type { ISOTimestamp } from "@/types";

/** 신호 문서에서 판정에 쓰는 필드. 없는 문서(한 번도 저장되지 않은 대상자)는 전부 0으로 본다. */
export interface ScheduleSignal {
  version?: number;
  trackedVersion?: number;
  months?: Record<string, number>;
}

/**
 * `scheduleVersions/{clientId}` 문서 — 쓰는 쪽은 `src/server/schedules/scheduleVersions.ts`(늘 증가만).
 * `clientId`는 문서 id 사본이다 — rules가 id를 파싱하지 않고 담당·팀을 판정한다.
 */
export interface ScheduleVersionDoc extends ScheduleSignal {
  clientId: string;
  version: number;
  updatedAt: ISOTimestamp;
}

function monthKeyOf(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** M월 결과에 영향을 주는 달 — 서버 `getOrComputeClientMonthSchedules`의 게이트와 같은 세 달. */
export function signalMonthKeys(year: number, month: number): string[] {
  const previous = month === 1 ? monthKeyOf(year - 1, 12) : monthKeyOf(year, month - 1);
  const next = month === 12 ? monthKeyOf(year + 1, 1) : monthKeyOf(year, month + 1);
  return [previous, monthKeyOf(year, month), next];
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * 대상자-월 결과의 도장. 같으면 그 사이 이 달 화면에 영향을 주는 변경이 없었다는 뜻이다.
 *
 * `version − trackedVersion`(월을 모르는 변경 수)을 함께 넣는다. 배포 전환 중 옛 서버가 월 없이
 * 신호만 올리면 이 값이 늘어 무조건 다시 받는다 — 월 정보 누락이 낡은 화면이 되지 않게 한다.
 */
export function signalStamp(signal: ScheduleSignal | null | undefined, year: number, month: number): string {
  const untracked = count(signal?.version) - count(signal?.trackedVersion);
  const months = signal?.months ?? {};
  return [`u${untracked}`, ...signalMonthKeys(year, month).map((key) => `${key}:${count(months[key])}`)].join("|");
}

/** 들고 있는 도장과 지금 신호의 도장이 다른 대상자 — 이들만 다시 받는다(아직 없는 대상자 포함). */
export function staleClientIds(
  clientIds: string[],
  currentStamp: (clientId: string) => string,
  heldStamp: (clientId: string) => string | undefined,
): string[] {
  return clientIds.filter((clientId) => heldStamp(clientId) !== currentStamp(clientId));
}

/** 요청을 서버 상한 단위로 나눈다. */
export function chunkClientRequest(clientIds: string[], size = BY_CLIENTS_MAX_PER_REQUEST): string[][] {
  const chunks: string[][] = [];
  for (let offset = 0; offset < clientIds.length; offset += size) chunks.push(clientIds.slice(offset, offset + size));
  return chunks;
}
