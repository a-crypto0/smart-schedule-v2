// src/utils/clientForm.ts
// ClientInlineEditor(ClientList)의 한도 저장 폼 파싱·검증·updates/deleteFields 조립을
// 뷰에서 분리한 순수 로직. 7개 필드그룹(활동지원 바우처·복지부 이월·서울시 명절·자정분할·
// 주간활동+확장형·장기요양·그 외 서비스 한도·돌봄코치 연간·담당 배정)을 한 번에 처리한다.
// handleSave의 검증 순서·오류 키·serviceLimits 조립·삭제 필드 규칙을 그대로 옮긴 것으로,
// 저장 호출(saveClient)·토스트 같은 부수효과는 컴포넌트에 남긴다(P0.4는 추가만, 배선은 P3.3).
import { SERVICES } from "@/constants";
import type { Client } from "@/types";

const LTC_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;
// 활동지원·주간활동·장기요양 3종을 제외한 나머지(시니어·돌봄코치·일용근로·자부담)
const OTHER_SERVICES = SERVICES.filter(
  (s) => s !== "활동지원" && s !== "주간활동" && !LTC_SERVICES.includes(s as typeof LTC_SERVICES[number]),
);

/** 편집기 로컬 상태를 그대로 반영한 폼 입력값(문자열 필드는 사용자 입력 원본). */
export interface ClientFormState {
  voucher: { 복지부: string; 서울시: string; 지역구: string };
  carryoverStartMonth: string;
  initialCarryover: string;
  holidayExtraHours: string;
  splitBonusAtMidnight: boolean;
  dayActivityLimit: string;
  dayActivityExtended: boolean;
  dayActivityExtendedHours: string;
  ltcGrade: string;
  ltcAmount: string;
  ltcLimits: Record<string, string>;
  limits: Record<string, string>;   // OTHER_SERVICES 한도 입력
  careCoachAnnual: string;
  assignedIds: string[];
  /** admin만 담당 배정(assignedStaffIds)을 updates에 포함한다. */
  isAdminUser: boolean;
}

export interface ParsedClientForm {
  updates: Partial<Client>;
  deleteFields: string[];
  /** 필드 단위 검증 오류(키: voucher-복지부, dayActivity, limit-시니어 등). 비어있으면 저장 가능. */
  errors: Record<string, string>;
}

const parseH = (v: string): number | undefined => (v.trim() === "" ? undefined : Number(v.trim()));
const parseAmt = (v: string): number | undefined =>
  v.trim() === "" ? undefined : Number(v.trim().replace(/,/g, ""));

/**
 * 대상자 한도 폼을 파싱·검증하고 saveClient에 넘길 updates/deleteFields를 만든다.
 * errors가 비어있지 않으면 호출부는 저장하지 않는다(updates/deleteFields는 그대로 무시).
 */
export function parseClientForm(state: ClientFormState): ParsedClientForm {
  const errs: Record<string, string> = {};

  // 활동지원 바우처 파싱
  const voucherParsed: { 복지부?: number; 서울시?: number; 지역구?: number } = {};
  for (const k of ["복지부", "서울시", "지역구"] as const) {
    const n = parseH(state.voucher[k]);
    if (n !== undefined) {
      if (isNaN(n) || n < 0) { errs[`voucher-${k}`] = "올바른 시간을 입력해주세요."; continue; }
      voucherParsed[k] = n;
    }
  }
  const activityTotal = Object.values(voucherParsed).reduce((s, v) => s + (v ?? 0), 0);

  // 주간활동 한도 파싱
  const dayN = parseH(state.dayActivityLimit);
  if (dayN !== undefined && (isNaN(dayN) || dayN < 0)) {
    errs["dayActivity"] = "올바른 시간을 입력해주세요.";
  }

  // 주간활동 확장형 파싱 (체크 시 시간 필수)
  const dayExtN = state.dayActivityExtended ? parseH(state.dayActivityExtendedHours) : undefined;
  if (state.dayActivityExtended && (dayExtN === undefined || isNaN(dayExtN) || dayExtN < 0)) {
    errs["dayActivityExtended"] = "확장형 시간을 입력해주세요.";
  }

  // 장기요양 금액 파싱
  const ltcAmountN = parseAmt(state.ltcAmount);
  if (ltcAmountN !== undefined && (isNaN(ltcAmountN) || ltcAmountN < 0)) {
    errs["ltcAmount"] = "올바른 금액을 입력해주세요.";
  }

  // 서비스 한도 통합
  const serviceLimits: Record<string, number> = {};
  if (activityTotal > 0) serviceLimits["활동지원"] = activityTotal;
  if (dayN !== undefined && !errs["dayActivity"]) serviceLimits["주간활동"] = dayN;
  for (const s of LTC_SERVICES) {
    const n = parseH(state.ltcLimits[s]);
    if (n !== undefined) {
      if (isNaN(n) || n < 0) { errs[`limit-${s}`] = "올바른 시간을 입력해주세요."; continue; }
      serviceLimits[s] = n;
    }
  }
  for (const s of OTHER_SERVICES) {
    const n = parseH(state.limits[s]);
    if (n !== undefined) {
      if (isNaN(n) || n < 0) {
        errs[`limit-${s}`] = s === "시니어" ? "올바른 회차를 입력해주세요." : "올바른 시간을 입력해주세요.";
        continue;
      }
      if (s === "시니어" && !Number.isInteger(n)) {
        errs[`limit-${s}`] = "정수만 입력 가능합니다.";
        continue;
      }
      serviceLimits[s] = n;
    }
  }

  // 돌봄코치 연간 한도
  const annualN = parseH(state.careCoachAnnual);
  if (annualN !== undefined && (isNaN(annualN) || annualN < 0)) {
    errs["careCoachAnnual"] = "올바른 시간을 입력해주세요.";
  }

  // 복지부 이월 설정 파싱
  const carryoverStartMonthN = parseInt(state.carryoverStartMonth, 10);
  const initialCarryoverN = parseH(state.initialCarryover);
  if (initialCarryoverN !== undefined && (isNaN(initialCarryoverN) || initialCarryoverN < 0)) {
    errs["initialCarryover"] = "올바른 시간을 입력해주세요.";
  }

  // 서울시 명절 추가 시간 파싱
  const holidayExtraN = parseH(state.holidayExtraHours);
  if (holidayExtraN !== undefined && (isNaN(holidayExtraN) || holidayExtraN < 0)) {
    errs["holidayExtra"] = "올바른 시간을 입력해주세요.";
  }

  // updates/deleteFields 조립 — 호출부는 errors가 비었을 때만 사용한다.
  const updates: Partial<Client> = { serviceLimits };
  // 담당자 배정은 admin만 수정 가능 (서버가 staff의 배정 변경을 거부)
  if (state.isAdminUser) updates.assignedStaffIds = [...state.assignedIds];
  const deleteFields: string[] = [];
  if (Object.keys(voucherParsed).length > 0) {
    updates["활동지원Voucher"] = voucherParsed;
  } else {
    deleteFields.push("활동지원Voucher");
  }
  updates["활동지원CarryoverStartMonth"] = carryoverStartMonthN;
  if (initialCarryoverN !== undefined) {
    updates["활동지원InitialCarryover"] = initialCarryoverN;
  } else {
    deleteFields.push("활동지원InitialCarryover");
  }
  if (holidayExtraN !== undefined && holidayExtraN > 0) {
    updates["활동지원명절추가시간"] = holidayExtraN;
  } else {
    deleteFields.push("활동지원명절추가시간");
  }
  if (state.splitBonusAtMidnight) {
    updates["splitBonusAtMidnight"] = true;
  } else {
    deleteFields.push("splitBonusAtMidnight");
  }
  if (state.dayActivityExtended && dayExtN !== undefined) {
    updates["주간활동ExtendedHours"] = dayExtN;
  } else {
    deleteFields.push("주간활동ExtendedHours");
  }
  if (state.ltcGrade) {
    updates["장기요양Grade"] = state.ltcGrade;
  } else {
    deleteFields.push("장기요양Grade");
  }
  if (ltcAmountN !== undefined) {
    updates["장기요양MonthlyAmount"] = ltcAmountN;
  } else {
    deleteFields.push("장기요양MonthlyAmount");
  }
  if (annualN !== undefined) {
    updates["돌봄코치AnnualLimit"] = annualN;
  } else {
    deleteFields.push("돌봄코치AnnualLimit");
  }

  return { updates, deleteFields, errors: errs };
}
