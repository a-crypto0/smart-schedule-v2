"use client";
import { useEffect, useState, useRef } from "react";
import * as XLSX from "xlsx";
import { LTC_RATE_SERVICES, LTC_GRADES } from "@/constants";
import { subscribeUnitPricesByYear, saveUnitPrice, deleteUnitPrice } from "@/services/unit-price.service";
import type { UnitPrice } from "@/types";

interface FormData {
  service: string;
  grade: string;
  minMinutes: string;
  maxMinutes: string;
  basePrice: string;
}

const EMPTY_FORM: FormData = {
  service: LTC_RATE_SERVICES[0],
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

  async function handleExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1 }) as unknown[][];

      const errors: string[] = [];
      const items: Omit<UnitPrice, "id" | "createdAt" | "updatedAt">[] = [];

      for (let i = 1; i < rows.length; i++) {
        const row = rows[i] as unknown[];
        if (!row || row.length < 5) continue;
        const [svc, grade, minM, maxM, bpRaw] = row;
        const service = String(svc ?? "").trim();
        const gradeStr = String(grade ?? "").trim();
        const minMinutes = Number(minM);
        const maxMinutes = Number(maxM);
        const basePrice = Number(String(bpRaw ?? "").replace(/,/g, ""));

        if (!LTC_RATE_SERVICES.includes(service as typeof LTC_RATE_SERVICES[number])) {
          errors.push(`행 ${i + 1}: 서비스 "${service}"는 지원하지 않습니다.`);
          continue;
        }
        if (!LTC_GRADES.includes(gradeStr as typeof LTC_GRADES[number])) {
          errors.push(`행 ${i + 1}: 등급 "${gradeStr}"이 올바르지 않습니다.`);
          continue;
        }
        if (isNaN(minMinutes) || isNaN(maxMinutes) || isNaN(basePrice) || minMinutes >= maxMinutes || basePrice <= 0) {
          errors.push(`행 ${i + 1}: 분 수 또는 단가가 올바르지 않습니다.`);
          continue;
        }
        items.push({ year, service, grade: gradeStr, minMinutes, maxMinutes, basePrice });
      }

      if (errors.length > 0) {
        alert(`일부 행에 오류가 있습니다:\n${errors.join("\n")}`);
      }
      if (items.length === 0) {
        alert("가져올 유효한 데이터가 없습니다.");
        return;
      }
      for (const item of items) {
        await saveUnitPrice(item);
      }
      alert(`${items.length}건 업로드 완료`);
    } catch {
      alert("엑셀 파일을 읽는 중 오류가 발생했습니다.");
    }
  }

  const grouped = LTC_RATE_SERVICES.map((svc) => ({
    service: svc,
    rows: prices.filter((p) => p.service === svc),
  })).filter((g) => g.rows.length > 0 || true);

  return (
    <div>
      {/* Header */}
      <div className="flex items-start justify-between mb-2">
        <div>
          <h2 className="text-base font-bold text-gray-800">단가표 관리</h2>
          <p className="text-xs text-gray-500 mt-0.5">매년 변경되는 급여 단가를 관리합니다</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setYear((y) => y - 1)}
              className="px-2 py-1 text-gray-500 hover:text-gray-700 text-sm"
            >
              ◄
            </button>
            <span className="text-sm font-semibold text-gray-700 w-16 text-center">{year}년</span>
            <button
              onClick={() => setYear((y) => y + 1)}
              className="px-2 py-1 text-gray-500 hover:text-gray-700 text-sm"
            >
              ►
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={handleExcelUpload}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-3 py-1.5 text-xs border border-gray-300 rounded-md text-gray-600 hover:bg-gray-50"
          >
            <span>📊</span> 엑셀 업로드
          </button>
          <button
            onClick={openAdd}
            className="flex items-center gap-1 px-3 py-1.5 text-xs bg-blue-600 text-white rounded-md hover:bg-blue-700"
          >
            + 단가 추가
          </button>
        </div>
      </div>

      {/* Service sections */}
      <div className="space-y-4 mt-4">
        {grouped.map(({ service, rows }) => (
          <div key={service} className="rounded-lg border bg-white overflow-hidden">
            <div className="px-4 py-2 bg-gray-50 border-b">
              <span className="text-sm font-semibold text-gray-700">
                {service}
                <span className="ml-2 text-xs text-gray-400 font-normal">{rows.length}개 구간</span>
              </span>
            </div>
            {rows.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-4">등록된 단가가 없습니다.</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-gray-50/50">
                    <th className="px-4 py-2 text-left font-medium text-gray-500">등급</th>
                    <th className="px-4 py-2 text-right font-medium text-gray-500">이상(분)</th>
                    <th className="px-4 py-2 text-right font-medium text-gray-500">미만(분)</th>
                    <th className="px-4 py-2 text-right font-medium text-gray-700">기본 단가</th>
                    <th className="px-4 py-2 w-16" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="border-b last:border-0 hover:bg-gray-50/50">
                      <td className="px-4 py-2 text-gray-700">{p.grade}</td>
                      <td className="px-4 py-2 text-right text-orange-500">{p.minMinutes}분</td>
                      <td className="px-4 py-2 text-right text-orange-500">{p.maxMinutes}분</td>
                      <td className="px-4 py-2 text-right font-semibold text-gray-800">
                        {p.basePrice.toLocaleString()}원
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => openEdit(p)}
                            className="text-gray-400 hover:text-blue-500"
                            title="수정"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => handleDelete(p)}
                            className="text-gray-400 hover:text-red-500"
                            title="삭제"
                          >
                            🗑️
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
          <p className="text-sm text-gray-400 text-center py-8">
            {year}년 단가 데이터가 없습니다. + 단가 추가 또는 엑셀 업로드로 등록하세요.
          </p>
        )}
      </div>

      {/* Excel format guide */}
      <div className="mt-4 p-3 bg-blue-50 rounded-lg border border-blue-100">
        <p className="text-xs font-medium text-blue-700 mb-1">엑셀 업로드 형식</p>
        <p className="text-xs text-blue-600">
          1행: 헤더 (건너뜀) &nbsp;|&nbsp; 2행~: 서비스 | 등급 | 이상(분) | 미만(분) | 기본단가
        </p>
        <p className="text-xs text-blue-500 mt-0.5">
          서비스: 방문요양, 데이케어, 방문목욕 &nbsp;|&nbsp; 등급: 공통, 1등급~5등급, 인지지원등급
        </p>
      </div>

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h3 className="text-sm font-bold text-gray-800 mb-4">
              {editTarget ? "단가 수정" : "단가 추가"}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-gray-600 mb-1">서비스</label>
                <select
                  value={form.service}
                  onChange={(e) => setForm({ ...form, service: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {LTC_RATE_SERVICES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-gray-600 mb-1">등급</label>
                <select
                  value={form.grade}
                  onChange={(e) => setForm({ ...form, grade: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {LTC_GRADES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-gray-600 mb-1">이상(분)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.minMinutes}
                    onChange={(e) => setForm({ ...form, minMinutes: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="예: 180"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-600 mb-1">미만(분)</label>
                  <input
                    type="number"
                    min={1}
                    value={form.maxMinutes}
                    onChange={(e) => setForm({ ...form, maxMinutes: e.target.value })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="예: 360"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-gray-600 mb-1">기본 단가 (원)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={form.basePrice}
                  onChange={(e) => setForm({ ...form, basePrice: e.target.value })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="예: 41820"
                />
              </div>
              {error && <p className="text-xs text-red-500">{error}</p>}
            </div>
            <div className="flex gap-2 mt-5">
              <button
                onClick={() => setModalOpen(false)}
                className="flex-1 py-2 text-sm border rounded-lg text-gray-600 hover:bg-gray-50"
              >
                취소
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex-1 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? "저장 중…" : "저장"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
