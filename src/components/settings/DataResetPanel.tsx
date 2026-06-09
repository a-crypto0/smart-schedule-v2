"use client";
import { useState } from "react";
import { auth } from "@/lib/firebase";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";

export function DataResetPanel() {
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    if (!confirm("모든 데이터(근무, 일정, 대상자, 주거코치 근무)가 영구 삭제됩니다.\n\n정말 초기화하시겠습니까?")) return;
    if (!confirm("마지막 확인: 되돌릴 수 없습니다. 계속하시겠습니까?")) return;

    setLoading(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("missing-token");
      const response = await fetch("/api/admin/data-reset", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "data-reset-failed");
      }
      toast.success("모든 데이터가 초기화됐습니다.");
    } catch {
      toast.error("초기화 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h3 className="text-lg font-semibold text-foreground">데이터 관리</h3>
        <p className="text-sm text-muted-foreground mt-0.5">
          시스템 데이터를 초기화하거나 백업합니다
        </p>
      </div>

      {/* Warning Card */}
      <div className="bg-destructive/5 border border-destructive/20 rounded-xl p-5">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5 text-destructive" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <div className="flex-1">
            <h4 className="text-sm font-semibold text-destructive mb-1">데이터 초기화</h4>
            <p className="text-sm text-destructive/80 mb-4">
              다음 운영 데이터가 영구적으로 삭제됩니다:
            </p>
            <ul className="text-sm text-destructive/70 space-y-1 mb-4">
              <li className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                모든 근무 일정
              </li>
              <li className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                모든 일정(Todo)
              </li>
              <li className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                모든 대상자 정보
              </li>
              <li className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                모든 주거코치 근무
              </li>
              <li className="flex items-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                반복 패턴, 공휴일, 단가표, 근무 저장 잠금
              </li>
            </ul>
            <div className="flex items-center gap-3 pt-2 border-t border-destructive/20">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                계정(사용자)은 삭제되지 않습니다
              </div>
            </div>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-destructive/20">
          <Button variant="danger" size="sm" onClick={handleReset} disabled={loading}>
            {loading ? (
              <span className="flex items-center gap-1.5">
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                초기화 중...
              </span>
            ) : (
              <span className="flex items-center gap-1.5">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
                전체 데이터 초기화
              </span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
