"use client";
import { useEffect, useState } from "react";
import { subscribeClients, saveClient, deleteClient } from "@/services/settings.service";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import type { Client } from "@/types";

export function ClientList() {
  const [clients, setClients] = useState<Client[]>([]);
  const [newName, setNewName] = useState("");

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
        {clients.map((c) => (
          <li key={c.id} className="flex items-center justify-between px-3 py-2 bg-white hover:bg-gray-50">
            <span className="text-sm">{c.name}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => handleDelete(c.id, c.name)}
              className="text-red-400 hover:text-red-600"
            >
              삭제
            </Button>
          </li>
        ))}
        {clients.length === 0 && (
          <li className="px-3 py-4 text-sm text-gray-400 text-center">등록된 대상자가 없습니다.</li>
        )}
      </ul>
    </div>
  );
}
