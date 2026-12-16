// src/features/settings/components/client/ClientNameField.tsx
// 대상자 편집기의 이름 칸(관리자) — '수정'을 눌러야 입력칸이 열리고(실수 방지), 한도 저장과 따로 저장한다.
"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { saveClient } from "@/services/client.service";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import type { Client } from "@/types";

export function ClientNameField({ client }: { client: Client }) {
  const [name, setName] = useState(client.name);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleRename = async () => {
    const trimmed = name.trim();
    if (!trimmed) { toast.error("이름을 입력해주세요."); return; }
    if (trimmed === client.name) { setEditing(false); return; }
    setSaving(true);
    try {
      await saveClient({ name: trimmed }, client.id);
      toast.success("이름이 변경됐습니다.");
      setEditing(false);
    } catch (e) {
      toast.error(apiErrorText(e, "이름을 바꾸지 못했습니다."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <p className="mb-1 flex h-6 items-center text-xs text-muted-foreground">이름</p>
      {editing ? (
        <div className="flex items-center gap-2">
          <div className="w-48">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRename()}
              autoFocus
              aria-label="대상자 이름"
              className="settings-input"
            />
          </div>
          <Button size="sm" onClick={handleRename} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
          <Button size="sm" variant="secondary" onClick={() => { setName(client.name); setEditing(false); }}>취소</Button>
        </div>
      ) : (
        <div className="flex h-9 items-center gap-2">
          <span className="text-sm font-medium text-foreground">{client.name}</span>
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-primary hover:underline">수정</button>
        </div>
      )}
    </div>
  );
}
