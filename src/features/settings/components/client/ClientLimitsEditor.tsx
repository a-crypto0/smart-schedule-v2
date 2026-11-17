import type { Dispatch, SetStateAction } from "react";
import { SERVICE_COLORS } from "@/constants";
import { HelpTip } from "@/components/ui/HelpTip";
import { InfoTip } from "@/components/ui/InfoTip";
import { activityTotalDisplay } from "@/features/settings/components/client/clientParts";
import { LTC_GRADES, LTC_SERVICES, OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { PERIOD_YEAR_MAX, PERIOD_YEAR_MIN } from "@/domain/shared/inputLimits";

type VoucherState = Record<"복지부" | "서울시" | "지역구", string>;

interface ClientLimitsEditorProps {
  voucher: VoucherState;
  setVoucher: Dispatch<SetStateAction<VoucherState>>;
  carryoverStartMonth: string;
  setCarryoverStartMonth: (value: string) => void;
  carryoverStartYear: string;
  setCarryoverStartYear: (value: string) => void;
  initialCarryover: string;
  setInitialCarryover: (value: string) => void;
  holidayExtraHours: string;
  setHolidayExtraHours: (value: string) => void;
  splitBonusAtMidnight: boolean;
  setSplitBonusAtMidnight: (value: boolean) => void;
  dayActivityLimit: string;
  setDayActivityLimit: (value: string) => void;
  dayActivityExtended: boolean;
  setDayActivityExtended: (value: boolean) => void;
  dayActivityExtendedHours: string;
  setDayActivityExtendedHours: (value: string) => void;
  ltcGrade: string;
  setLtcGrade: (value: string) => void;
  ltcAmount: string;
  setLtcAmount: (value: string) => void;
  ltcLimits: Record<string, string>;
  setLtcLimits: Dispatch<SetStateAction<Record<string, string>>>;
  limits: Record<string, string>;
  setLimits: Dispatch<SetStateAction<Record<string, string>>>;
  careCoachAnnual: string;
  setCareCoachAnnual: (value: string) => void;
  errors: Record<string, string>;
}

export function ClientLimitsEditor({
  voucher,
  setVoucher,
  carryoverStartMonth,
  setCarryoverStartMonth,
  carryoverStartYear,
  setCarryoverStartYear,
  initialCarryover,
  setInitialCarryover,
  holidayExtraHours,
  setHolidayExtraHours,
  splitBonusAtMidnight,
  setSplitBonusAtMidnight,
  dayActivityLimit,
  setDayActivityLimit,
  dayActivityExtended,
  setDayActivityExtended,
  dayActivityExtendedHours,
  setDayActivityExtendedHours,
  ltcGrade,
  setLtcGrade,
  ltcAmount,
  setLtcAmount,
  ltcLimits,
  setLtcLimits,
  limits,
  setLimits,
  careCoachAnnual,
  setCareCoachAnnual,
  errors,
}: ClientLimitsEditorProps) {
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">서비스·한도 <InfoTip termKey="한도" /></p>
      <p className="text-xs text-muted-foreground">비워두면 해당 서비스는 한도 없이 표시됩니다.</p>

      <section>
        <div className="mb-1.5 flex items-center gap-2">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: SERVICE_COLORS["활동지원"] }} />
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
                  {type === "복지부" && <HelpTip label="복지부 바우처 도움말" text="복지부 바우처만 남은 시간이 다음 달로 이월됩니다. 서울시·지역구 바우처는 이월되지 않습니다." />}
                </span>
                <input type="number" min="0" value={voucher[type]} onChange={(event) => setVoucher((current) => ({ ...current, [type]: event.target.value }))} placeholder="—" aria-invalid={errors[`voucher-${type}`] ? "true" : undefined} className={`w-20 rounded border px-2 py-1 text-right text-xs ${errors[`voucher-${type}`] ? "border-destructive" : ""}`} />
                <span className="text-xs text-gray-400">h</span>
              </div>
              {errors[`voucher-${type}`] && <p className="form-error ml-16">{errors[`voucher-${type}`]}</p>}
            </div>
          ))}
        </div>

        <div className="ml-4 mt-2 space-y-1 border-t border-gray-200 pt-2">
          <div className="mb-1 flex items-center gap-1 text-xs font-medium text-gray-600">복지부 이월 설정 <HelpTip label="이월 설정 도움말" text="이월: 지난달에 쓰지 않고 남은 복지부 시간을 다음 달 한도에 더하는 것입니다. 시스템 사용을 시작하는 연·월과 그 시점에 이미 남아 있던 시간을 입력하면 이후는 자동 계산됩니다. 시작값은 그 해에만 쓰이고, 다음 해부터는 실제로 쌓인 잔여를 씁니다." /></div>
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-xs text-gray-500">시작 연·월</span>
            <input
              type="number"
              min={PERIOD_YEAR_MIN}
              max={PERIOD_YEAR_MAX}
              step="1"
              value={carryoverStartYear}
              onChange={(event) => setCarryoverStartYear(event.target.value)}
              placeholder="연도"
              aria-label="이월 시작 연도"
              aria-invalid={errors.carryoverStartYear ? "true" : undefined}
              className={`w-20 rounded border px-2 py-1 text-right text-xs ${errors.carryoverStartYear ? "border-destructive" : ""}`}
            />
            <select value={carryoverStartMonth} onChange={(event) => setCarryoverStartMonth(event.target.value)} aria-label="이월 시작월" className="flex-1 rounded border px-2 py-1 text-xs">
              {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{month}월</option>)}
            </select>
          </div>
          {errors.carryoverStartYear && <p className="form-error ml-16">{errors.carryoverStartYear}</p>}
          {errors.carryoverStartMonth && <p className="form-error ml-16">{errors.carryoverStartMonth}</p>}
          <NumberField label="시작값" value={initialCarryover} onChange={setInitialCarryover} error={errors.initialCarryover} step="0.5" />
          {/* 기준 연도가 없으면 시작값이 **매년** 시작월마다 다시 적용된다(예전 동작).
              조용히 바꾸면 이월이 달라지므로, 사람이 연도를 채워 확정하게 한다. */}
          {Number(initialCarryover) > 0 && carryoverStartYear.trim() === "" && (
            <p className="ml-16 text-xs text-warning">
              시작 연도를 입력해주세요. 비워두면 시작값이 <strong>매년</strong> {carryoverStartMonth || 1}월마다 다시 적용됩니다.
            </p>
          )}
        </div>

        <div className="ml-4 mt-2 space-y-1 border-t border-gray-200 pt-2">
          <div className="mb-1 flex items-center gap-1 text-xs font-medium text-gray-600">서울시 명절 추가 시간 <HelpTip label="명절 추가 도움말" text="서울시 바우처 이용자에게만 입력합니다. 명절이 있는 달의 활동지원 한도에 이 시간을 더하며 다음 달로 이월되지 않습니다." /></div>
          <NumberField label="추가 시간" value={holidayExtraHours} onChange={setHolidayExtraHours} error={errors.holidayExtra} step="0.5" />
        </div>
        <label className="ml-4 mt-1.5 flex cursor-pointer items-start gap-1.5 text-xs text-gray-600">
          <input type="checkbox" checked={splitBonusAtMidnight} onChange={(event) => setSplitBonusAtMidnight(event.target.checked)} className="mt-0.5 size-3.5 shrink-0 rounded" />
          <span>자정 기준 가산 분할 <HelpTip label="자정 분할 도움말" text="활동지원·자부담 야간가산 일 4시간 한도를 자정 기준으로 날짜별로 나눠 계산합니다. 달력 카드는 나누지 않고 계산만 분리합니다." /></span>
        </label>
      </section>

      <section>
        <div className="flex items-center gap-3">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: SERVICE_COLORS["주간활동"] }} />
          <span className="flex-1 text-sm text-gray-700">주간활동</span>
          <InlineNumber value={dayActivityLimit} onChange={setDayActivityLimit} error={errors.dayActivity} />
        </div>
        {errors.dayActivity && <p className="form-error text-right">{errors.dayActivity}</p>}
        <div className="ml-4 mt-1.5 flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-600"><input type="checkbox" checked={dayActivityExtended} onChange={(event) => setDayActivityExtended(event.target.checked)} className="size-3.5 rounded" />확장형</label>
          <InfoTip termKey="확장형" />
          {dayActivityExtended && <><InlineNumber value={dayActivityExtendedHours} onChange={setDayActivityExtendedHours} error={errors.dayActivityExtended} step="0.5" /><span className="text-xs text-muted-foreground">이용 시간(차감과 무관)</span></>}
        </div>
        {errors.dayActivityExtended && <p className="form-error ml-4">{errors.dayActivityExtended}</p>}
      </section>

      <section>
        <div className="mb-1.5 flex items-center gap-2"><span className="size-2 shrink-0 rounded-full bg-emerald-500" /><span className="flex-1 text-sm text-gray-700">장기요양</span></div>
        <div className="ml-4 space-y-1.5">
          <div className="flex items-center gap-2"><span className="flex w-14 items-center gap-1 text-xs text-gray-500">등급<InfoTip termKey="등급" /></span><select value={ltcGrade} onChange={(event) => setLtcGrade(event.target.value)} className="flex-1 rounded border px-2 py-1 text-xs"><option value="">선택 안 함</option>{LTC_GRADES.map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select></div>
          <NumberField label="월 한도" value={ltcAmount} onChange={setLtcAmount} error={errors.ltcAmount} unit="원" />
          {LTC_SERVICES.map((service) => <ServiceLimitField key={service} service={service} value={ltcLimits[service]} onChange={(value) => setLtcLimits((current) => ({ ...current, [service]: value }))} error={errors[`limit-${service}`]} />)}
        </div>
      </section>

      {OTHER_SERVICES.map((service) => (
        <section key={service}>
          <div className="flex items-center gap-3">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: SERVICE_COLORS[service] ?? "#6B7280" }} />
            <span className="flex-1 text-sm text-gray-700">{service}</span>
            <InlineNumber value={limits[service]} onChange={(value) => setLimits((current) => ({ ...current, [service]: value }))} error={errors[`limit-${service}`]} step={service === "시니어" ? "1" : "0.1"} unit={service === "시니어" ? "회" : "h"} />
          </div>
          {errors[`limit-${service}`] && <p className="form-error text-right">{errors[`limit-${service}`]}</p>}
          {service === "돌봄코치" && limits[service].trim() !== "" && <div className="ml-5 mt-1.5 flex items-center gap-2"><span className="flex items-center gap-1 text-xs text-gray-500">연간 풀:<InfoTip termKey="연간풀" /></span><InlineNumber value={careCoachAnnual} onChange={setCareCoachAnnual} error={errors.careCoachAnnual} /></div>}
          {service === "돌봄코치" && errors.careCoachAnnual && <p className="form-error ml-5">{errors.careCoachAnnual}</p>}
        </section>
      ))}
    </div>
  );
}

function InlineNumber({ value, onChange, error, step, unit = "h" }: { value: string; onChange: (value: string) => void; error?: string; step?: string; unit?: string }) {
  return <div className="flex items-center gap-1"><input type="number" min="0" step={step} value={value} onChange={(event) => onChange(event.target.value)} placeholder="—" aria-invalid={error ? "true" : undefined} className={`w-20 rounded border px-2 py-1 text-right text-sm ${error ? "border-destructive" : ""}`} /><span className="text-xs text-gray-400">{unit}</span></div>;
}

function NumberField({ label, value, onChange, error, step, unit = "h" }: { label: string; value: string; onChange: (value: string) => void; error?: string; step?: string; unit?: string }) {
  return <div><div className="flex items-center gap-2"><span className="w-14 text-xs text-gray-500">{label}</span><input type="number" min="0" step={step} value={value} onChange={(event) => onChange(event.target.value)} placeholder="—" aria-invalid={error ? "true" : undefined} className={`flex-1 rounded border px-2 py-1 text-right text-xs ${error ? "border-destructive" : ""}`} /><span className="text-xs text-gray-400">{unit}</span></div>{error && <p className="form-error ml-16">{error}</p>}</div>;
}

function ServiceLimitField({ service, value, onChange, error }: { service: string; value: string; onChange: (value: string) => void; error?: string }) {
  return <div><div className="flex items-center gap-2"><span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: SERVICE_COLORS[service] ?? "#6B7280" }} /><span className="w-12 text-xs text-gray-600">{service}</span><InlineNumber value={value} onChange={onChange} error={error} /></div>{error && <p className="form-error ml-16">{error}</p>}</div>;
}
