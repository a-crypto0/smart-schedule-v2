// @vitest-environment jsdom
// src/features/calendar/modals/ScheduleForm.test.tsx
// 2인 동시 지원(예외) 체크박스 — 허용 서비스에서만 보이고, 체크하면 경고와 짝을 보여 준다.
// 휴게시간 추가 — 휴게 공제 서비스(돌봄코치·일용근로)에서만 보이고, 체크하면 휴게 시각 칸이 열린다.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calcWork, type WorkCalcResult } from "@/domain/schedule/workCalculation";
import { ScheduleForm, type PairSupportPartnerView, type ScheduleFormState } from "./ScheduleForm";

const baseForm: ScheduleFormState = {
  date: "2026-11-03", clientId: "c1", service: "활동지원", workerId: "w2",
  startTime: "10:00", endTime: "12:00", isOvernightEnd: false, pairSupport: false,
  extraBreak: false, breakStart: "", breakEnd: "", note: "",
};

function renderForm(overrides: {
  form?: Partial<ScheduleFormState>;
  pairSupportAvailable?: boolean;
  pairPartners?: PairSupportPartnerView[];
  calculation?: WorkCalcResult | null;
  errors?: { break?: string };
  onChange?: (key: keyof ScheduleFormState, value: string | boolean) => void;
} = {}) {
  return render(
    <ScheduleForm
      state={{ isOpen: true, mode: "create", date: "2026-11-03", data: null }}
      fieldId="f"
      form={{ ...baseForm, ...overrides.form }}
      errors={overrides.errors ?? {}}
      availableClients={[]}
      availableWorkers={[]}
      suggestions={null}
      suggesting={false}
      calculation={overrides.calculation ?? null}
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

describe("ScheduleForm — 휴게시간 추가", () => {
  afterEach(cleanup);
  const nightCoach: Partial<ScheduleFormState> = {
    service: "돌봄코치", startTime: "21:00", endTime: "06:00", isOvernightEnd: true,
  };

  it("휴게 공제가 없는 서비스(활동지원)에서는 감춘다", () => {
    renderForm();
    expect(screen.queryByRole("checkbox", { name: "휴게시간 추가" })).toBeNull();
  });

  it("돌봄코치에서는 보이고, 체크 전에는 시각 칸이 없다", () => {
    const onChange = vi.fn();
    renderForm({ form: nightCoach, onChange });
    expect(screen.queryByLabelText("휴게 시작")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "휴게시간 추가" }));
    expect(onChange).toHaveBeenCalledWith("extraBreak", true);
  });

  it("체크하면 휴게 시작·종료 칸과 안내를 보여 주고, 입력을 onChange로 알린다", () => {
    const onChange = vi.fn();
    renderForm({ form: { ...nightCoach, extraBreak: true }, onChange });
    expect(screen.getByText(/법정 휴게 포함/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("휴게 시작"), { target: { value: "01:00" } });
    fireEvent.change(screen.getByLabelText("휴게 종료"), { target: { value: "0300" } });
    expect(onChange).toHaveBeenCalledWith("breakStart", "01:00");
    expect(onChange).toHaveBeenCalledWith("breakEnd", "03:00");
    // 2인 동시 지원 경고와 겹치지 않게 status 역할을 쓰지 않는다.
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("미리보기에 근무 − 휴게와 적은 휴게 구간·법정 최소를 보여 준다", () => {
    const form = { ...nightCoach, extraBreak: true, breakStart: "01:00", breakEnd: "03:00" };
    const calculation = calcWork({ date: "2026-11-03", startTime: "21:00", endTime: "06:00", service: "돌봄코치",
      isOvernightEnd: true, breakStart: "01:00", breakEnd: "03:00" }, new Set());
    renderForm({ form, calculation });
    expect(screen.getByText(/근무 9h − 휴게 2h/).textContent).toContain("(휴게 01:00~03:00, 법정 최소 1h)");
  });

  it("두 시각을 적었는데 근무 밖이면 바로 오류를 보여 주고 구간 표시는 하지 않는다", () => {
    const form = { ...nightCoach, extraBreak: true, breakStart: "07:00", breakEnd: "08:00" };
    const calculation = calcWork({ date: "2026-11-03", startTime: "21:00", endTime: "06:00", service: "돌봄코치",
      isOvernightEnd: true }, new Set());
    renderForm({ form, calculation });
    expect(screen.getByText(/휴게시간은 근무 시간 안에 있어야 합니다/).getAttribute("role")).toBe("alert");
    expect(screen.getByText(/근무 9h − 휴게 1h/).textContent).not.toContain("휴게 07:00");
  });

  it("저장 검증 오류(errors.break)를 보여 준다", () => {
    renderForm({ form: { ...nightCoach, extraBreak: true }, errors: { break: "휴게 시작·종료 시간을 입력해주세요." } });
    expect(screen.getByText("휴게 시작·종료 시간을 입력해주세요.").getAttribute("role")).toBe("alert");
  });
});
