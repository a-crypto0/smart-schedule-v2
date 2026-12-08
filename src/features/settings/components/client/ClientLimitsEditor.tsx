// src/features/settings/components/client/ClientLimitsEditor.tsx
// 대상자 편집기의 '서비스·한도' 칸 — 활동지원 바우처·이월·명절 추가·자정 분할, 주간활동(확장형), 장기요양, 그 밖의 서비스 한도.
// 입력 상태는 useClientEditorForm의 폼 하나를 받는다(예전에는 값·세터 29개를 props로 받았다, A6-075).
import { InfoTip } from "@/components/ui/InfoTip";
import { activityTotalDisplay } from "@/features/settings/components/client/clientParts";
import type { SetClientEditorField } from "@/features/settings/components/client/useClientEditorForm";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { LTC_SERVICES, OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { PERIOD_YEAR_MAX, PERIOD_YEAR_MIN } from "@/domain/shared/inputLimits";
import { countsSessions, hasAnnualLimit, serviceDisplay, serviceUnitLabel } from "@/domain/service/serviceRegistry";
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";

interface ClientLimitsEditorProps {
  form: ClientEditorFields;
  setField: SetClientEditorField;
  errors: Record<string, string>;
}

/**
 * 장기요양 등급 선택지. 목록 밖 옛 값은 그대로 보인다 — 숨기면 '선택 안 함'처럼 보이지만 저장은 옛 값을 다시 보낸다.
 * 등급별 단가와 맞지 않아 다시 고르게 한다(서버는 바꾸지 않은 옛 값만 받는다 — 설계 D5-04).
 */
function LtcGradeOptions({ current }: { current: string }) {
  const unlisted = current !== "" && !(LTC_CLIENT_GRADES as readonly string[]).includes(current);
  return (
    <>
      <option value="">선택 안 함</option>
      {LTC_CLIENT_GRADES.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
      {unlisted && <option value={current}>{current} (목록 밖 — 다시 골라 주세요)</option>}
    </>
  );
}

export function ClientLimitsEditor({ form, setField, errors }: ClientLimitsEditorProps) {
  const {
    voucher, carryoverStartMonth, carryoverStartYear, initialCarryover, holidayExtraHours, splitBonusAtMidnight,
    dayActivityLimit, dayActivityExtended, dayActivityExtendedHours, ltcGrade, ltcAmount, ltcLimits, limits, careCoachAnnual,
  } = form;
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">서비스·한도 <InfoTip termKey="한도" /></p>
      <p className="text-xs text-muted-foreground">비워두면 해당 서비스는 한도 없이 표시됩니다.</p>

      <section>
        <div className="mb-1.5 flex items-center gap-2">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: serviceDisplay("활동지원").color }} />
          <span className="text-sm text-gray-700">활동지원</span>
          <InfoTip termKey="바우처" />
          {activityTotalDisplay(voucher) > 0 && <span className="ml-auto text-xs text-gray-400">총 {activityTotalDisplay(voucher)}h</span>}
        </div>
        <div className="ml-4 space-y-1">
          {(["복지부", "서울시", "지역구"] as const).map((type) => (
            <div key={type}>
              <div className="flex items-center gap-2">
                <span className="inline-flex w-14 items-center gap-1 text-xs text-gray-500">
                  {type}
                  {type === "복지부" && (
                    <InfoTip label="복지부 바우처 도움말" text="복지부 바우처만 남은 시간이 다음 달로 이월됩니다. 서울시·지역구 바우처는 이월되지 않습니다." />
                  )}
                </span>
                <input
                  type="number"
                  min="0"
                  value={voucher[type]}
                  onChange={(event) => setField("voucher", (current) => ({ ...current, [type]: event.target.value }))}
                  placeholder="—"
                  aria-invalid={errors[`voucher-${type}`] ? "true" : undefined}
                  className={`w-20 rounded border px-2 py-1 text-right text-xs ${errors[`voucher-${type}`] ? "border-destructive" : ""}`}
                />
                <span className="text-xs text-gray-400">h</span>
              </div>
              {errors[`voucher-${type}`] && <p className="form-error ml-16">{errors[`voucher-${type}`]}</p>}
            </div>
          ))}
        </div>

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
          {/* 기준 연도가 없으면 시작값이 **매년** 시작월마다 다시 적용된다(예전 동작).
              조용히 바꾸면 이월이 달라지므로, 사람이 연도를 채워 확정하게 한다. */}
          {Number(initialCarryover) > 0 && carryoverStartYear.trim() === "" && (
            <p className="ml-16 text-xs text-warning">
              시작 연도를 입력해주세요. 비워두면 시작값이 <strong>매년</strong> {carryoverStartMonth || 1}월마다 다시 적용됩니다.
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

      <section>
        <div className="flex items-center gap-3">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: serviceDisplay("주간활동").color }} />
          <span className="flex-1 text-sm text-gray-700">주간활동</span>
          <InlineNumber value={dayActivityLimit} onChange={(value) => setField("dayActivityLimit", value)} error={errors.dayActivity} />
        </div>
        {errors.dayActivity && <p className="form-error text-right">{errors.dayActivity}</p>}
        <div className="ml-4 mt-1.5 flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={dayActivityExtended} onChange={(event) => setField("dayActivityExtended", event.target.checked)} className="size-3.5 rounded" />확장형</label>
          <InfoTip termKey="확장형" />
          {dayActivityExtended && <><InlineNumber value={dayActivityExtendedHours} onChange={(value) => setField("dayActivityExtendedHours", value)} error={errors.dayActivityExtended} step="0.5" /><span className="text-xs text-muted-foreground">이용 시간(차감과 무관)</span></>}
        </div>
        {errors.dayActivityExtended && <p className="form-error ml-4">{errors.dayActivityExtended}</p>}
      </section>

      <section>
        <div className="mb-1.5 flex items-center gap-2"><span className="size-2 shrink-0 rounded-full bg-emerald-500" /><span className="flex-1 text-sm text-gray-700">장기요양</span></div>
        <div className="ml-4 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex w-14 items-center gap-1 text-xs text-gray-500">등급<InfoTip termKey="등급" /></span>
            <select value={ltcGrade} onChange={(event) => setField("ltcGrade", event.target.value)} className="flex-1 rounded border px-2 py-1 text-xs">
              <LtcGradeOptions current={ltcGrade} />
            </select>
          </div>
          <NumberField label="월 한도" value={ltcAmount} onChange={(value) => setField("ltcAmount", value)} error={errors.ltcAmount} unit="원" />
          {LTC_SERVICES.map((service) => (
            <ServiceLimitField
              key={service}
              service={service}
              value={ltcLimits[service]}
              onChange={(value) => setField("ltcLimits", (current) => ({ ...current, [service]: value }))}
              error={errors[`limit-${service}`]}
            />
          ))}
        </div>
      </section>

      {OTHER_SERVICES.map((service) => (
        <section key={service}>
          <div className="flex items-center gap-3">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: serviceDisplay(service).color }} />
            <span className="flex-1 text-sm text-gray-700">{service}</span>
            <InlineNumber
              value={limits[service]}
              onChange={(value) => setField("limits", (current) => ({ ...current, [service]: value }))}
              error={errors[`limit-${service}`]}
              step={countsSessions(service) ? "1" : "0.1"}
              unit={serviceUnitLabel(service)}
            />
          </div>
          {errors[`limit-${service}`] && <p className="form-error text-right">{errors[`limit-${service}`]}</p>}
          {hasAnnualLimit(service) && limits[service].trim() !== "" && (
            <div className="ml-5 mt-1.5 flex items-center gap-2">
              <span className="flex items-center gap-1 text-xs text-gray-500">연간 풀:<InfoTip termKey="연간풀" /></span>
              <InlineNumber value={careCoachAnnual} onChange={(value) => setField("careCoachAnnual", value)} error={errors.careCoachAnnual} />
            </div>
          )}
          {hasAnnualLimit(service) && errors.careCoachAnnual && <p className="form-error ml-5">{errors.careCoachAnnual}</p>}
        </section>
      ))}
    </div>
  );
}

interface NumberInputProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  step?: string;
  unit?: string;
}

function InlineNumber({ value, onChange, error, step, unit = "h" }: NumberInputProps) {
  return (
    <div className="flex items-center gap-1">
      <input
        type="number"
        min="0"
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="—"
        aria-invalid={error ? "true" : undefined}
        className={`w-20 rounded border px-2 py-1 text-right text-sm ${error ? "border-destructive" : ""}`}
      />
      <span className="text-xs text-gray-400">{unit}</span>
    </div>
  );
}

function NumberField({ label, value, onChange, error, step, unit = "h" }: NumberInputProps & { label: string }) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="w-14 text-xs text-gray-500">{label}</span>
        <input
          type="number"
          min="0"
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="—"
          aria-invalid={error ? "true" : undefined}
          className={`flex-1 rounded border px-2 py-1 text-right text-xs ${error ? "border-destructive" : ""}`}
        />
        <span className="text-xs text-gray-400">{unit}</span>
      </div>
      {error && <p className="form-error ml-16">{error}</p>}
    </div>
  );
}

function ServiceLimitField({ service, value, onChange, error }: Omit<NumberInputProps, "step" | "unit"> & { service: string }) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: serviceDisplay(service).color }} />
        <span className="w-12 text-xs text-gray-600">{service}</span>
        <InlineNumber value={value} onChange={onChange} error={error} />
      </div>
      {error && <p className="form-error ml-16">{error}</p>}
    </div>
  );
}
