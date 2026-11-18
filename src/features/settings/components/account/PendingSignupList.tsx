// src/features/settings/components/account/PendingSignupList.tsx
// 가입 승인 대기(회원가입 신청) 목록 — 신청자마다 승인·거절과 승인할 역할 고르기.
// AccountList에서 분리(동작 불변, B1 3-E). 처리 중인 신청은 단추를 모두 잠근다. 대기가 없으면 그리지 않는다.
"use client";
import { ROLE_LABELS } from "@/constants";
import { Button } from "@/components/ui/Button";
import type { AppUser, UserRole } from "@/types";
import { ROLES } from "./accountParts";

export function PendingSignupList({
  accounts,
  resolvingUid,
  rolesFor,
  onToggleRole,
  onResolve,
}: {
  accounts: AppUser[];
  resolvingUid: string | null;
  /** 승인할 역할 — 고친 적이 없으면 신청한 역할. */
  rolesFor: (account: AppUser) => UserRole[];
  onToggleRole: (account: AppUser, role: UserRole) => void;
  onResolve: (account: AppUser, action: "approve" | "reject") => void;
}) {
  if (accounts.length === 0) return null;
  return (
    <div>
      <h4 className="settings-label mb-2">가입 승인 대기 ({accounts.length})</h4>
      <ul className="divide-y divide-amber-200 rounded-xl border border-amber-300 bg-amber-50/50 overflow-hidden">
        {accounts.map((a) => (
          <li key={a.uid} className="px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 font-medium text-sm shrink-0">
                  {a.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-medium text-foreground truncate block">{a.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.loginId} · 신청 {new Date(a.createdAt).toLocaleDateString("ko-KR")}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  onClick={() => onResolve(a, "approve")}
                  disabled={resolvingUid === a.uid}
                >
                  {resolvingUid === a.uid ? "처리 중..." : "승인"}
                </Button>
                <button
                  onClick={() => onResolve(a, "reject")}
                  disabled={resolvingUid === a.uid}
                  className="text-xs text-destructive/70 hover:text-destructive disabled:opacity-50 transition-colors"
                >
                  거절
                </button>
              </div>
            </div>
            {/* 승인할 역할 — 가입은 지원인력으로 신청되므로 필요 시 여기서 조정 후 승인 */}
            <div className="flex flex-wrap items-center gap-1.5 pl-11">
              <span className="text-xs text-muted-foreground mr-0.5">승인할 역할:</span>
              {ROLES.map((r) => {
                const checked = rolesFor(a).includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onToggleRole(a, r)}
                    disabled={resolvingUid === a.uid}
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
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
