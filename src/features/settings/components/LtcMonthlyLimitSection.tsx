// src/features/settings/components/LtcMonthlyLimitSection.tsx
// 단가표의 '등급별 재가급여 월 한도액' — 그 해 등급마다 한 칸. 대상자는 등급과 데이케어 가산 체크만 갖고 한도는 여기서 계산한다
// (정본 `domain/service/ltcMonthlyLimit.ts`, 사용자 결정 2026-12-16). 빈 칸으로 저장하면 그 등급의 한도액을 지운다.
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  LTC_DAYCARE_BONUS_RATE_BY_GRADE,
  LTC_MONTHLY_LIMIT_GRADES,
  isLtcMonthlyLimitRow,
  ltcMonthlyLimitInputs,
  planLtcMonthlyLimitSave,
} from "@/domain/service/ltcMonthlyLimit";
import { deleteUnitPricesBatch, saveUnitPricesBatch } from "@/services/unit-price.service";
import type { UnitPrice } from "@/types";
import { pastMonthsOf } from "@/features/settings/components/pastMonthsNotice";

/** 가산을 더한 한도액 글자 — 칸이 비었거나 숫자가 아니면 빈 글자. */
function bonusPreview(text: string, rate: number): string {
  const amount = Number(text.trim().replace(/,/g, ""));
  if (text.trim() === "" || !Number.isFinite(amount) || amount <= 0) return "";
  return `${(amount + Math.round(amount * rate)).toLocaleString("ko-KR")}원`;
}

export function LtcMonthlyLimitSection({ year, prices }: { year: number; prices: UnitPrice[] }) {
  const saved = ltcMonthlyLimitInputs(prices);
  // 고친 칸만 들고 있는다. 해를 넘기면 버린다. 저장한 뒤에는 구독이 새 단가표를 줄 때까지만 들고 있는다(`until`) —
  // 바로 비우면 새 값이 오기 전 잠깐 옛 값이 보인다.
  const [edits, setEdits] = useState<{ year: number; values: Record<string, string>; until?: UnitPrice[] }>({ year, values: {} });
  const values = edits.year === year && (edits.until === undefined || edits.until === prices) ? edits.values : {};
  const inputOf = (grade: string) => values[grade] ?? saved[grade];
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const duplicateGrades = LTC_MONTHLY_LIMIT_GRADES.filter(
    (grade) => prices.filter((price) => isLtcMonthlyLimitRow(price) && price.grade === grade).length > 1,
  );
  const dirty = Object.entries(values).some(([grade, text]) => text.trim() !== saved[grade]);

  async function handleSave() {
    const inputs = Object.fromEntries(LTC_MONTHLY_LIMIT_GRADES.map((grade) => [grade, inputOf(grade)]));
    const plan = planLtcMonthlyLimitSave(year, prices, inputs);
    if ("error" in plan) {
      setError(plan.error);
      return;
    }
    setError("");
    if (plan.saves.length === 0 && plan.deletes.length === 0) {
      setEdits({ year, values: {} });
      return;
    }
    const past = pastMonthsOf(year);
    const question = `${year}년 등급별 월 한도액을 저장할까요?`
      + (past ? `\n\n${past}의 요양급여 잔여도 바뀐 한도액으로 다시 보입니다.` : "");
    if (!window.confirm(question)) return;
    setSaving(true);
    try {
      await saveUnitPricesBatch(plan.saves);
      await deleteUnitPricesBatch(plan.deletes);
      setEdits({ year, values, until: prices });
    } catch {
      setError("저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="ltc-monthly-limit-title" className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-2 bg-muted/50 border-b border-border">
        <h3 id="ltc-monthly-limit-title" className="text-sm font-semibold text-foreground">등급별 재가급여 월 한도액</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          대상자 등급의 한 달 요양급여 한도입니다. 대상자 설정에서 데이케어 가산(월 15회 이상 · 하루 8시간 이상)을 체크한
          대상자는 1~2등급 10%, 3~5등급 20%를 더합니다.
        </p>
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-border bg-muted/50">
            <th scope="col" className="px-4 py-2 text-left font-medium text-muted-foreground">등급</th>
            <th scope="col" className="px-4 py-2 text-right font-medium text-foreground">월 한도액 (원)</th>
            <th scope="col" className="px-4 py-2 text-right font-medium text-muted-foreground">데이케어 가산 때</th>
          </tr>
        </thead>
        <tbody>
          {LTC_MONTHLY_LIMIT_GRADES.map((grade) => {
            const rate = LTC_DAYCARE_BONUS_RATE_BY_GRADE[grade];
            return (
              <tr key={grade} className="border-b border-border last:border-0">
                <th scope="row" className="px-4 py-1.5 text-left font-normal text-foreground">{grade}</th>
                <td className="px-4 py-1.5 text-right">
                  <input
                    type="text"
                    inputMode="numeric"
                    aria-label={`${grade} 월 한도액`}
                    value={inputOf(grade)}
                    onChange={(event) => setEdits({ year, values: { ...values, [grade]: event.target.value } })}
                    className="settings-input w-32 text-right"
                    placeholder="예: 1520700"
                  />
                </td>
                <td className="px-4 py-1.5 text-right text-muted-foreground">
                  {rate === undefined ? "가산 없음" : `+${Math.round(rate * 100)}% ${bonusPreview(inputOf(grade), rate)}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2">
        {duplicateGrades.length > 0 && (
          <p className="mr-auto text-xs text-warning">
            {duplicateGrades.join("·")} 한도액이 두 번 들어 있습니다 — 저장하면 하나로 정리합니다.
          </p>
        )}
        {error && <p role="alert" className="mr-auto text-xs text-destructive">{error}</p>}
        <Button size="sm" onClick={handleSave} disabled={saving || (!dirty && duplicateGrades.length === 0)}>
          {saving ? "저장 중…" : "한도액 저장"}
        </Button>
      </div>
    </section>
  );
}
