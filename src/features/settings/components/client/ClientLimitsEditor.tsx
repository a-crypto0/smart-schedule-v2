// src/features/settings/components/client/ClientLimitsEditor.tsx
// 대상자 편집기의 '서비스·한도' 칸 — 활동지원 바우처·이월·명절 추가·자정 분할, 주간활동(확장형), 장기요양, 그 밖의 서비스 한도.
// 입력 상태는 useClientEditorForm의 폼 하나를 받는다(예전에는 값·세터 29개를 props로 받았다, A6-075).
import { InfoTip } from "@/components/ui/InfoTip";
import { ActivityVoucherSection } from "@/features/settings/components/client/ActivityVoucherSection";
import { InlineNumber, ServiceLimitField } from "@/features/settings/components/client/limitInputs";
import type { SetClientEditorField } from "@/features/settings/components/client/useClientEditorForm";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { LTC_SERVICES, OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { countsSessions, hasAnnualLimit, serviceDisplay, serviceUnitLabel } from "@/domain/service/serviceRegistry";
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";
import { gradeHasDaycareBonus } from "@/domain/service/ltcMonthlyLimit";

interface ClientLimitsEditorProps {
  form: ClientEditorFields;
  setField: SetClientEditorField;
  errors: Record<string, string>;
  /** 저장된 복지부 배정을 바꿨는가 — 이월이 다시 계산된다고 알린다(설계 D6-02). */
  welfareChanged: boolean;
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

export function ClientLimitsEditor({ form, setField, errors, welfareChanged }: ClientLimitsEditorProps) {
  const {
    dayActivityLimit, dayActivityExtended, dayActivityExtendedHours, ltcGrade, ltcDaycareBonus, ltcLimits, limits, careCoachAnnual,
  } = form;
  const bonusAvailable = gradeHasDaycareBonus(ltcGrade || undefined);
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">서비스·한도 <InfoTip termKey="한도" /></p>
      <p className="text-xs text-muted-foreground">비워두면 해당 서비스는 한도 없이 표시됩니다.</p>

      <ActivityVoucherSection form={form} setField={setField} errors={errors} welfareChanged={welfareChanged} />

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
          {/* 월 한도액은 대상자가 아니라 단가표의 등급별 한도액이다 — 여기서는 가산 여부만 고른다(사용자 결정 2026-12-16). */}
          <div className="flex items-start gap-1.5">
            <label className={`flex items-start gap-1.5 text-xs ${bonusAvailable ? "cursor-pointer text-gray-600" : "text-gray-400"}`}>
              <input
                type="checkbox"
                checked={ltcDaycareBonus && bonusAvailable}
                disabled={!bonusAvailable}
                onChange={(event) => setField("ltcDaycareBonus", event.target.checked)}
                className="mt-0.5 size-3.5 shrink-0 rounded"
              />
              <span>데이케어 월 15회 이상 · 하루 8시간 이상 이용 (월 한도액 가산 — 1~2등급 10%, 3~5등급 20%)</span>
            </label>
            <InfoTip termKey="데이케어가산" />
          </div>
          <p className="text-xs text-muted-foreground">
            {ltcGrade && !bonusAvailable ? `${ltcGrade}은 데이케어 가산이 없습니다. ` : ""}월 한도액은 관리 › 단가표의 등급별 월 한도액에서 정합니다.
          </p>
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
