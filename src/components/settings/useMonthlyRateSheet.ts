"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { saveMonthlyRate, subscribeMonthlyRate } from "@/services/monthly-rate.service";
import { parseRateInput, type RateSheetValues } from "@/utils/rateSheet";
import type { MonthlyRateScope } from "@/types";

/**
 * 월별 시급 스냅샷 편집 상태 관리 (급여/자부담 공용).
 * - 서버 문서를 구독해 폼을 채우되, 편집 중(dirty)에는 외부 갱신으로 덮어쓰지 않는다.
 * - 저장 시 해당 월 스냅샷으로 영구 기록 → 이후 시급을 바꿔도 과거 월은 변하지 않는다.
 */
export function useMonthlyRateSheet(scope: MonthlyRateScope, year: number, month: number) {
  const [defaultRate, setDefaultRateState] = useState("");
  const [rateInputs, setRateInputs] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);

  function markDirty() {
    dirtyRef.current = true;
    setDirty(true);
  }
  function clearDirty() {
    dirtyRef.current = false;
    setDirty(false);
  }

  useEffect(() => {
    clearDirty();
    return subscribeMonthlyRate(scope, year, month, (sheet) => {
      if (dirtyRef.current) return; // 저장하지 않은 편집 보존
      setDefaultRateState(sheet?.defaultRate ? String(sheet.defaultRate) : "");
      const inputs: Record<string, string> = {};
      if (sheet) for (const [id, value] of Object.entries(sheet.rates)) inputs[id] = String(value);
      setRateInputs(inputs);
    });
  }, [scope, year, month]);

  const values: RateSheetValues = useMemo(() => {
    const rates: Record<string, number> = {};
    for (const [id, raw] of Object.entries(rateInputs)) {
      const parsed = parseRateInput(raw);
      if (parsed !== null) rates[id] = parsed;
    }
    return { defaultRate: parseRateInput(defaultRate) ?? 0, rates };
  }, [defaultRate, rateInputs]);

  function setDefaultRate(value: string) {
    setDefaultRateState(value);
    markDirty();
  }

  function setRate(id: string, value: string) {
    setRateInputs((prev) => ({ ...prev, [id]: value }));
    markDirty();
  }

  async function save() {
    setSaving(true);
    try {
      await saveMonthlyRate({ scope, year, month, defaultRate: values.defaultRate, rates: values.rates });
      clearDirty();
      toast.success("시급을 저장했습니다.");
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return { defaultRate, setDefaultRate, rateInputs, setRate, values, dirty, saving, save };
}
