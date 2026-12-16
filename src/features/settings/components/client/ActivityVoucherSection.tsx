// src/features/settings/components/client/ActivityVoucherSection.tsx
// 대상자 편집기의 활동지원 칸 — 재원별 바우처·복지부 이월·서울시 명절 추가·자정 분할. 첫 줄은 재원 셋, 둘째 줄은 이월·명절 추가를
// 가로로 놓는다(칸 격자 `limitInputs.tsx`).
// 과거 달은 지금 설정으로 다시 계산한다(설계 D6-02) — 복지부 배정을 바꾸면 그 해 쌓인 이월이 새 배정으로 바뀌므로 그 자리에서 알린다.
import { InfoTip } from "@/components/ui/InfoTip";
import { activityTotalDisplay } from "@/features/settings/components/client/clientParts";
import { CardHeading, EDITOR_CARD, EDITOR_INPUT, FIELD_GRID, Field, UnitNumber } from "@/features/settings/components/client/limitInputs";
import type { SetClientEditorField } from "@/features/settings/components/client/useClientEditorForm";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { reseedsCarryoverEveryYear } from "@/domain/client/carryover";
import { PERIOD_YEAR_MAX, PERIOD_YEAR_MIN } from "@/domain/shared/inputLimits";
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
    <div role="note" className="space-y-1 rounded border border-warning/30 bg-warning/10 px-2 py-1.5 text-xs text-foreground">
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

const CARRYOVER_HELP =
  "이월: 지난달에 쓰지 않고 남은 복지부 시간을 다음 달 한도에 더하는 것입니다. 시스템 사용을 시작하는 연·월과 그 시점에 이미 남아 있던 시간을 입력하면 이후는 자동 계산됩니다. 시작값은 그 해에만 쓰이고, 다음 해부터는 실제로 쌓인 잔여를 씁니다.";

export function ActivityVoucherSection({ form, setField, errors, welfareChanged }: {
  form: ClientEditorFields;
  setField: SetClientEditorField;
  errors: Record<string, string>;
  welfareChanged: boolean;
}) {
  const { voucher, carryoverStartMonth, carryoverStartYear, initialCarryover, holidayExtraHours, splitBonusAtMidnight } = form;
  const total = activityTotalDisplay(voucher);
  return (
    <section aria-label="활동지원 바우처" className={EDITOR_CARD} data-service-group="활동지원">
      <CardHeading service="활동지원" title="활동지원" tip={<InfoTip termKey="바우처" />} aside={total > 0 ? `합계 ${total}h` : undefined} />
      <div className={FIELD_GRID}>
        {ACTIVITY_SUPPORT_FUNDS.map((type) => (
          <Field
            key={type}
            label={activitySupportFundLabel(type)}
            error={errors[`voucher-${type}`]}
            tip={ACTIVITY_SUPPORT_FUND_TABLE[type].carriesOver && (
              <InfoTip label="복지부 바우처 도움말" text="복지부 바우처만 남은 시간이 다음 달로 이월됩니다. 서울시·지역구 바우처는 이월되지 않습니다." />
            )}
          >
            <UnitNumber
              value={voucher[type]}
              onChange={(value) => setField("voucher", (current) => ({ ...current, [type]: value }))}
              label={`${activitySupportFundLabel(type)} 바우처`}
              error={errors[`voucher-${type}`]}
            />
          </Field>
        ))}
      </div>
      {welfareChanged && <WelfareChangeNotice setField={setField} />}

      <div className={`${FIELD_GRID} border-t border-border pt-3`}>
        <Field label="복지부 이월 시작" tip={<InfoTip label="이월 설정 도움말" text={CARRYOVER_HELP} />} error={[errors.carryoverStartYear, errors.carryoverStartMonth].filter(Boolean).join(" ") || undefined}>
          <div className="flex max-w-[12rem] gap-1.5">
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
              className={`${EDITOR_INPUT} w-full px-2.5 text-right`}
            />
            <select value={carryoverStartMonth} onChange={(event) => setField("carryoverStartMonth", event.target.value)} aria-label="이월 시작월" className={`${EDITOR_INPUT} w-[4.5rem] shrink-0 px-1.5`}>
              {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{month}월</option>)}
            </select>
          </div>
        </Field>
        <Field label="이월 시작값" error={errors.initialCarryover}>
          {(id) => <UnitNumber id={id} value={initialCarryover} onChange={(value) => setField("initialCarryover", value)} error={errors.initialCarryover} />}
        </Field>
        <Field
          label="서울시 명절 추가"
          error={errors.holidayExtra}
          tip={<InfoTip label="명절 추가 도움말" text="서울시 바우처 이용자에게만 입력합니다. 명절이 있는 달의 활동지원 한도에 이 시간을 더하며 다음 달로 이월되지 않습니다." />}
        >
          {(id) => <UnitNumber id={id} value={holidayExtraHours} onChange={(value) => setField("holidayExtraHours", value)} error={errors.holidayExtra} />}
        </Field>
      </div>
      {/* 기준 연도가 없으면 시작값이 **매년** 시작월마다 다시 적용된다(예전 동작 — `reseedsCarryoverEveryYear`, 설계 D6-06).
          조용히 바꾸면 이월이 달라지므로, 사람이 연도를 채워 확정하게 한다. */}
      {formReseedsEveryYear(form) && (
        <p className="text-xs text-warning">
          이월 시작 연도를 입력해주세요. 비워두면 <strong>매년</strong> {carryoverStartMonth || 1}월마다 이월이 시작값 {initialCarryover.trim() || "0"}h로 다시 시작합니다 — 쌓인 이월을 쓰지 않습니다.
        </p>
      )}
      {/* 도움말은 <label> 밖에 둔다 — 안에 두면 열린 말풍선을 누를 때 라벨이 눌려 체크가 뒤집힌다(확장형 줄과 같은 배치). */}
      <div className="flex items-center gap-1 text-xs text-foreground">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" checked={splitBonusAtMidnight} onChange={(event) => setField("splitBonusAtMidnight", event.target.checked)} className="size-4 shrink-0 rounded accent-primary" />
          <span>자정 기준 가산 분할</span>
        </label>
        <InfoTip label="자정 분할 도움말" text="활동지원·자부담 야간가산 일 4시간 한도를 자정 기준으로 날짜별로 나눠 계산합니다. 달력 카드는 나누지 않고 계산만 분리합니다." />
      </div>
    </section>
  );
}
