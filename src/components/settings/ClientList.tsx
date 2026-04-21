"use client";
import { useEffect, useState } from "react";
import { subscribeClients, saveClient, deleteClient } from "@/services/settings.service";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import type { Client } from "@/types";

export function ClientList() {
  const [clients, setClients] = useState<Client[]>([]);
  const [newName, setNewName] = useState("");
  const [editingLimit, setEditingLimit] = useState<string | null>(null);
  const [limitInput, setLimitInput] = useState("");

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

  const startEditLimit = (c: Client) => {
    setEditingLimit(c.id);
    setLimitInput(c.monthlyLimitHours !== undefined ? String(c.monthlyLimitHours) : "");
  };

  const saveLimit = async (id: string) => {
    const val = limitInput.trim();
    const hours = val === "" ? undefined : Number(val);
    if (val !== "" && (isNaN(hours!) || hours! < 0)) {
      toast.error("올바른 시간을 입력해주세요.");
      return;
    }
    try {
      await saveClient({ monthlyLimitHours: hours }, id);
      toast.success("한도가 저장됐습니다.");
    } catch {
      toast.error("저장 중 오류 발생");
    }
    setEditingLimit(null);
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
        {clients.map((c) => (
          <li key={c.id} className="flex items-center justify-between px-3 py-2 bg-white hover:bg-gray-50 gap-2">
            <span className="text-sm flex-1">{c.name}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {editingLimit === c.id ? (
                <>
                  <input
                    type="number"
                    min="0"
                    value={limitInput}
                    onChange={(e) => setLimitInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") saveLimit(c.id); if (e.key === "Escape") setEditingLimit(null); }}
                    placeholder="시간"
                    className="border rounded px-1.5 py-0.5 text-xs w-16"
                    autoFocus
                  />
                  <Button size="sm" onClick={() => saveLimit(c.id)}>저장</Button>
                  <button onClick={() => setEditingLimit(null)} className="text-xs text-gray-400 hover:text-gray-600">취소</button>
                </>
              ) : (
                <button
                  onClick={() => startEditLimit(c)}
                  className="text-xs text-gray-400 hover:text-blue-600 border border-dashed border-gray-300 rounded px-1.5 py-0.5"
                >
                  {c.monthlyLimitHours !== undefined ? `${c.monthlyLimitHours}h 한도` : "한도 설정"}
                </button>
              )}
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
        ))}
        {clients.length === 0 && (
          <li className="px-3 py-4 text-sm text-gray-400 text-center">등록된 대상자가 없습니다.</li>
        )}
      </ul>
    </div>
  );
}
