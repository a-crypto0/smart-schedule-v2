// src/features/calendar/modals/ScheduleForm.test.tsx
// @vitest-environment jsdom
// 2인 동시 지원(예외) 체크박스 — 허용 서비스에서만 보이고, 체크하면 경고와 짝을 보여 준다. 근무 불가 알림의 문구.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScheduleForm, type PairSupportPartnerView, type ScheduleFormState, type WorkerUnavailableView } from "./ScheduleForm";

const baseForm: ScheduleFormState = {
  date: "2026-11-03", clientId: "c1", service: "활동지원", workerId: "w2",
  startTime: "10:00", endTime: "12:00", isOvernightEnd: false, pairSupport: false, note: "",
};

function renderForm(overrides: {
  form?: Partial<ScheduleFormState>;
  pairSupportAvailable?: boolean;
  pairPartners?: PairSupportPartnerView[];
  workerUnavailable?: WorkerUnavailableView | null;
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
      workerUnavailable={overrides.workerUnavailable ?? null}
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

describe("ScheduleForm — 근무 불가 알림", () => {
  afterEach(cleanup);

  it("겹치는 근무 불가의 날짜·시간·사유를 보이고 저장은 막지 않는다고 알린다", () => {
    renderForm({
      workerUnavailable: {
        workerName: "김지원",
        blocks: [
          { date: "2026-11-03", reason: "병원" },
          { date: "2026-11-04", startTime: "02:00", endTime: "06:00" },
        ],
        outsideWeekly: false,
      },
    });
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("김지원 님은 이때 근무 불가로 표시돼 있습니다");
    expect(notice.textContent).toContain("3일(화) 종일 (병원) · 4일(수) 02:00–06:00");
    expect(notice.textContent).toContain("저장은 할 수 있습니다");
    expect(notice.textContent).not.toContain("상시 근무 가능 시간");
    expect((screen.getByRole("button", { name: "저장" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("상시 시간 밖이면 그 줄만 보인다", () => {
    renderForm({ workerUnavailable: { workerName: "김지원", blocks: [], outsideWeekly: true } });
    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("김지원 님의 상시 근무 가능 시간 밖입니다");
    expect(notice.textContent).not.toContain("근무 불가로 표시");
  });

  it("없으면 알림을 그리지 않는다", () => {
    renderForm();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
