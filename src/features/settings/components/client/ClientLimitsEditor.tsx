// src/features/settings/components/client/ClientLimitsEditor.tsx
// 대상자 편집기의 서비스 묶음 칸 — 활동지원(`ActivityVoucherSection.tsx`), 장기요양, 주간활동(확장형), 그 밖의 서비스(돌봄코치 연간 풀).
// 묶음 하나가 요약 줄 하나(`SummaryRow`)이고, '수정'을 누르면 이 칸들이 그 줄 안에 펼쳐진다. 칸은 같은 격자에 가로로 놓는다(`limitInputs.tsx`).
// 입력 상태는 useClientEditorForm의 폼 하나를 받는다(A6-075). 값이 빈 묶음은 '서비스 추가' 단추로 연다(`editorServiceGroups.ts`).
"use client";
import { InfoTip } from "@/components/ui/InfoTip";
import { ActivityVoucherFields } from "@/features/settings/components/client/ActivityVoucherSection";
import { EDITOR_INPUT, FIELD_GRID, Field, ServiceDot, UnitNumber } from "@/features/settings/components/client/limitInputs";
import { ACTIVITY_GROUP, DAY_ACTIVITY_GROUP, LTC_GROUP, serviceGroupDot } from "@/features/settings/components/client/editorServiceGroups";
import type { SetClientEditorField } from "@/features/settings/components/client/useClientEditorForm";
import type { ClientEditorFields } from "@/domain/client/clientEditorForm";
import { LTC_SERVICES } from "@/domain/client/clientLimitFields";
import { countsSessions, hasAnnualLimit, serviceUnitLabel } from "@/domain/service/serviceRegistry";
import { LTC_CLIENT_GRADES } from "@/domain/service/voucherPricing";
import { gradeHasDaycareBonus } from "@/domain/service/ltcMonthlyLimit";

interface SectionProps {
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

/** 장기요양 — 등급·데이케어 가산(월 한도액은 단가표의 등급별 한도액 × 가산 — 사용자 결정 2026-12-16)과 방문 서비스 월 시간. */
function LtcFields({ form, setField, errors }: SectionProps) {
  const { ltcGrade, ltcDaycareBonus, ltcLimits } = form;
  const bonusAvailable = gradeHasDaycareBonus(ltcGrade || undefined);
  return (
    <>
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
    </>
  );
}

/** 주간활동 — 월 시간과 확장형(체크하면 이용 시간 칸). 확장형 차감은 그 해 정해진 시간이고 이용 시간과 무관하다(A2-002). */
function DayActivityFields({ form, setField, errors }: SectionProps) {
  const { dayActivityLimit, dayActivityExtended, dayActivityExtendedHours } = form;
  return (
    <div className={FIELD_GRID}>
      <Field label="주간활동" error={errors.dayActivity}>
        {(id) => <UnitNumber id={id} value={dayActivityLimit} onChange={(value) => setField("dayActivityLimit", value)} error={errors.dayActivity} />}
      </Field>
      <Field label="확장형" tip={<InfoTip termKey="확장형" />}>
        <label className="flex min-h-9 cursor-pointer items-center gap-1.5 text-xs text-foreground">
          <input type="checkbox" checked={dayActivityExtended} onChange={(event) => setField("dayActivityExtended", event.target.checked)} className="size-4 rounded accent-primary" />
          확장형
        </label>
      </Field>
      {dayActivityExtended && (
        <Field label="이용 시간(차감과 무관)" error={errors.dayActivityExtended}>
          <UnitNumber value={dayActivityExtendedHours} onChange={(value) => setField("dayActivityExtendedHours", value)} error={errors.dayActivityExtended} label="확장형 이용 시간" />
        </Field>
      )}
    </div>
  );
}

/** 그 밖의 서비스 하나 — 월 한도(회·h). 돌봄코치는 월 한도가 있을 때 연간 풀 칸을 옆에 둔다. */
function ServiceLimitFields({ service, form, setField, errors }: SectionProps & { service: string }) {
  const { limits, careCoachAnnual } = form;
  return (
    <div className={FIELD_GRID}>
      <Field label={service} error={errors[`limit-${service}`]}>
        {(id) => (
          <UnitNumber
            id={id}
            value={limits[service]}
            onChange={(value) => setField("limits", (current) => ({ ...current, [service]: value }))}
            error={errors[`limit-${service}`]}
            decimals={!countsSessions(service)}
            unit={serviceUnitLabel(service)}
          />
        )}
      </Field>
      {hasAnnualLimit(service) && limits[service].trim() !== "" && (
        <Field label="연간 풀" tip={<InfoTip termKey="연간풀" />} error={errors.careCoachAnnual}>
          <UnitNumber value={careCoachAnnual} onChange={(value) => setField("careCoachAnnual", value)} error={errors.careCoachAnnual} label="돌봄코치 연간 풀" />
        </Field>
      )}
    </div>
  );
}

/** 묶음 하나의 칸 — 펼친 요약 줄 안에 그린다. */
export function ServiceGroupFields({ group, welfareChanged, ...props }: SectionProps & { group: string; welfareChanged: boolean }) {
  if (group === ACTIVITY_GROUP) return <ActivityVoucherFields {...props} welfareChanged={welfareChanged} />;
  if (group === LTC_GROUP) return <LtcFields {...props} />;
  if (group === DAY_ACTIVITY_GROUP) return <DayActivityFields {...props} />;
  return <ServiceLimitFields {...props} service={group} />;
}

/** 값이 빈 묶음을 여는 단추 줄 — 누르면 그 묶음 줄이 펼쳐진 채 나타나고 첫 칸으로 포커스가 간다. */
export function AddServiceRow({ hidden, onOpen }: { hidden: readonly string[]; onOpen: (group: string) => void }) {
  if (hidden.length === 0) return null;
  return (
    <div role="group" aria-label="서비스 추가" className="flex flex-wrap items-center gap-1.5 px-3 pt-3">
      <span className="mr-1 flex items-center gap-1 text-xs text-muted-foreground">서비스 추가 <InfoTip termKey="한도" /></span>
      {hidden.map((group) => (
        <button
          key={group}
          type="button"
          onClick={() => onOpen(group)}
          aria-label={`${group} 추가`}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-border bg-background px-3 text-xs text-foreground hover:border-primary hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          <span aria-hidden className="text-muted-foreground">+</span>
          <ServiceDot service={serviceGroupDot(group)} />
          {group}
        </button>
      ))}
    </div>
  );
}
