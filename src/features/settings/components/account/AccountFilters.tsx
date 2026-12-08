// src/features/settings/components/account/AccountFilters.tsx
// 계정 찾기 — 이름·아이디 검색(이름은 초성도) + 역할 필터 칩('전체'와 네 역할).
// AccountList에서 분리(동작 불변, B1 3-E). 거르는 규칙은 useAccountManagement가 맡는다.
"use client";
import { ROLE_LABELS } from "@/constants";
import { SearchField } from "@/features/settings/components/SearchField";
import type { UserRole } from "@/types";
import { ROLES } from "./accountParts";

export function AccountFilters({
  query,
  onQueryChange,
  roleFilter,
  onRoleFilterChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  roleFilter: UserRole | "all";
  onRoleFilterChange: (role: UserRole | "all") => void;
}) {
  return (
    <div className="space-y-2">
      <SearchField
        value={query}
        onChange={onQueryChange}
        placeholder="이름 또는 아이디 검색 (초성도 가능 — 예: ㄱㅅ)"
        label="계정 검색 (이름은 초성 검색 가능)"
      />
      <div className="flex flex-wrap gap-1.5">
        {(["all", ...ROLES] as const).map((r) => {
          const selected = roleFilter === r;
          return (
            <button
              key={r}
              onClick={() => onRoleFilterChange(r)}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                selected
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:border-primary/50"
              }`}
            >
              {r === "all" ? "전체" : ROLE_LABELS[r]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
