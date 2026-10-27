// @vitest-environment jsdom
// src/features/calendar/modals/ScheduleForm.test.tsx
// 2인 동시 지원(예외) 체크박스 — 허용 서비스에서만 보이고, 체크하면 경고와 짝을 보여 준다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScheduleForm, type PairSupportPartnerView, type ScheduleFormState } from "./ScheduleForm";

const baseForm: ScheduleFormState = {
  date: "2026-11-03", clientId: "c1", service: "활동지원", workerId: "w2",
  startTime: "10:00", endTime: "12:00", isOvernightEnd: false, pairSupport: false, note: "",
};

function renderForm(overrides: {
  form?: Partial<ScheduleFormState>;
  pairSupportAvailable?: boolean;
  pairPartners?: PairSupportPartnerView[];
  onChange?: (key: keyof ScheduleFormState, value: string | boolean) => void;
} = {}) {
  return render(
    <ScheduleForm
      state={{ isOpen: true, mode: "create", date: "2026-11-03", data: null }}
      fieldId="f"
      form={{ ...baseForm, ...overrides.form }}
      errors={{}}
      availableClients={[]}
      availableWorkers={[]}
      suggestions={null}
      suggesting={false}
      calculation={null}
      dayCapApplied={false}
      pairSupportAvailable={overrides.pairSupportAvailable ?? true}
      pairPartners={overrides.pairPartners ?? []}
      isSaving={false}
      onChange={overrides.onChange ?? vi.fn()}
      onSuggest={vi.fn()}
      onDelete={vi.fn()}
      onSave={vi.fn()}
      onClose={vi.fn()}
    />,
  );
}

describe("ScheduleForm — 2인 동시 지원", () => {
  afterEach(cleanup);

  it("허용 서비스가 아니면 체크박스를 감춘다", () => {
    renderForm({ pairSupportAvailable: false });
    expect(screen.queryByRole("checkbox", { name: "2인 동시 지원 (예외)" })).toBeNull();
  });

  it("체크하면 onChange로 알리고, 체크 전에는 경고를 띄우지 않는다", () => {
    const onChange = vi.fn();
    renderForm({ onChange });
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "2인 동시 지원 (예외)" }));
    expect(onChange).toHaveBeenCalledWith("pairSupport", true);
  });

  it("체크돼 있으면 차감·다른 대상자 불가 경고와 짝이 없다는 안내를 보여 준다", () => {
    renderForm({ form: { pairSupport: true } });
    const warning = screen.getByRole("status");
    expect(warning.textContent).toContain("지원인력 2명이 함께 배정됩니다");
    expect(warning.textContent).toContain("2시간 × 2명 = 4시간");
    expect(warning.textContent).toContain("다른 대상자를 지원할 수 없습니다");
    expect(warning.textContent).toContain("아직 함께 지원할 근무가 없습니다");
  });

  it("짝 근무를 보여 주고, 표시가 없는 짝은 함께 표시된다고 알린다", () => {
    renderForm({
      form: { pairSupport: true },
      pairPartners: [
        { id: "a", workerName: "김지원", startTime: "10:00", endTime: "12:00", service: "활동지원", marked: false },
      ],
    });
    const warning = screen.getByRole("status");
    expect(warning.textContent).toContain("함께 지원: 김지원 10:00~12:00 (활동지원)");
    expect(warning.textContent).toContain("이 근무도 2인 동시 지원으로 함께 표시됩니다");
  });
});
