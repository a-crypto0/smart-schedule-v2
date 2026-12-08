// src/features/settings/hooks/useScheduleRecalc.ts
// 관리 › 데이터 '근무 다시 계산'의 상태 — 날짜·서비스 고르기 → 미리 보기 → 실행. 고른 값을 바꾸면 미리 보기를 버린다
// (실행은 늘 화면에 보이는 미리 보기와 같은 범위다). 서버가 실행 때 다시 읽고 다시 계획한다.
import { useCallback, useState } from "react";
import { format, lastDayOfMonth, startOfMonth } from "date-fns";
import toast from "react-hot-toast";
import {
  MAX_RECALC_RANGE_DAYS,
  MAX_RECALC_SCHEDULE_READS,
  RECALC_SERVICES,
  recalcRangeDays,
} from "@/domain/schedule/scheduleRecalcPlan";
import type { ScheduleRecalcPreview, ScheduleRecalcResult } from "@/domain/schedule/scheduleRecalcApi";
import { isTypeABonusService } from "@/domain/service/serviceRegistry";
import { applyScheduleRecalc, previewScheduleRecalc } from "@/services/scheduleRecalc.service";

/** 고르는 단위 — 활동지원·자부담은 일 4h 가산 캡을 나눠 가져 한 칸이다(`normalizeRecalcServices`). */
export interface RecalcServiceGroup {
  label: string;
  services: string[];
}

const TYPE_A = RECALC_SERVICES.filter(isTypeABonusService);
export const RECALC_SERVICE_GROUPS: RecalcServiceGroup[] = [
  { label: TYPE_A.join("·"), services: TYPE_A },
  ...RECALC_SERVICES.filter((service) => !isTypeABonusService(service)).map((service) => ({ label: service, services: [service] })),
];

export function recalcErrorMessage(code: string): string {
  if (code === "invalid-recalc-range") return `날짜를 확인하세요 — 시작일이 종료일보다 늦거나 ${MAX_RECALC_RANGE_DAYS}일을 넘습니다.`;
  if (code === "invalid-recalc-services") return "다시 계산할 서비스를 하나 이상 고르세요.";
  if (code === "invalid-recalc-too-many") {
    return `고른 날짜의 근무가 ${MAX_RECALC_SCHEDULE_READS.toLocaleString("ko-KR")}건을 넘습니다. 날짜를 나눠 여러 번 실행하세요.`;
  }
  if (code === "rate-limit-exceeded") return "한 시간에 20번까지 할 수 있습니다. 잠시 뒤 다시 하세요.";
  return code ? `다시 계산하지 못했습니다. (${code})` : "다시 계산하지 못했습니다.";
}

const errorCode = (error: unknown) => (error instanceof Error ? error.message : "");

export function useScheduleRecalc(today: Date = new Date()) {
  const thisMonthStart = format(startOfMonth(today), "yyyy-MM-dd");
  const [from, setFrom] = useState(thisMonthStart);
  const [to, setTo] = useState(() => format(lastDayOfMonth(today), "yyyy-MM-dd"));
  const [pickedLabels, setPickedLabels] = useState<string[]>([]);
  const [preview, setPreview] = useState<ScheduleRecalcPreview | null>(null);
  const [result, setResult] = useState<ScheduleRecalcResult | null>(null);
  const [busy, setBusy] = useState<"preview" | "apply" | null>(null);

  const services = RECALC_SERVICE_GROUPS.filter((group) => pickedLabels.includes(group.label)).flatMap((group) => group.services);
  const rangeValid = Boolean(from && to && from <= to && recalcRangeDays({ from, to }) <= MAX_RECALC_RANGE_DAYS);
  const canPreview = rangeValid && services.length > 0 && busy === null;
  const input = { from, to, services };

  const changed = useCallback(() => {
    setPreview(null);
    setResult(null);
  }, []);
  const updateFrom = (value: string) => { setFrom(value); changed(); };
  const updateTo = (value: string) => { setTo(value); changed(); };
  const toggleGroup = (label: string) => {
    setPickedLabels((current) => (current.includes(label) ? current.filter((item) => item !== label) : [...current, label]));
    changed();
  };

  const runPreview = async () => {
    if (!canPreview) return;
    setBusy("preview");
    setResult(null);
    try {
      setPreview(await previewScheduleRecalc(input));
    } catch (error) {
      setPreview(null);
      toast.error(recalcErrorMessage(errorCode(error)));
    } finally {
      setBusy(null);
    }
  };

  const runApply = async () => {
    if (!preview || preview.changeCount === 0 || busy !== null) return;
    if (!confirm(`근무 ${preview.changeCount}건의 실근무·가산 시간을 지금 규칙으로 고칩니다. 계속할까요?`)) return;
    setBusy("apply");
    try {
      const applied = await applyScheduleRecalc(input);
      setResult(applied);
      setPreview(null);
      toast.success(`근무 ${applied.updatedCount}건을 다시 계산했습니다.`);
    } catch (error) {
      toast.error(`${recalcErrorMessage(errorCode(error))} 일부는 고쳐졌을 수 있습니다 — 미리 보기를 다시 눌러 남은 근무를 확인하세요.`);
      setPreview(null);
    } finally {
      setBusy(null);
    }
  };

  return {
    from, to, pickedLabels, preview, result, busy, rangeValid, canPreview,
    /** 정산이 끝났을 수 있는 지난달 근무까지 고친다 */
    includesPastMonth: from < thisMonthStart,
    updateFrom, updateTo, toggleGroup, runPreview, runApply,
  };
}
