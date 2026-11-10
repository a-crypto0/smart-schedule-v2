// src/domain/client/assignedClientSummary.ts
// 지원인력이 받는 **담당 대상자 요약**(`/api/clients/mine`) — 서버(만들기)와 브라우저(달력·홈 모양으로 바꾸기)가 공유한다.
//
// 왜 따로 두나(B5-011): rules는 필드를 거르지 못해, 지원인력이 대상자 문서를 읽으면 장기요양 등급·월 금액·
// 바우처·한도가 통째로 왔다. 지원인력 화면이 대상자에게서 쓰는 것은 이것뿐이다 —
//   - 이름: 홈 '담당 대상자' 카드·검색, 달력 카드·할 일 색·인쇄 제목(근무 문서의 복사본보다 현재 이름이 정본).
//   - id·담당 여부: 홈·달력의 조회 범위(`getDefaultClientScope`·`getCalendarClientScope`)와 할 일 거르기.
//     요약은 본인 담당 대상자만 담으므로 담당 목록은 본인 uid 하나로 채운다(다른 담당자 uid는 쓰지 않는다).
//   - 서비스 이름: 홈 카드의 서비스 배지(예전에는 `serviceLimits`의 키). 시간·금액 값은 싣지 않는다.
// 근무 창(ScheduleModal) 가산 미리보기의 자정 분할(`splitBonusAtMidnight`)은 싣지 않는다 — 편집 권한이 없는
// 사람은 근무 문서에 저장된 값으로 계산한다(서버가 저장 때 복사한 값이라 카드·저장된 가산과 같다).
// 지원인력 '현황'(WorkerSummaryPanel)은 본인 근무만 집계해 대상자 숫자를 쓰지 않는다. 그래서 등급·금액·
// 한도·바우처·팀은 응답에 없다 — 화면이 새로 필요로 하면 이유와 함께 필드를 하나씩 더한다.
import type { Client } from "@/types";

export interface AssignedClientSummary {
  id: string;
  name: string;
  /** 대상자에게 등록된 서비스 이름(`serviceLimits`의 키) — 값(시간·금액)은 담지 않는다. */
  services: string[];
}

/** 요약에서 만든 달력·홈용 대상자. 문서 필드 대신 서비스 이름 목록만 있다. */
export type ClientWithServiceNames = Client & { serviceNames: string[] };

type ClientSource = { name?: unknown; serviceLimits?: unknown };

/** 대상자 문서 → 응답 항목. 문서의 다른 필드는 여기서 버려진다(응답에 섞이지 않는다). */
export function toAssignedClientSummary(id: string, data: ClientSource | undefined): AssignedClientSummary {
  const limits = data?.serviceLimits;
  const services = limits && typeof limits === "object" && !Array.isArray(limits) ? Object.keys(limits) : [];
  return { id, name: typeof data?.name === "string" ? data.name : "", services };
}

/**
 * 응답 항목 → 달력·홈이 쓰는 `Client` 모양. 한도·바우처·장기요양 필드는 **없다** — 그것을 쓰는 계산
 * (관리 현황의 배정)은 배정을 모르는 대상자로 보고 비워 둔다(주거코치가 검색으로 연 대상자와 같다).
 */
export function assignedClientSummaryToClient(summary: AssignedClientSummary, uid: string): ClientWithServiceNames {
  return {
    id: summary.id,
    name: summary.name,
    isActive: true,
    assignedStaffIds: [uid],
    createdAt: "",
    serviceNames: summary.services,
  };
}

/** 대상자의 서비스 이름 — 문서면 `serviceLimits`의 키, 요약에서 만든 대상자면 받은 목록. */
export function clientServiceNames(client: Pick<Client, "serviceLimits"> & { serviceNames?: readonly string[] }): string[] {
  return client.serviceNames ? [...client.serviceNames] : Object.keys(client.serviceLimits ?? {});
}
