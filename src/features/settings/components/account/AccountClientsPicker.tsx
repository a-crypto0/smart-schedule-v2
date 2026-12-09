// src/features/settings/components/account/AccountClientsPicker.tsx
// 계정 수정 창의 '담당 대상자' 체크 목록 — 이름 부분일치 + 초성(자음만 입력하면)으로 좁힌다(담당자 선택기·달력 필터와 같은 규칙).
"use client";
import { useState } from "react";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { SearchField } from "@/features/settings/components/SearchField";
import type { Client } from "@/types";

export function AccountClientsPicker({
  clients,
  assignedIds,
  onToggle,
}: {
  /** 활성 대상자 — null이면 아직 받는 중(창이 열릴 때 구독을 시작한다, A6-056). */
  clients: Client[] | null;
  assignedIds: ReadonlySet<string>;
  onToggle: (clientId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const visibleClients = (clients ?? []).filter((c) => matchesNameQuery(c.name, query));

  return (
    <div>
      <p className="text-xs font-medium text-muted-foreground mb-1.5">
        담당 대상자 ({assignedIds.size}명)
      </p>
      {clients === null ? (
        <p className="text-xs text-muted-foreground" role="status">대상자 목록을 불러오는 중입니다…</p>
      ) : clients.length === 0 ? (
        <p className="text-xs text-muted-foreground">등록된 대상자가 없습니다.</p>
      ) : (
        <>
          <SearchField
            className="relative mb-2"
            value={query}
            onChange={setQuery}
            placeholder="대상자 검색"
            label="대상자 검색"
            clearable={false}
          />
          <div className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
            {visibleClients.map((c) => (
              <label key={c.id} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-muted/50">
                <input
                  type="checkbox"
                  checked={assignedIds.has(c.id)}
                  onChange={() => onToggle(c.id)}
                  className="w-4 h-4 rounded accent-primary"
                />
                <span className="text-sm text-foreground">{c.name}</span>
              </label>
            ))}
            {visibleClients.length === 0 && (
              <p className="px-3 py-3 text-xs text-muted-foreground text-center">검색 결과가 없습니다.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
