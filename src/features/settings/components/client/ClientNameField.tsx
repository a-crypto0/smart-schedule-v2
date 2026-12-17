// src/features/settings/components/client/ClientNameField.tsx
// 대상자 편집기의 이름 줄(관리자) — '수정'을 눌러야 입력칸이 열리고(실수 방지), 아래 저장 줄과 따로 이 자리에서 저장한다.
// 펼친 동안 줄 단추는 '취소'다 — 다른 줄의 '완료'와 달리 접으면 입력을 버린다.
"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { saveClient } from "@/services/client.service";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import { EDITOR_INPUT } from "@/features/settings/components/client/limitInputs";
import { SummaryRow, SummaryText } from "@/features/settings/components/client/SummaryRow";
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

  const toggle = () => {
    if (editing) setName(client.name);
    setEditing(!editing);
  };

  return (
    <SummaryRow label="이름" summary={<SummaryText parts={[client.name]} />} open={editing} onToggle={toggle} openLabel="취소">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleRename()}
          autoFocus
          aria-label="대상자 이름"
          className={`${EDITOR_INPUT} w-48 px-2.5`}
        />
        <Button size="sm" onClick={handleRename} disabled={saving}>{saving ? "저장 중..." : "이름 저장"}</Button>
      </div>
      <p className="text-xs text-muted-foreground">이름은 아래 저장 단추와 따로, 여기서 바로 저장됩니다.</p>
    </SummaryRow>
  );
}
