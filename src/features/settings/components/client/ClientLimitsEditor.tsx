// src/features/settings/components/client/ClientLimitsEditor.tsx
// 대상자 편집기의 '서비스·한도' 칸 — 활동지원 바우처·이월·명절 추가·자정 분할, 장기요양, 그 밖의 서비스(주간활동 확장형·돌봄코치 연간 풀).
// 묶음마다 카드 하나, 칸은 같은 격자에 가로로 놓는다(`limitInputs.tsx`). 입력 상태는 useClientEditorForm의 폼 하나를 받는다(A6-075).
import { InfoTip } from "@/components/ui/InfoTip";
import { ActivityVoucherSection } from "@/features/settings/components/client/ActivityVoucherSection";
import { CardHeading, EDITOR_CARD, EDITOR_INPUT, FIELD_GRID, Field, UnitNumber } from "@/features/settings/components/client/limitInputs";
import type { SetClientEditorField } from "@/features/settings/components/client/useClientEditorForm";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { LTC_SERVICES, OTHER_SERVICES } from "@/domain/client/clientLimitFields";
import { countsSessions, hasAnnualLimit, serviceUnitLabel } from "@/domain/service/serviceRegistry";
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";
import { gradeHasDaycareBonus } from "@/domain/service/ltcMonthlyLimit";

interface SectionProps {
  form: ClientEditorFields;
  setField: SetClientEditorField;
  errors: Record<string, string>;
}

interface ClientLimitsEditorProps extends SectionProps {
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

/** 장기요양 — 등급·데이케어 가산(월 한도액은 단가표의 등급별 한도액 × 가산 — 사용자 결정 2026-12-16)과 방문 서비스 월 시간. */
function LtcSection({ form, setField, errors }: SectionProps) {
  const { ltcGrade, ltcDaycareBonus, ltcLimits } = form;
  const bonusAvailable = gradeHasDaycareBonus(ltcGrade || undefined);
  return (
    <section aria-label="장기요양" className={EDITOR_CARD}>
      <CardHeading service="방문요양" title="장기요양" />
      <div className={FIELD_GRID}>
        <Field label="등급" tip={<InfoTip termKey="등급" />}>
          {(id) => (
            <select id={id} value={ltcGrade} onChange={(event) => setField("ltcGrade", event.target.value)} className={`${EDITOR_INPUT} w-full max-w-[12rem] px-2`}>
              <LtcGradeOptions current={ltcGrade} />
            </select>
          )}
        </Field>
        <Field label="데이케어 가산" tip={<InfoTip termKey="데이케어가산" />} className="col-span-full sm:col-span-2">
          <label className={`flex min-h-9 items-center gap-1.5 text-xs ${bonusAvailable ? "cursor-pointer text-foreground" : "text-muted-foreground"}`}>
            <input
              type="checkbox"
              checked={ltcDaycareBonus && bonusAvailable}
              disabled={!bonusAvailable}
              onChange={(event) => setField("ltcDaycareBonus", event.target.checked)}
              className="size-4 shrink-0 rounded accent-primary"
            />
            <span>데이케어 월 15회 이상 · 하루 8시간 이상 이용</span>
          </label>
        </Field>
      </div>
      <div className={FIELD_GRID}>
        {LTC_SERVICES.map((service) => (
          <Field key={service} label={service} service={service} error={errors[`limit-${service}`]}>
            {(id) => (
              <UnitNumber
                id={id}
                value={ltcLimits[service]}
                onChange={(value) => setField("ltcLimits", (current) => ({ ...current, [service]: value }))}
                error={errors[`limit-${service}`]}
              />
            )}
          </Field>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {ltcGrade && !bonusAvailable ? `${ltcGrade}은 데이케어 가산이 없습니다. ` : ""}월 한도액은 관리 › 단가표의 등급별 월 한도액에서 정합니다.
      </p>
    </section>
  );
}

/** 그 밖의 서비스 — 한 줄에 칸 하나씩. 주간활동은 확장형, 돌봄코치는 연간 풀을 칸 아래에 둔다. */
function OtherServicesSection({ form, setField, errors }: SectionProps) {
  const { dayActivityLimit, dayActivityExtended, dayActivityExtendedHours, limits, careCoachAnnual } = form;
  return (
    <section aria-label="그 밖의 서비스" className={EDITOR_CARD}>
      <CardHeading title="그 밖의 서비스" />
      <div className={FIELD_GRID}>
        <Field label="주간활동" service="주간활동" error={errors.dayActivity}>
          {(id) => (
            <div className="space-y-1.5">
              <UnitNumber id={id} value={dayActivityLimit} onChange={(value) => setField("dayActivityLimit", value)} error={errors.dayActivity} />
              {/* 도움말은 <label> 밖 — 말풍선을 누를 때 체크가 뒤집히지 않게. */}
              <div className="flex items-center gap-1 text-xs text-foreground">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={dayActivityExtended} onChange={(event) => setField("dayActivityExtended", event.target.checked)} className="size-4 rounded accent-primary" />
                  확장형
                </label>
                <InfoTip termKey="확장형" />
              </div>
              {dayActivityExtended && (
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">이용 시간(차감과 무관)</p>
                  <UnitNumber value={dayActivityExtendedHours} onChange={(value) => setField("dayActivityExtendedHours", value)} error={errors.dayActivityExtended} label="확장형 이용 시간" />
                  {errors.dayActivityExtended && <p className="form-error">{errors.dayActivityExtended}</p>}
                </div>
              )}
            </div>
          )}
        </Field>
        {OTHER_SERVICES.map((service) => (
          <Field key={service} label={service} service={service} error={errors[`limit-${service}`]}>
            {(id) => (
              <div className="space-y-1.5">
                <UnitNumber
                  id={id}
                  value={limits[service]}
                  onChange={(value) => setField("limits", (current) => ({ ...current, [service]: value }))}
                  error={errors[`limit-${service}`]}
                  decimals={!countsSessions(service)}
                  unit={serviceUnitLabel(service)}
                />
                {hasAnnualLimit(service) && limits[service].trim() !== "" && (
                  <div>
                    <p className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">연간 풀 <InfoTip termKey="연간풀" /></p>
                    <UnitNumber value={careCoachAnnual} onChange={(value) => setField("careCoachAnnual", value)} error={errors.careCoachAnnual} label="돌봄코치 연간 풀" />
                    {errors.careCoachAnnual && <p className="form-error">{errors.careCoachAnnual}</p>}
                  </div>
                )}
              </div>
            )}
          </Field>
        ))}
      </div>
    </section>
  );
}

export function ClientLimitsEditor({ form, setField, errors, welfareChanged }: ClientLimitsEditorProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <h4 className="flex items-center gap-1 text-sm font-semibold text-foreground">서비스·한도 <InfoTip termKey="한도" /></h4>
        <p className="text-xs text-muted-foreground">비워두면 그 서비스는 한도 없이 표시됩니다.</p>
      </div>
      <ActivityVoucherSection form={form} setField={setField} errors={errors} welfareChanged={welfareChanged} />
      <LtcSection form={form} setField={setField} errors={errors} />
      <OtherServicesSection form={form} setField={setField} errors={errors} />
    </div>
  );
}
