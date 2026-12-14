// src/features/settings/components/useRateTableEditor.ts
// 단가표 편집 동작 — 구간 추가·고치기·지우기, 전년도 복사, 엑셀 올리기. 지난 달이 있는 해를 바꾸면 먼저 묻는다(설계 D6-02 —
// 장기요양 금액은 저장된 값이 아니라 지금 단가표로 계산해 그 해 지난 달 금액도 바뀐다).
"use client";
import { useRef, useState } from "react";
import { readSheet } from "read-excel-file/browser";
import toast from "react-hot-toast";
import {
  deleteUnitPrice,
  fetchUnitPricesByYear,
  saveUnitPrice,
  saveUnitPricesBatch,
} from "@/services/unit-price.service";
import type { UnitPrice } from "@/types";
import { parseRateTableRows } from "@/domain/payroll/rateTableImport";
import { LTC_RATE_GRADES } from "@/domain/service/voucherPricing";
import { LTC_VISIT_SERVICES } from "@/domain/service/serviceRegistry";
import { unitPriceChangeNotice } from "@/features/settings/components/pastMonthsNotice";

export interface FormData {
  service: string;
  grade: string;
  minMinutes: string;
  maxMinutes: string;
  basePrice: string;
}

const EMPTY_FORM: FormData = {
  service: LTC_VISIT_SERVICES[0],
  grade: LTC_RATE_GRADES[0],
  minMinutes: "",
  maxMinutes: "",
  basePrice: "",
};

/** 지난 달이 있는 해면 무엇을 하려는지와 함께 묻는다. 지난 달이 없으면 `alwaysAsk`일 때만 묻는다(지우기). */
function confirmUnitPriceChange(year: number, action: string, alwaysAsk = false): boolean {
  const notice = unitPriceChangeNotice(year);
  if (notice === null) return !alwaysAsk || window.confirm(action);
  return window.confirm(`${action}\n\n${notice}`);
}

/** 모달 입력을 숫자로 — 틀리면 화면에 띄울 문구. */
function parseUnitPriceForm(form: FormData): Pick<UnitPrice, "minMinutes" | "maxMinutes" | "basePrice"> | string {
  const minMinutes = parseInt(form.minMinutes, 10);
  const maxMinutes = parseInt(form.maxMinutes, 10);
  const basePrice = parseInt(form.basePrice.replace(/,/g, ""), 10);
  if (isNaN(minMinutes) || isNaN(maxMinutes) || isNaN(basePrice)) return "분 수와 단가를 올바르게 입력하세요.";
  if (minMinutes >= maxMinutes) return "이상(분)은 미만(분)보다 작아야 합니다.";
  if (basePrice <= 0) return "단가는 0보다 커야 합니다.";
  return { minMinutes, maxMinutes, basePrice };
}

/** 전년도 단가표를 그 해로 복사 — 새해에 빈 상태에서 전부 재입력하는 반복을 줄인다. 실패하면 화면에 남길 문구. */
async function copyPreviousYearPrices(year: number): Promise<string | null> {
  try {
    const prev = await fetchUnitPricesByYear(year - 1);
    if (prev.length === 0) return `${year - 1}년에 저장된 단가가 없습니다.`;
    await saveUnitPricesBatch(prev.map((p) => ({
      year, service: p.service, grade: p.grade, minMinutes: p.minMinutes, maxMinutes: p.maxMinutes, basePrice: p.basePrice,
    })));
    toast.success(`${year - 1}년 단가 ${prev.length}건을 ${year}년으로 복사했습니다. 변경된 단가만 수정해주세요.`);
    return null;
  } catch {
    return "전년도 단가 복사 중 오류가 발생했습니다.";
  }
}

export function useRateTableEditor(year: number, prices: UnitPrice[]) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<UnitPrice | null>(null);
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // 엑셀 업로드 검증 오류 — alert() 대신 화면에 남겨서 다시 읽을 수 있게 한다
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function openAdd() {
    setEditTarget(null);
    setForm(EMPTY_FORM);
    setError("");
    setModalOpen(true);
  }

  function openEdit(p: UnitPrice) {
    setEditTarget(p);
    setForm({
      service: p.service,
      grade: p.grade,
      minMinutes: String(p.minMinutes),
      maxMinutes: String(p.maxMinutes),
      basePrice: String(p.basePrice),
    });
    setError("");
    setModalOpen(true);
  }

  async function handleSave() {
    const parsed = parseUnitPriceForm(form);
    if (typeof parsed === "string") {
      setError(parsed);
      return;
    }
    if (!confirmUnitPriceChange(year, editTarget ? "이 단가 구간을 고칠까요?" : "이 단가 구간을 추가할까요?")) return;
    setSaving(true);
    try {
      await saveUnitPrice(
        { year, service: form.service, grade: form.grade, ...parsed },
        editTarget?.id
      );
      setModalOpen(false);
    } catch {
      setError("저장 중 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(p: UnitPrice) {
    const action = `${p.service} ${p.grade} ${p.minMinutes}분~${p.maxMinutes}분 단가를 삭제할까요?`;
    if (!confirmUnitPriceChange(year, action, true)) return;
    await deleteUnitPrice(p.id);
  }

  const [copyingPrevYear, setCopyingPrevYear] = useState(false);
  async function handleCopyPreviousYear() {
    if (copyingPrevYear) return;
    if (prices.length > 0 && !window.confirm(`${year}년에 이미 ${prices.length}개 구간이 있습니다. 전년도 단가를 추가로 복사할까요?`)) {
      return;
    }
    if (!confirmUnitPriceChange(year, `${year - 1}년 단가를 ${year}년으로 복사할까요?`)) return;
    setCopyingPrevYear(true);
    const failure = await copyPreviousYearPrices(year);
    if (failure) setUploadErrors([failure]);
    setCopyingPrevYear(false);
  }

  async function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const rows = await readSheet(file);
      const { items, errors } = parseRateTableRows(year, rows);

      setUploadErrors(errors);
      if (items.length === 0) {
        if (errors.length === 0) setUploadErrors(["가져올 유효한 데이터가 없습니다."]);
        return;
      }
      if (!confirmUnitPriceChange(year, `엑셀의 단가 ${items.length}건을 ${year}년 단가표에 넣을까요?`)) return;
      await saveUnitPricesBatch(items);
      toast.success(`${items.length}건 업로드 완료`);
    } catch {
      setUploadErrors(["엑셀 파일을 읽는 중 오류가 발생했습니다."]);
    }
  }

  return {
    modalOpen, setModalOpen, editTarget, form, setForm, saving, error, uploadErrors, setUploadErrors, fileInputRef,
    openAdd, openEdit, handleSave, handleDelete, copyingPrevYear, handleCopyPreviousYear, handleExcelUpload,
  };
}
