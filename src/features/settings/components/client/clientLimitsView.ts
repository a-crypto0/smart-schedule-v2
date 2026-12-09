// src/features/settings/components/client/clientLimitsView.ts
// 대상자 한도를 설정 화면에서 "한눈에" 보여주기 위한 읽기 전용 표시 헬퍼.

import type { Client } from "@/types";
import { SERVICE_NAMES, serviceUnitLabel } from "@/domain/service/serviceRegistry";

interface ClientLimitChip {
  service: string;
  value: number;
  unit: "h" | "회";
}

const SERVICE_ORDER = new Map<string, number>(SERVICE_NAMES.map((s, i) => [s, i]));

/**
 * 대상자의 서비스별 월 한도를 칩 목록으로 변환한다.
 * - `serviceLimits`에 설정된 값(>0)만, `SERVICE_NAMES` 정의 순서로 정렬.
 * - 시니어는 회차(회), 그 외는 시간(h).
 * 행에 항상 표시하는 "핵심 요약" 줄에서 사용한다.
 */
export function getClientLimitChips(client: Client): ClientLimitChip[] {
  const limits = client.serviceLimits;
  if (!limits) return [];
  return Object.entries(limits)
    .filter(([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0)
    .map(([service, value]) => ({
      service,
      value: value as number,
      unit: serviceUnitLabel(service),
    }))
    .sort((a, b) => (SERVICE_ORDER.get(a.service) ?? 999) - (SERVICE_ORDER.get(b.service) ?? 999));
}
