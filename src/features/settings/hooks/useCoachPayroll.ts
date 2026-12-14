// src/features/settings/hooks/useCoachPayroll.ts
"use client";
import { useEffect, useMemo, useState } from "react";
import { subscribeHouseCoachPayroll } from "@/services/house-coach.service";
import { resolveCoachPayroll, type CoachPayrollView } from "@/domain/payroll/coachPayroll";
import type { HouseCoachConfig, HouseCoachPayroll } from "@/types";

/**
 * 관리자 화면의 코치별 급여 파라미터 — `settings/houseCoachPayroll`을 듣고, 아직 없으면 프리셋 문서(`config`)의 옛 사본을 쓴다(설계 D3-06).
 * 받기 전·`enabled`가 아니면 null이다(rules가 관리자만 연다 — 다른 역할은 듣지 않는다).
 */
export function useCoachPayroll(config: HouseCoachConfig | null, enabled = true): CoachPayrollView | null {
  const [payroll, setPayroll] = useState<HouseCoachPayroll | null | undefined>(undefined);
  useEffect(() => (enabled ? subscribeHouseCoachPayroll(setPayroll) : undefined), [enabled]);
  return useMemo(
    () => (enabled && payroll !== undefined ? resolveCoachPayroll(payroll, config) : null),
    [config, enabled, payroll],
  );
}
