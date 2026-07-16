// src/components/dashboard/PendingApprovalsCard.tsx
// 관리자 대시보드 알림 — 가입 승인 대기자가 있으면 카드로 노출한다.
// 설정→계정 탭을 열어야만 발견되던 사각지대를 해소한다. 대기 0명이면 아무것도 렌더하지 않는다.
"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { subscribeAllUsers } from "@/services/settings.service";
import type { AppUser } from "@/types";

export function PendingApprovalsCard() {
  const { user, isAdmin } = useAuth();
  const [users, setUsers] = useState<AppUser[]>([]);
  const admin = !!user && isAdmin();

  useEffect(() => {
    if (!admin) return;
    return subscribeAllUsers(setUsers);
  }, [admin]);

  if (!admin) return null;
  const pending = users.filter((u) => u.approvalStatus === "pending");
  if (pending.length === 0) return null;

  const names = pending.slice(0, 3).map((u) => u.name).join(", ");

  return (
    <Link
      href="/settings"
      onClick={() => {
        try { localStorage.setItem("settingsTab", "accounts"); } catch { /* storage 불가 환경 무시 */ }
      }}
      className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 hover:border-amber-400 transition-colors"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="shrink-0 w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold">
          {pending.length}
        </span>
        <div className="min-w-0">
          <p className="text-base font-semibold text-amber-900">가입 승인 대기 {pending.length}명</p>
          <p className="text-sm text-amber-700 truncate">
            {names}
            {pending.length > 3 ? ` 외 ${pending.length - 3}명` : ""} — 승인 전에는 로그인할 수 없습니다.
          </p>
        </div>
      </div>
      <span className="shrink-0 text-sm font-medium text-amber-700 underline underline-offset-2">승인하기 →</span>
    </Link>
  );
}
