// src/features/dashboard/components/PendingApprovalsCard.tsx
// 관리자 대시보드 알림 — 가입 승인 대기자가 있으면 카드로 노출한다.
// 지원인력·계정 화면을 열어야만 발견되던 사각지대를 해소한다. 대기 0명이면 아무것도 렌더하지 않는다.
// 대기 문서는 앞 몇 명 + 인원 수만 읽는다(`subscribePendingApprovalSummary`, A6-022).
"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { settingsHref } from "@/features/settings/navigation";
import { useAuth } from "@/lib/auth-context";
import { subscribePendingApprovalSummary, type PendingApprovalSummary } from "@/services/settings.service";

export function PendingApprovalsCard() {
  const { user, isAdmin } = useAuth();
  const [summary, setSummary] = useState<PendingApprovalSummary>({ count: 0, preview: [] });
  const admin = !!user && isAdmin();

  useEffect(() => {
    if (!admin) return;
    return subscribePendingApprovalSummary(setSummary);
  }, [admin]);

  if (!admin) return null;
  const { count, preview } = summary;
  if (count === 0) return null;

  const names = preview.map((u) => u.name).join(", ");

  return (
    <Link
      href={settingsHref("accounts")}
      className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 hover:border-amber-400 transition-colors"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="shrink-0 w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold">
          {count}
        </span>
        <div className="min-w-0">
          <p className="text-base font-semibold text-amber-900">가입 승인 대기 {count}명</p>
          <p className="text-sm text-amber-700 truncate">
            {names}
            {count > preview.length ? ` 외 ${count - preview.length}명` : ""} — 승인 전에는 로그인할 수 없습니다.
          </p>
        </div>
      </div>
      <span className="shrink-0 text-sm font-medium text-amber-700 underline underline-offset-2">승인하기 →</span>
    </Link>
  );
}
