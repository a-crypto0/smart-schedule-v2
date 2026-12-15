// src/features/settings/components/client/ActivityVoucherSection.tsx
// 대상자 편집기의 활동지원 칸 — 재원별 바우처·복지부 이월·서울시 명절 추가·자정 분할.
// 과거 달은 지금 설정으로 다시 계산한다(설계 D6-02) — 복지부 배정을 바꾸면 그 해 쌓인 이월이 새 배정으로 바뀌므로 그 자리에서 알린다.
import { InfoTip } from "@/components/ui/InfoTip";
import { activityTotalDisplay } from "@/features/settings/components/client/clientParts";
import { NumberField } from "@/features/settings/components/client/limitInputs";
import type { SetClientEditorField } from "@/features/settings/components/client/useClientEditorForm";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { reseedsCarryoverEveryYear } from "@/domain/client/carryover";
import { PERIOD_YEAR_MAX, PERIOD_YEAR_MIN } from "@/domain/shared/inputLimits";
import { serviceDisplay } from "@/domain/service/serviceRegistry";
import { ACTIVITY_SUPPORT_FUND_TABLE, ACTIVITY_SUPPORT_FUNDS, activitySupportFundLabel } from "@/domain/client/activitySupportFunds";

export const WELFARE_CHANGE_NOTICE =
  "복지부 배정을 바꾸면 올해 지난달까지의 이월도 새 배정으로 다시 계산됩니다. 지금까지 쌓인 이월을 지키려면 이월 시작 연·월을 이번 달로, 시작값을 지금 남은 이월 시간으로 넣으세요.";

/** 입력 중인 값으로 본 '해마다 다시 시드' — 목록의 경고와 같은 판정(`reseedsCarryoverEveryYear`)을 쓴다. */
function formReseedsEveryYear(form: ClientEditorFields): boolean {
  const year = form.carryoverStartYear.trim();
  return reseedsCarryoverEveryYear({
    activitySupportCarryoverStartYear: year === "" ? undefined : Number(year),
    activitySupportCarryoverStartMonth: Number(form.carryoverStartMonth) || undefined,
    activitySupportInitialCarryover: Number(form.initialCarryover) || 0,
  });
}

function WelfareChangeNotice({ setField }: { setField: SetClientEditorField }) {
  const now = new Date();
  return (
    <div role="note" className="ml-4 mt-1.5 space-y-1 rounded border border-warning/30 bg-warning/10 px-2 py-1.5 text-xs text-foreground">
      <p>⚠️ {WELFARE_CHANGE_NOTICE}</p>
      <button
        type="button"
        className="font-medium text-primary underline underline-offset-2"
        onClick={() => {
          setField("carryoverStartYear", String(now.getFullYear()));
          setField("carryoverStartMonth", String(now.getMonth() + 1));
        }}
      >
        이월 시작 연·월을 이번 달로
      </button>
    </div>
  );
}

export function ActivityVoucherSection({ form, setField, errors, welfareChanged }: {
  form: ClientEditorFields;
  setField: SetClientEditorField;
  errors: Record<string, string>;
  welfareChanged: boolean;
}) {
  const { voucher, carryoverStartMonth, carryoverStartYear, initialCarryover, holidayExtraHours, splitBonusAtMidnight } = form;
  return (
    <section aria-label="활동지원 바우처">
      <div className="mb-1.5 flex items-center gap-2">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: serviceDisplay("활동지원").color }} />
        <span className="text-sm text-gray-700">활동지원</span>
        <InfoTip termKey="바우처" />
        {activityTotalDisplay(voucher) > 0 && <span className="ml-auto text-xs text-gray-400">총 {activityTotalDisplay(voucher)}h</span>}
      </div>
      <div className="ml-4 space-y-1">
        {ACTIVITY_SUPPORT_FUNDS.map((type) => (
          <div key={type}>
            <div className="flex items-center gap-2">
              <span className="inline-flex w-14 items-center gap-1 text-xs text-gray-500">
                {activitySupportFundLabel(type)}
                {ACTIVITY_SUPPORT_FUND_TABLE[type].carriesOver && (
                  <InfoTip label="복지부 바우처 도움말" text="복지부 바우처만 남은 시간이 다음 달로 이월됩니다. 서울시·지역구 바우처는 이월되지 않습니다." />
                )}
              </span>
              <input
                type="number"
                min="0"
                value={voucher[type]}
                onChange={(event) => setField("voucher", (current) => ({ ...current, [type]: event.target.value }))}
                placeholder="—"
                aria-label={`${activitySupportFundLabel(type)} 바우처`}
                aria-invalid={errors[`voucher-${type}`] ? "true" : undefined}
                className={`w-20 rounded border px-2 py-1 text-right text-xs ${errors[`voucher-${type}`] ? "border-destructive" : ""}`}
              />
              <span className="text-xs text-gray-400">h</span>
            </div>
            {errors[`voucher-${type}`] && <p className="form-error ml-16">{errors[`voucher-${type}`]}</p>}
          </div>
        ))}
      </div>
      {welfareChanged && <WelfareChangeNotice setField={setField} />}

      <div className="ml-4 mt-2 space-y-1 border-t border-gray-200 pt-2">
        <div className="mb-1 flex items-center gap-1 text-xs font-medium text-gray-600">
          복지부 이월 설정{" "}
          <InfoTip
            label="이월 설정 도움말"
            text="이월: 지난달에 쓰지 않고 남은 복지부 시간을 다음 달 한도에 더하는 것입니다. 시스템 사용을 시작하는 연·월과 그 시점에 이미 남아 있던 시간을 입력하면 이후는 자동 계산됩니다. 시작값은 그 해에만 쓰이고, 다음 해부터는 실제로 쌓인 잔여를 씁니다."
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-xs text-gray-500">시작 연·월</span>
          <input
            type="number"
            min={PERIOD_YEAR_MIN}
            max={PERIOD_YEAR_MAX}
            step="1"
            value={carryoverStartYear}
            onChange={(event) => setField("carryoverStartYear", event.target.value)}
            placeholder="연도"
            aria-label="이월 시작 연도"
            aria-invalid={errors.carryoverStartYear ? "true" : undefined}
            className={`w-20 rounded border px-2 py-1 text-right text-xs ${errors.carryoverStartYear ? "border-destructive" : ""}`}
          />
          <select value={carryoverStartMonth} onChange={(event) => setField("carryoverStartMonth", event.target.value)} aria-label="이월 시작월" className="flex-1 rounded border px-2 py-1 text-xs">
            {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{month}월</option>)}
          </select>
        </div>
        {errors.carryoverStartYear && <p className="form-error ml-16">{errors.carryoverStartYear}</p>}
        {errors.carryoverStartMonth && <p className="form-error ml-16">{errors.carryoverStartMonth}</p>}
        <NumberField label="시작값" value={initialCarryover} onChange={(value) => setField("initialCarryover", value)} error={errors.initialCarryover} step="0.5" />
        {/* 기준 연도가 없으면 시작값이 **매년** 시작월마다 다시 적용된다(예전 동작 — `reseedsCarryoverEveryYear`, 설계 D6-06).
            조용히 바꾸면 이월이 달라지므로, 사람이 연도를 채워 확정하게 한다. */}
        {formReseedsEveryYear(form) && (
          <p className="ml-16 text-xs text-warning">
            시작 연도를 입력해주세요. 비워두면 <strong>매년</strong> {carryoverStartMonth || 1}월마다 이월이 시작값 {initialCarryover.trim() || "0"}h로 다시 시작합니다 — 쌓인 이월을 쓰지 않습니다.
          </p>
        )}
      </div>

      <div className="ml-4 mt-2 space-y-1 border-t border-gray-200 pt-2">
        <div className="mb-1 flex items-center gap-1 text-xs font-medium text-gray-600">서울시 명절 추가 시간 <InfoTip label="명절 추가 도움말" text="서울시 바우처 이용자에게만 입력합니다. 명절이 있는 달의 활동지원 한도에 이 시간을 더하며 다음 달로 이월되지 않습니다." /></div>
        <NumberField label="추가 시간" value={holidayExtraHours} onChange={(value) => setField("holidayExtraHours", value)} error={errors.holidayExtra} step="0.5" />
      </div>
      {/* 도움말은 <label> 밖에 둔다 — 안에 두면 열린 말풍선을 누를 때 라벨이 눌려 체크가 뒤집힌다(확장형 줄과 같은 배치). */}
      <div className="ml-4 mt-1.5 flex items-center gap-1 text-xs text-gray-600">
        <label className="flex cursor-pointer items-start gap-1.5">
          <input type="checkbox" checked={splitBonusAtMidnight} onChange={(event) => setField("splitBonusAtMidnight", event.target.checked)} className="mt-0.5 size-3.5 shrink-0 rounded" />
          <span>자정 기준 가산 분할</span>
        </label>
        <InfoTip label="자정 분할 도움말" text="활동지원·자부담 야간가산 일 4시간 한도를 자정 기준으로 날짜별로 나눠 계산합니다. 달력 카드는 나누지 않고 계산만 분리합니다." />
      </div>
    </section>
  );
}
