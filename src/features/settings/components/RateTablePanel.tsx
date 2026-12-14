// src/features/settings/components/RateTablePanel.tsx
// 장기요양 단가표 — 연도별 구간 목록. 편집 동작은 `useRateTableEditor`(지난 달이 있는 해를 바꾸면 먼저 묻는다 — 설계 D6-02).
"use client";
import { useEffect, useState } from "react";
import { LTC_VISIT_SERVICES } from "@/domain/service/serviceRegistry";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { subscribeUnitPricesByYear } from "@/services/unit-price.service";
import type { UnitPrice } from "@/types";
import { LTC_RATE_GRADES } from "@/domain/service/voucherPricing";
import { unitPriceChangeNotice } from "@/features/settings/components/pastMonthsNotice";
import { useRateTableEditor } from "@/features/settings/components/useRateTableEditor";

export function RateTablePanel() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [prices, setPrices] = useState<UnitPrice[]>([]);
  useEffect(() => {
    const unsub = subscribeUnitPricesByYear(year, setPrices);
    return unsub;
  }, [year]);
  const {
    modalOpen, setModalOpen, editTarget, form, setForm, saving, error, uploadErrors, setUploadErrors, fileInputRef,
    openAdd, openEdit, handleSave, handleDelete, copyingPrevYear, handleCopyPreviousYear, handleExcelUpload,
  } = useRateTableEditor(year, prices);
  const pastNotice = unitPriceChangeNotice(year);

  const grouped = LTC_VISIT_SERVICES.map((svc) => ({
    service: svc,
    rows: prices.filter((p) => p.service === svc),
  }));

  return (
    <div className="space-y-4">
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

      {pastNotice && (
        <p role="note" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">
          ⚠️ {pastNotice}
        </p>
      )}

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

      <div className="mt-4 p-3 bg-primary/5 rounded-lg border border-primary/20">
        <p className="text-xs font-medium text-foreground mb-1">엑셀 업로드 형식</p>
        <p className="text-xs text-muted-foreground">
          1행: 헤더 (건너뜀) &nbsp;|&nbsp; 2행~: 서비스 | 등급 | 이상(분) | 미만(분) | 기본단가
        </p>
        <p className="text-xs text-muted-foreground/80 mt-0.5">
          서비스: 방문요양, 데이케어, 방문목욕 &nbsp;|&nbsp; 등급: 공통, 1등급~5등급, 인지지원등급
        </p>
      </div>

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
                  {LTC_RATE_GRADES.map((g) => (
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
