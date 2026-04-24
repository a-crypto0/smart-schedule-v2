"use client";
import { useEffect, useState } from "react";
import { deleteField } from "firebase/firestore";
import { subscribeClients, saveClient, deleteClient } from "@/services/settings.service";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { SERVICES, SERVICE_COLORS } from "@/constants";
import toast from "react-hot-toast";
import type { Client } from "@/types";

function ServiceLimitModal({
  client,
  onClose,
}: {
  client: Client;
  onClose: () => void;
}) {
  const [limits, setLimits] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    SERVICES.forEach((s) => {
      init[s] = client.serviceLimits?.[s] !== undefined ? String(client.serviceLimits[s]) : "";
    });
    return init;
  });
  const [voucherType, setVoucherType] = useState<"복지부" | "서울시" | "지역구" | "">(
    client.활동지원VoucherType ?? "",
  );
  const [careCoachAnnual, setCareCoachAnnual] = useState<string>(
    client.돌봄코치AnnualLimit !== undefined ? String(client.돌봄코치AnnualLimit) : "",
  );

  const handleSave = async () => {
    const serviceLimits: Record<string, number> = {};
    for (const s of SERVICES) {
      const v = limits[s].trim();
      if (v === "") continue;
      const n = Number(v);
      if (isNaN(n) || n < 0) { toast.error(`${s}: 올바른 시간을 입력해주세요.`); return; }
      serviceLimits[s] = n;
    }
    const annualV = careCoachAnnual.trim();
    let annualN: number | undefined = undefined;
    if (annualV !== "") {
      annualN = Number(annualV);
      if (isNaN(annualN) || annualN < 0) { toast.error("돌봄코치 연간 한도: 올바른 시간을 입력해주세요."); return; }
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const updates: Record<string, any> = { serviceLimits };
      updates["활동지원VoucherType"] = voucherType || deleteField();
      updates["돌봄코치AnnualLimit"] = annualN !== undefined ? annualN : deleteField();
      await saveClient(updates as Partial<Client>, client.id);
      toast.success("한도가 저장됐습니다.");
      onClose();
    } catch {
      toast.error("저장 중 오류 발생");
    }
  };

  const hasActivitiesLimit = limits["활동지원"].trim() !== "";
  const hasCareCoachLimit = limits["돌봄코치"].trim() !== "";

  return (
    <Modal isOpen onClose={onClose} title={`${client.name} — 서비스별 월 한도`}>
      <div className="space-y-2">
        <p className="text-xs text-gray-500 mb-3">비워두면 해당 서비스는 한도 없이 표시됩니다.</p>
        {SERVICES.map((s) => (
          <div key={s}>
            <div className="flex items-center gap-3">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: SERVICE_COLORS[s] ?? "#6B7280" }}
              />
              <span className="text-sm text-gray-700 flex-1">{s}</span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="0"
                  value={limits[s]}
                  onChange={(e) => setLimits((l) => ({ ...l, [s]: e.target.value }))}
                  placeholder="—"
                  className="border rounded px-2 py-1 text-sm w-20 text-right"
                />
                <span className="text-xs text-gray-400">h</span>
              </div>
            </div>
            {s === "활동지원" && hasActivitiesLimit && (
              <div className="ml-5 mt-1.5 flex items-center gap-3">
                <span className="text-xs text-gray-500">바우처:</span>
                {(["복지부", "서울시", "지역구"] as const).map((t) => (
                  <label key={t} className="flex items-center gap-1 text-xs text-gray-600 cursor-pointer">
                    <input
                      type="radio"
                      name="voucherType"
                      value={t}
                      checked={voucherType === t}
                      onChange={() => setVoucherType(t)}
                    />
                    {t}
                  </label>
                ))}
                {voucherType && (
                  <button onClick={() => setVoucherType("")} className="text-xs text-gray-400 hover:text-gray-600">초기화</button>
                )}
              </div>
            )}
            {s === "돌봄코치" && hasCareCoachLimit && (
              <div className="ml-5 mt-1.5 flex items-center gap-2">
                <span className="text-xs text-gray-500">연간 풀:</span>
                <input
                  type="number"
                  min="0"
                  value={careCoachAnnual}
                  onChange={(e) => setCareCoachAnnual(e.target.value)}
                  placeholder="240"
                  className="border rounded px-2 py-1 text-xs w-20 text-right"
                />
                <span className="text-xs text-gray-400">h</span>
              </div>
            )}
          </div>
        ))}
        <div className="flex justify-end gap-2 pt-3 border-t mt-3">
          <Button variant="secondary" size="sm" onClick={onClose}>취소</Button>
          <Button size="sm" onClick={handleSave}>저장</Button>
        </div>
      </div>
    </Modal>
  );
}

export function ClientList() {
  const [clients, setClients] = useState<Client[]>([]);
  const [newName, setNewName] = useState("");
  const [limitTarget, setLimitTarget] = useState<Client | null>(null);

  useEffect(() => subscribeClients(setClients), []);

  const handleAdd = async () => {
    if (!newName.trim()) return;
    try {
      await saveClient({ name: newName.trim(), assignedStaffIds: [], isActive: true });
      setNewName("");
      toast.success("대상자가 추가됐습니다.");
    } catch {
      toast.error("추가 중 오류 발생");
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`"${name}"을(를) 비활성화하시겠습니까?`)) return;
    try {
      await deleteClient(id);
      toast.success("비활성화됐습니다.");
    } catch {
      toast.error("오류가 발생했습니다.");
    }
  };

  return (
    <div>
      <h3 className="text-sm font-semibold text-gray-700 mb-3">대상자 관리</h3>
      <div className="flex gap-2 mb-4">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAdd()}
          placeholder="대상자 이름"
          className="border rounded px-2 py-1.5 text-sm flex-1"
        />
        <Button size="sm" onClick={handleAdd}>추가</Button>
      </div>
      <ul className="divide-y border rounded-lg overflow-hidden">
        {clients.map((c) => {
          const limitCount = Object.keys(c.serviceLimits ?? {}).length;
          return (
            <li key={c.id} className="flex items-center justify-between px-3 py-2 bg-white hover:bg-gray-50 gap-2">
              <span className="text-sm flex-1">{c.name}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setLimitTarget(c)}
                  className="text-xs text-gray-400 hover:text-blue-600 border border-dashed border-gray-300 rounded px-1.5 py-0.5"
                >
                  {limitCount > 0 ? `한도 ${limitCount}건` : "한도 설정"}
                </button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDelete(c.id, c.name)}
                  className="text-red-400 hover:text-red-600"
                >
                  삭제
                </Button>
              </div>
            </li>
          );
        })}
        {clients.length === 0 && (
          <li className="px-3 py-4 text-sm text-gray-400 text-center">등록된 대상자가 없습니다.</li>
        )}
      </ul>

      {limitTarget && (
        <ServiceLimitModal client={limitTarget} onClose={() => setLimitTarget(null)} />
      )}
    </div>
  );
}
