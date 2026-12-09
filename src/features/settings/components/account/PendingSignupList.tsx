// src/features/settings/components/account/PendingSignupList.tsx
// 가입 승인 대기(회원가입 신청) 목록 — 신청자마다 승인·거절과 승인할 역할 고르기.
// AccountList에서 분리(동작 불변, B1 3-E). 처리 중인 신청은 단추를 모두 잠근다. 대기가 없으면 그리지 않는다.
// 승인 전 확인(B5-015): 신청서에는 이름·아이디·신청 시각만 있다 — 신청 시각(날짜·시각)과, 이름이 같은 다른 계정이 있으면 그 아이디를
// 함께 보인다(실제 인력 이름으로 신청해 아이디를 먼저 잡는 경우를 알아보게).
"use client";
import { Button } from "@/components/ui/Button";
import type { AppUser, UserRole } from "@/types";
import { formatAuditTimestamp } from "@/features/settings/components/auditLogView";
import { isPendingSignup, sameNameAccounts } from "./accountParts";
import { ALL_ROLES, ROLE_TABLE } from "@/domain/access/roles";

/** 같은 이름 계정의 상태 — 승인 대기·사용 중지·사용 중. */
function accountState(account: AppUser): string {
  if (account.approvalStatus === "pending") return "승인 대기";
  return account.isActive ? "사용 중" : "사용 중지";
}

export function PendingSignupList({
  accounts,
  resolvingUid,
  rolesFor,
  onToggleRole,
  onResolve,
}: {
  /** 전체 계정 — 승인 대기만 그리고, 나머지는 같은 이름 계정을 찾는 데 쓴다. */
  accounts: AppUser[];
  resolvingUid: string | null;
  /** 승인할 역할 — 고친 적이 없으면 신청한 역할. */
  rolesFor: (account: AppUser) => UserRole[];
  onToggleRole: (account: AppUser, role: UserRole) => void;
  onResolve: (account: AppUser, action: "approve" | "reject") => void;
}) {
  const pending = accounts.filter(isPendingSignup);
  if (pending.length === 0) return null;
  return (
    <div>
      <h4 className="settings-label mb-1">가입 승인 대기 ({pending.length})</h4>
      <p className="text-xs text-muted-foreground mb-2">신청서에는 이름과 아이디만 있습니다. 본인이 맞는지 확인한 뒤 승인하세요.</p>
      <ul className="divide-y divide-amber-200 rounded-xl border border-amber-300 bg-amber-50/50 overflow-hidden">
        {pending.map((a) => (
          <li key={a.uid} className="px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 font-medium text-sm shrink-0">
                  {a.name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-medium text-foreground truncate block">{a.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {a.loginId} · 신청 {formatAuditTimestamp(a.createdAt)}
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
            {sameNameAccounts(accounts, a).length > 0 && (
              <p role="note" className="pl-11 text-xs text-amber-800">
                같은 이름의 계정이 있습니다 — {sameNameAccounts(accounts, a).map((other) => `${other.loginId}(${accountState(other)})`).join(", ")}.
                같은 사람인지 확인하세요.
              </p>
            )}
            {/* 승인할 역할 — 가입은 지원인력으로 신청되므로 필요 시 여기서 조정 후 승인 */}
            <div className="flex flex-wrap items-center gap-1.5 pl-11">
              <span className="text-xs text-muted-foreground mr-0.5">승인할 역할:</span>
              {ALL_ROLES.map((r) => {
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
                    {ROLE_TABLE[r].label}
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
