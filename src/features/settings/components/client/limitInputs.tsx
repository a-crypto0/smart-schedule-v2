// src/features/settings/components/client/limitInputs.tsx
// 대상자 편집기의 칸 모양 한 벌 — 묶음 카드, 칸 격자, 이름이 위에 붙은 칸, 숫자 입력(쉼표 + 단위).
// 칸은 모두 같은 격자(`FIELD_GRID`)에 놓는다 — 활동지원·장기요양·그 밖의 서비스가 같은 열에 맞고, 넓은 화면에서는 가로로,
// 좁은 화면에서는 두 줄·한 줄로 접힌다. 입력칸은 모두 같은 높이·글자 크기(`EDITOR_INPUT`)다.
"use client";
import { useId, type ReactNode } from "react";
import { NumberInput } from "@/components/ui/NumberInput";
import { serviceDisplay } from "@/domain/service/serviceRegistry";

/** 칸 격자 — 열은 최소 9rem이고 화면 폭만큼 늘어난다. 묶음마다 같은 식이라 열이 위아래로 맞는다. */
export const FIELD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-3";

/** 서비스 묶음 카드. */
export const EDITOR_CARD = "rounded-lg border border-border bg-card p-3 space-y-3";

/** 숫자·선택 칸 공통 모양 — h-9·text-sm(설정 화면 밀도). 너비·안쪽 여백은 쓰는 쪽이 붙인다(겹치는 유틸리티는 순서가 보장되지 않는다).
 *  오류는 aria-invalid로 테두리를 붉힌다. */
export const EDITOR_INPUT =
  "h-9 min-w-0 rounded-md border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary aria-[invalid=true]:border-destructive";

export function ServiceDot({ service, className = "" }: { service: string; className?: string }) {
  return <span className={`size-2 shrink-0 rounded-full ${className}`} style={{ backgroundColor: serviceDisplay(service).color }} />;
}

/** 묶음 머리 — 점(서비스 색)·이름·도움말, 오른쪽에 요약(합계 등). */
export function CardHeading({ service, title, tip, aside }: { service?: string; title: string; tip?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      {service && <ServiceDot service={service} />}
      <span className="text-sm font-medium text-foreground">{title}</span>
      {tip}
      {aside && <span className="ml-auto text-xs text-muted-foreground">{aside}</span>}
    </div>
  );
}

/**
 * 이름이 위에 붙은 칸 하나. 이름 줄의 높이를 고정해 도움말(?)이 있는 칸과 없는 칸의 입력칸이 한 줄에 맞는다.
 * children이 함수면 입력칸 id를 받아 이름(<label>)과 잇는다. 도움말은 <label> 밖에 둔다 — 안에 두면 말풍선을 누를 때 칸이 눌린다.
 */
export function Field({ label, service, tip, error, className = "", group, children }: {
  label: string;
  service?: string;
  tip?: ReactNode;
  error?: string;
  className?: string;
  /** '서비스 추가'로 연 묶음의 첫 칸에 포커스를 옮길 때 찾는 표시(`editorServiceGroups.ts`). */
  group?: string;
  children: ReactNode | ((id: string) => ReactNode);
}) {
  const id = useId();
  return (
    <div className={`min-w-0 ${className}`} data-service-group={group}>
      <div className="mb-1 flex h-6 items-center gap-1 text-xs text-muted-foreground">
        {service && <ServiceDot service={service} />}
        {typeof children === "function" ? <label htmlFor={id}>{label}</label> : <span>{label}</span>}
        {tip}
      </div>
      {typeof children === "function" ? children(id) : children}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

/** 숫자 칸 + 단위(h·회). 쉼표로 자릿수를 보이고 원값을 넘긴다(`components/ui/NumberInput`). */
export function UnitNumber({ id, value, onChange, error, decimals = true, unit = "h", label, placeholder = "—" }: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  decimals?: boolean;
  unit?: string;
  /** 칸 이름이 보이지 않을 때(또는 테스트가 찾는) 접근 이름. */
  label?: string;
  placeholder?: string;
}) {
  return (
    <div className="flex max-w-[12rem] items-center gap-1.5">
      <NumberInput
        id={id}
        value={value}
        onChange={onChange}
        decimals={decimals}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={error ? "true" : undefined}
        className={`${EDITOR_INPUT} w-full px-2.5 text-right`}
      />
      <span className="w-4 shrink-0 text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}
