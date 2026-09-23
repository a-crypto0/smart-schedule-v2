"use client";
import { useEffect, useState, useRef } from "react";
import { readSheet } from "read-excel-file/browser";
import { LTC_GRADES } from "@/constants";
import { LTC_VISIT_SERVICES } from "@/domain/service/serviceRegistry";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import {
  deleteUnitPrice,
  fetchUnitPricesByYear,
  saveUnitPrice,
  saveUnitPricesBatch,
  subscribeUnitPricesByYear,
} from "@/services/unit-price.service";
import toast from "react-hot-toast";
import type { UnitPrice } from "@/types";
import { parseRateTableRows } from "@/domain/payroll/rateTableImport";

interface FormData {
  service: string;
  grade: string;
  minMinutes: string;
  maxMinutes: string;
  basePrice: string;
}

const EMPTY_FORM: FormData = {
  service: LTC_VISIT_SERVICES[0],
  grade: LTC_GRADES[0],
  minMinutes: "",
  maxMinutes: "",
  basePrice: "",
};

export function RateTablePanel() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [prices, setPrices] = useState<UnitPrice[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<UnitPrice | null>(null);
  const [form, setForm] = useState<FormData>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // 엑셀 업로드 검증 오류 — alert() 대신 화면에 남겨서 다시 읽을 수 있게 한다
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = subscribeUnitPricesByYear(year, setPrices);
    return unsub;
  }, [year]);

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
    const minMin = parseInt(form.minMinutes, 10);
    const maxMin = parseInt(form.maxMinutes, 10);
    const price = parseInt(form.basePrice.replace(/,/g, ""), 10);
    if (isNaN(minMin) || isNaN(maxMin) || isNaN(price)) {
      setError("분 수와 단가를 올바르게 입력하세요.");
      return;
    }
    if (minMin >= maxMin) {
      setError("이상(분)은 미만(분)보다 작아야 합니다.");
      return;
    }
    if (price <= 0) {
      setError("단가는 0보다 커야 합니다.");
      return;
    }
    setSaving(true);
    try {
      await saveUnitPrice(
        { year, service: form.service, grade: form.grade, minMinutes: minMin, maxMinutes: maxMin, basePrice: price },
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
    if (!confirm(`${p.service} ${p.grade} ${p.minMinutes}분~${p.maxMinutes}분 단가를 삭제할까요?`)) return;
    await deleteUnitPrice(p.id);
  }

  // 전년도 단가표 복사 — 새해에 빈 상태에서 전부 재입력하는 반복을 줄인다
  const [copyingPrevYear, setCopyingPrevYear] = useState(false);
  async function handleCopyPreviousYear() {
    if (copyingPrevYear) return;
    if (prices.length > 0 && !confirm(`${year}년에 이미 ${prices.length}개 구간이 있습니다. 전년도 단가를 추가로 복사할까요?`)) {
      return;
    }
    setCopyingPrevYear(true);
    try {
      const prev = await fetchUnitPricesByYear(year - 1);
      if (prev.length === 0) {
        setUploadErrors([`${year - 1}년에 저장된 단가가 없습니다.`]);
        return;
      }
      await saveUnitPricesBatch(prev.map((p) => ({
        year,
        service: p.service,
        grade: p.grade,
        minMinutes: p.minMinutes,
        maxMinutes: p.maxMinutes,
        basePrice: p.basePrice,
      })));
      toast.success(`${year - 1}년 단가 ${prev.length}건을 ${year}년으로 복사했습니다. 변경된 단가만 수정해주세요.`);
    } catch {
      setUploadErrors(["전년도 단가 복사 중 오류가 발생했습니다."]);
    } finally {
      setCopyingPrevYear(false);
    }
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
      await saveUnitPricesBatch(items);
      toast.success(`${items.length}건 업로드 완료`);
    } catch {
      setUploadErrors(["엑셀 파일을 읽는 중 오류가 발생했습니다."]);
    }
  }

  const grouped = LTC_VISIT_SERVICES.map((svc) => ({
    service: svc,
    rows: prices.filter((p) => p.service === svc),
  }));

  return (
    <div className="space-y-4">
      {/* Header */}
      <SettingsPanelHeader
        title="단가표 관리"
        description="매년 변경되는 급여 단가를 관리합니다"
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" onClick={() => setYear((y) => y - 1)} aria-label="이전 연도">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                </svg>
              </Button>
              <span className="w-16 text-center text-sm font-semibold text-foreground">{year}년</span>
              <Button variant="ghost" size="icon" onClick={() => setYear((y) => y + 1)} aria-label="다음 연도">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                </svg>
              </Button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx"
              className="hidden"
              onChange={handleExcelUpload}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyPreviousYear}
              disabled={copyingPrevYear}
              title={`${year - 1}년 단가표를 ${year}년으로 복사합니다`}
            >
              {copyingPrevYear ? "복사 중..." : "전년도 복사"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              엑셀 업로드
            </Button>
            <Button size="sm" onClick={openAdd}>+ 단가 추가</Button>
          </>
        }
      />

      {/* 엑셀 업로드 오류 — 닫기 전까지 화면에 유지 */}
      {uploadErrors.length > 0 && (
        <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3">
          <div className="flex items-center justify-between gap-2 mb-1">
            <p className="text-xs font-medium text-destructive">엑셀 업로드 오류 {uploadErrors.length}건:</p>
            <button
              type="button"
              onClick={() => setUploadErrors([])}
              className="text-xs font-medium text-destructive underline underline-offset-2 shrink-0"
            >
              닫기
            </button>
          </div>
          <ul className="text-xs text-destructive/80 space-y-0.5">
            {uploadErrors.map((msg, i) => (
              <li key={i}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Service sections */}
      <div className="space-y-4 mt-4">
        {grouped.map(({ service, rows }) => (
          <div key={service} className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="px-4 py-2 bg-muted/50 border-b border-border">
              <span className="text-sm font-semibold text-foreground">
                {service}
                <span className="ml-2 text-xs text-muted-foreground font-normal">{rows.length}개 구간</span>
              </span>
            </div>
            {rows.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">등록된 단가가 없습니다.</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="px-4 py-2 text-left font-medium text-muted-foreground">등급</th>
                    <th className="px-4 py-2 text-right font-medium text-muted-foreground">이상(분)</th>
                    <th className="px-4 py-2 text-right font-medium text-muted-foreground">미만(분)</th>
                    <th className="px-4 py-2 text-right font-medium text-foreground">기본 단가</th>
                    <th className="px-4 py-2 w-16" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-2 text-foreground">{p.grade}</td>
                      <td className="px-4 py-2 text-right text-muted-foreground">{p.minMinutes}분</td>
                      <td className="px-4 py-2 text-right text-muted-foreground">{p.maxMinutes}분</td>
                      <td className="px-4 py-2 text-right font-semibold text-foreground">
                        {p.basePrice.toLocaleString()}원
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => openEdit(p)}
                            className="px-2 py-1 rounded text-xs font-medium text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                          >
                            수정
                          </button>
                          <button
                            onClick={() => handleDelete(p)}
                            className="px-2 py-1 rounded text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                          >
                            삭제
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}

        {prices.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-8">
            {year}년 단가 데이터가 없습니다. + 단가 추가 또는 엑셀 업로드로 등록하세요.
          </p>
        )}
      </div>

      {/* Excel format guide */}
      <div className="mt-4 p-3 bg-primary/5 rounded-lg border border-primary/20">
        <p className="text-xs font-medium text-foreground mb-1">엑셀 업로드 형식</p>
        <p className="text-xs text-muted-foreground">
          1행: 헤더 (건너뜀) &nbsp;|&nbsp; 2행~: 서비스 | 등급 | 이상(분) | 미만(분) | 기본단가
        </p>
        <p className="text-xs text-muted-foreground/80 mt-0.5">
          서비스: 방문요양, 데이케어, 방문목욕 &nbsp;|&nbsp; 등급: 공통, 1등급~5등급, 인지지원등급
        </p>
      </div>

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-card rounded-xl shadow-xl w-full max-w-sm p-6 border border-border">
            <h3 className="text-sm font-bold text-foreground mb-4">
              {editTarget ? "단가 수정" : "단가 추가"}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">서비스</label>
                <select
                  value={form.service}
                  onChange={(e) => setForm({ ...form, service: e.target.value })}
                  className="settings-select w-full"
                >
                  {LTC_VISIT_SERVICES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">등급</label>
                <select
                  value={form.grade}
                  onChange={(e) => setForm({ ...form, grade: e.target.value })}
                  className="settings-select w-full"
                >
                  {LTC_GRADES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">이상(분)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.minMinutes}
                    onChange={(e) => setForm({ ...form, minMinutes: e.target.value })}
                    className="settings-input w-full"
                    placeholder="예: 180"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">미만(분)</label>
                  <input
                    type="number"
                    min={1}
                    value={form.maxMinutes}
                    onChange={(e) => setForm({ ...form, maxMinutes: e.target.value })}
                    className="settings-input w-full"
                    placeholder="예: 360"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">기본 단가 (원)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.basePrice}
                  onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
                  className="settings-input w-full"
                  placeholder="예: 41820"
                />
              </div>
              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
            <div className="flex gap-2 mt-5">
              <Button variant="secondary" className="flex-1" onClick={() => setModalOpen(false)}>
                취소
              </Button>
              <Button className="flex-1" onClick={handleSave} disabled={saving}>
                {saving ? "저장 중…" : "저장"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
