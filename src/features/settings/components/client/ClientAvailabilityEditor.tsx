// src/features/settings/components/client/ClientAvailabilityEditor.tsx
// 대상자 이용 가능 시간대 + 1회 이용시간.
//
// 왜 필요한가: 지금까지 잔여 바우처를 채우는 근거는 **과거 조정 이력뿐**이었다. 그래서
// 이력이 없는 신규 대상자는 자동 채우기가 한 건도 만들지 못했다 — 정작 손이 제일 많이 가는
// 경우다. 이 두 값이 그 대상자에게 "언제, 몇 시간짜리로" 넣으면 되는지를 알려준다.
"use client";
import { InfoTip } from "@/components/ui/InfoTip";
import { WeeklyWindowsEditor } from "@/features/settings/components/WeeklyWindowsEditor";
import { EDITOR_CARD, Field, UnitNumber } from "@/features/settings/components/client/limitInputs";
import type { WeeklyWindows } from "@/types";

interface Props {
  availableWindows: WeeklyWindows | undefined;
  setAvailableWindows: (next: WeeklyWindows | undefined) => void;
  defaultSessionHours: string;
  setDefaultSessionHours: (next: string) => void;
  errors: Record<string, string>;
}

export function ClientAvailabilityEditor({
  availableWindows,
  setAvailableWindows,
  defaultSessionHours,
  setDefaultSessionHours,
  errors,
}: Props) {
  return (
    <section aria-label="이용 가능 시간대" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <h4 className="text-sm font-semibold text-foreground">이용 가능 시간대</h4>
        <p className="text-xs text-muted-foreground">근무표를 자동으로 채울 때 이 범위 안에서만 배정합니다(서비스 구분 없이 한 벌).</p>
      </div>
      <div className={EDITOR_CARD}>
        <WeeklyWindowsEditor
          value={availableWindows}
          onChange={setAvailableWindows}
          unsetLabel="언제든 이용 가능한 것으로 봅니다"
        />
        {errors.availableWindows && <p className="form-error">{errors.availableWindows}</p>}

        <div className="border-t border-border pt-3">
          <Field
            label="1회 이용시간"
            className="max-w-[9rem]"
            error={errors.defaultSessionHours}
            tip={<InfoTip label="1회 이용시간 도움말" text="비워두면 이 대상자의 패턴·과거 근무에서 자동으로 유추합니다. 패턴도 이력도 없는 신규 대상자일 때만 입력하세요." />}
          >
            {(id) => (
              <UnitNumber id={id} value={defaultSessionHours} onChange={setDefaultSessionHours} error={errors.defaultSessionHours} placeholder="예: 3" />
            )}
          </Field>
        </div>
      </div>
    </section>
  );
}
