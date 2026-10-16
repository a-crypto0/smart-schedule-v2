// src/types/scenario.ts
// 근무표 시나리오(복사본) — 실제 schedules를 건드리지 않고 그 달 근무를 복제해
// 편집·비교하는 "무엇이든 해보기(what-if)" 샌드박스. 시나리오 문서 하나가 그 달
// 근무의 편집 가능한 스냅샷 배열 전체를 임베드한다(별도 컬렉션 scheduleScenarios).

import type { ISOTimestamp } from "./common";
import type { Schedule } from "./schedule";

/**
 * 시나리오 안에 담기는 근무 한 건. Schedule과 동일 필드지만 id는 문서가 아니라
 * 시나리오 스냅샷 배열 내부의 로컬 식별자다(uuid). 필드 모양이 Schedule과 같아
 * 기존 카드/뷰/현황 계산을 그대로 재사용할 수 있다.
 */
export type ScenarioSchedule = Omit<Schedule, "id"> & { id: string };

/**
 * 복제 당시 실제 근무 한 건의 증명. 반영 때 "지워도 되는 근무인가"를 판정하는 데 쓴다.
 * fingerprint는 사람이 바꾸는 내용(대상자·인력·날짜·시간·서비스·메모)만의 해시다 —
 * 가산 재배분처럼 서버가 고친 bonusHours·updatedAt은 "수정"으로 보지 않기 위해서다.
 * fingerprint가 없는 예전 시나리오는 updatedAt으로 판정한다.
 */
export interface ScenarioBaselineItem {
  id: string;
  clientId: string;
  updatedAt: string;
  fingerprint?: string;
}

export interface ScheduleScenario {
  id: string;
  name: string;
  year: number;
  month: number; // 1-based
  snapshot: ScenarioSchedule[];
  /** 복제 당시 선택한 대상자. 근무가 0건인 대상자도 새 창에서 편집 가능해야 한다. */
  scopeClientIds?: string[];
  /** 복제 당시 실제 근무 문서와 내용 지문. 이 목록 밖·이후 수정된 근무는 확인 없이 삭제하지 않는다. */
  baseline?: ScenarioBaselineItem[];
  ownerId: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

/**
 * /api/schedule-scenarios 쓰기 계약. id가 있으면 update, 없으면 create.
 * hours·bonusHours·이름 등은 클라이언트(useScenarioEditor)가 순수 로직으로 산출해
 * 스냅샷에 담아 보낸다(서버는 스냅샷을 재계산하지 않는 blob 저장).
 */
export interface ScenarioWriteInput {
  id?: string;
  name: string;
  year: number;
  month: number;
  snapshot: ScenarioSchedule[];
  scopeClientIds?: string[];
  baseline?: ScenarioBaselineItem[];
}
