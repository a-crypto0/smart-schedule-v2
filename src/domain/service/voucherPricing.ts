// src/domain/service/voucherPricing.ts
// 장기요양 금액 규칙의 정본 — 단가 조회·금액 가산 배수·근무 한 건의 금액(`ltcAmountOf`).
// 현황 표(clientMonthSummary)·바우처 상태(voucherUsage)·바우처 조정(voucherAutoFill)·패턴 예산(costInVoucher)·
// 지원인력 월 요약(workerMonthClientSummary)이 함께 쓴다.
//
// 예전에는 단가 조회가 두 벌이었고(voucherAutoFill의 주석이 "SummaryPanel.lookupUnitPrice와 동일 규칙"이라고
// 스스로 밝혔다) 금액식 `Math.round(단가 × 가산 배수)`는 네 곳에 인라인이었다(A2-010). 금액 규칙이 여러 곳에
// 있으면 한쪽만 고쳐져 갈라진다.
import { hasLtcAmountSurcharge, isLtcVisitService } from "@/domain/service/serviceRegistry";
import { isSundayDate } from "@/domain/shared/dateHelpers";
import type { UnitPrice } from "@/types";

/**
 * 대상자 장기요양 등급(코드표 — 설계 D5-01·D5-03, 한글 그대로 저장). ⚠️ 단가 행의 등급과 글자가 정확히 같아야
 * 금액이 나온다 — 목록 밖 등급은 단가가 0원이 된다(쓸 때 검사 설계 D5-04).
 */
export const LTC_CLIENT_GRADES = ["1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;

/** 모든 등급에 쓰는 단가 행의 등급 값. */
export const LTC_COMMON_GRADE = "공통";

/** 단가표의 등급 — '공통' + 대상자 등급(단가 저장·가져오기가 검사한다). */
export const LTC_RATE_GRADES = [LTC_COMMON_GRADE, ...LTC_CLIENT_GRADES] as const;

/** 요양급여 단가가 적용되는 서비스(방문요양·데이케어·방문목욕)인지 */
export function isLtcRateService(service: string): boolean {
  return isLtcVisitService(service);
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
      (price.grade === grade || price.grade === LTC_COMMON_GRADE) &&
      price.minMinutes <= durationMin &&
      durationMin < price.maxMinutes,
  );
  return match?.basePrice ?? 0;
}

/**
 * 방문요양 요양급여 금액 가산 배수 (일요일 1.3, 공휴일 1.5, 그 외 1).
 * 데이케어·방문목욕·야간은 금액 가산 대상이 아니다. 공휴일이 우선한다.
 * 시작일(date) 기준으로 판정한다(금액·건수의 시작일 귀속 관행과 동일).
 */
export function ltcVisitSurchargeFactor(
  service: string,
  date: string,
  holidaySet: Set<string>,
): number {
  if (!hasLtcAmountSurcharge(service)) return 1;
  if (holidaySet.has(date)) return 1.5; // 공휴일 우선
  if (isSundayDate(date)) return 1.3;
  return 1;
}

/**
 * 근무 한 건의 장기요양 금액(원) = round(단가 × 금액 가산 배수). 요양급여 단가 서비스가 아니면 0.
 * 단가 구간은 실근무를 분으로 반올림해 찾는다. 저장된 근무는 `hours`, 저장 전 미리보기는 계산한 실근무를 넘긴다.
 */
export function ltcAmountOf(
  service: string,
  grade: string | undefined,
  hours: number,
  date: string,
  unitPrices: UnitPrice[],
  holidaySet: Set<string>,
): number {
  return Math.round(
    lookupUnitPrice(service, grade, Math.round(hours * 60), unitPrices) *
      ltcVisitSurchargeFactor(service, date, holidaySet),
  );
}
