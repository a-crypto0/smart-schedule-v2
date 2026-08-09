// src/features/settings/components/account/AccountRow.tsx
// AccountList에서 분리한 계정 목록 한 행(역할 인라인 편집·수정·비번초기화·활성 토글). 동작 불변.
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { getUserRoles } from "@/domain/access/roles";
import { ROLE_LABELS } from "@/constants";
import { ActiveSwitch, ROLE_BADGES, ROLES } from "./accountParts";
import type { AppUser, UserRole } from "@/types";

/**
 * 계정 목록 한 행 — 활성/비활성 목록이 공유한다.
 * 역할 배지를 클릭하면 인라인 역할 편집이 열리고, 우측에 수정(연필)·비밀번호
 * 초기화(열쇠) 아이콘과 활성 스위치가 있다.
 */
export function AccountRow({
  account,
  onEdit,
  onResetPassword,
  onToggleActive,
  onSaveRoles,
}: {
  account: AppUser;
  onEdit: () => void;
  onResetPassword: () => void;
  onToggleActive: () => void;
  onSaveRoles: (roles: UserRole[]) => Promise<boolean>;
}) {
  const [editingRoles, setEditingRoles] = useState(false);
  const [roleDraft, setRoleDraft] = useState<UserRole[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);

  const openRoleEditor = () => {
    setRoleDraft(getUserRoles(account));
    setEditingRoles(true);
  };

  const toggleDraftRole = (role: UserRole) =>
    setRoleDraft((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));

  const handleSaveRoles = async () => {
    setSavingRoles(true);
    try {
      if (await onSaveRoles(roleDraft)) setEditingRoles(false);
    } finally {
      setSavingRoles(false);
    }
  };

  return (
    <li
      className={`px-4 py-3 transition-colors ${
        account.isActive ? "bg-card hover:bg-muted/30" : "bg-muted/30"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className={`flex items-center gap-3 min-w-0 ${account.isActive ? "" : "opacity-60"}`}>
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center font-medium text-sm shrink-0 ${
              account.isActive ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
            }`}
          >
            {account.name.charAt(0)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={onEdit}
                className={`text-sm font-medium text-foreground truncate hover:text-primary hover:underline ${
                  account.isActive ? "" : "line-through"
                }`}
                title="계정 수정"
              >
                {account.name}
              </button>
              {getUserRoles(account).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={openRoleEditor}
                  title="역할 수정"
                  className={`text-xs px-1.5 py-0.5 rounded border font-medium transition-shadow hover:ring-2 hover:ring-primary/30 ${ROLE_BADGES[r]}`}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted-foreground">{account.loginId}</span>
            {account.organizations && account.organizations.length > 0 && (
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                {account.organizations.map((org) => (
                  <span
                    key={org}
                    className="text-[11px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200 font-medium"
                  >
                    {org}
                  </span>
                ))}
              </div>
            )}
            {account.memo && (
              <p className="mt-0.5 text-[11px] text-amber-700 truncate max-w-[18rem]" title={account.memo}>
                📝 {account.memo}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onEdit}
            aria-label="계정 수정"
            title="계정 수정"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-secondary transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
          </button>
          <button
            onClick={onResetPassword}
            aria-label="비밀번호 초기화"
            title="비밀번호 초기화"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-primary hover:bg-secondary transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
            </svg>
          </button>
          <ActiveSwitch checked={account.isActive} onToggle={onToggleActive} />
        </div>
      </div>

      {/* 인라인 역할 편집 — 역할 배지 클릭으로 열림 */}
      {editingRoles && (
        <div className="mt-2 pl-11 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground mr-0.5">역할:</span>
          {ROLES.map((r) => {
            const checked = roleDraft.includes(r);
            return (
              <button
                key={r}
                type="button"
                onClick={() => toggleDraftRole(r)}
                disabled={savingRoles}
                aria-pressed={checked}
                className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
                  checked
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            );
          })}
          <Button size="sm" onClick={handleSaveRoles} disabled={savingRoles}>
            {savingRoles ? "저장 중..." : "저장"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setEditingRoles(false)} disabled={savingRoles}>
            취소
          </Button>
        </div>
      )}
    </li>
  );
}
