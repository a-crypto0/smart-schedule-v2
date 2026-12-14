// src/features/settings/components/client/limitInputs.tsx
// 대상자 한도 칸의 숫자 입력 — 줄 안 숫자·이름 붙은 숫자·서비스 한도 한 줄.
import { serviceDisplay } from "@/domain/service/serviceRegistry";

export interface NumberInputProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  step?: string;
  unit?: string;
}

export function InlineNumber({ value, onChange, error, step, unit = "h" }: NumberInputProps) {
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

export function NumberField({ label, value, onChange, error, step, unit = "h" }: NumberInputProps & { label: string }) {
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

export function ServiceLimitField({ service, value, onChange, error }: Omit<NumberInputProps, "step" | "unit"> & { service: string }) {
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
