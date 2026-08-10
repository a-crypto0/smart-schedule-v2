// src/domain/voucher/voucherPricing.ts
// 장기요양 단가 조회 — 바우처 계산(voucherAutoFill)과 현황 패널이 공유한다.
//
// 예전에는 같은 규칙이 두 벌이었다(voucherAutoFill의 주석이 "SummaryPanel.lookupUnitPrice와
// 동일 규칙"이라고 스스로 밝히고 있었다). 금액 규칙이 두 곳에 있으면 한쪽만 고쳐져 갈라진다.
import { LTC_RATE_SERVICES } from "@/constants";
import type { UnitPrice } from "@/types";

const LTC_RATE_SERVICE_SET = new Set<string>(LTC_RATE_SERVICES);

/** 요양급여 단가가 적용되는 서비스(방문요양·데이케어·방문목욕)인지 */
export function isLtcRateService(service: string): boolean {
  return LTC_RATE_SERVICE_SET.has(service);
}

/**
 * 서비스·등급·소요시간에 해당하는 단가(원). 매칭되는 구간이 없으면 0.
 * 등급은 정확히 일치하거나 "공통"이면 되고, 시간 구간은 [minMinutes, maxMinutes)다.
 */
export function lookupUnitPrice(
  service: string,
  grade: string | undefined,
  durationMin: number,
  unitPrices: UnitPrice[],
): number {
  if (!isLtcRateService(service)) return 0;
  const match = unitPrices.find(
    (price) =>
      price.service === service &&
      (price.grade === grade || price.grade === "공통") &&
      price.minMinutes <= durationMin &&
      durationMin < price.maxMinutes,
  );
  return match?.basePrice ?? 0;
}
