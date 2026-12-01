// src/features/settings/components/useMonthlyRateSheet.ts
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { fetchMonthlyRate, saveMonthlyRate, subscribeMonthlyRate } from "@/services/monthly-rate.service";
import { parseRateInput, type RateSheetValues } from "@/domain/payroll/rateSheet";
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
  // 지금 값이 어느 달 스냅샷에서 왔는가. 달을 옮겨도 새 달 첫 스냅샷이 오기 전(구독 오류면 끝내)
  // 이전 달 시급이 그대로 남는다 — 그 값으로 새 달 명세서를 만들면 달 이름과 금액이 어긋난다(A6-002).
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const sheetKey = `${scope}-${year}-${month}`;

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
    // 같은 달로 되돌아와도 그 달 스냅샷을 다시 받기 전에는 믿지 않는다 — 사이에 고친 값이 남아 있을 수 있다.
    setLoadedKey(null);
    const key = `${scope}-${year}-${month}`;
    return subscribeMonthlyRate(scope, year, month, (sheet) => {
      // 저장하지 않은 편집 보존. 이때는 이 달 스냅샷을 반영하지 않았으니 loaded도 올리지 않는다.
      if (dirtyRef.current) return;
      setDefaultRateState(sheet?.defaultRate ? String(sheet.defaultRate) : "");
      const inputs: Record<string, string> = {};
      if (sheet) for (const [id, value] of Object.entries(sheet.rates)) inputs[id] = String(value);
      setRateInputs(inputs);
      setLoadedKey(key);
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

  // 이번 달 시급이 아직 비어 있는지 (전월 불러오기 버튼 노출 조건)
  const isEmpty = !dirty && defaultRate === "" && Object.keys(rateInputs).length === 0;

  const [loadingPrev, setLoadingPrev] = useState(false);

  /** 지난달 저장분을 이번 달 폼에 채운다 — 매달 전면 재입력 부담을 줄이는 경로. 저장은 별도. */
  async function loadPreviousMonth() {
    if (loadingPrev) return;
    setLoadingPrev(true);
    try {
      const prevYear = month === 1 ? year - 1 : year;
      const prevMonth = month === 1 ? 12 : month - 1;
      const sheet = await fetchMonthlyRate(scope, prevYear, prevMonth);
      if (!sheet) {
        toast(`${prevYear}년 ${prevMonth}월에 저장된 시급이 없습니다.`, { icon: "ℹ️" });
        return;
      }
      setDefaultRateState(sheet.defaultRate ? String(sheet.defaultRate) : "");
      const inputs: Record<string, string> = {};
      for (const [id, value] of Object.entries(sheet.rates)) inputs[id] = String(value);
      setRateInputs(inputs);
      markDirty();
      toast.success(`${prevYear}년 ${prevMonth}월 시급을 불러왔습니다. 확인 후 저장해주세요.`);
    } catch {
      toast.error("전월 시급을 불러오지 못했습니다.");
    } finally {
      setLoadingPrev(false);
    }
  }

  return {
    defaultRate, setDefaultRate, rateInputs, setRate, values, dirty, saving, save,
    isEmpty, loadingPrev, loadPreviousMonth,
    /** values가 화면 달 스냅샷의 값이다 — 명세서 CSV·총액은 이때만 만든다. 달을 옮긴 직후 렌더에서도 false. */
    loaded: loadedKey === sheetKey,
  };
}
