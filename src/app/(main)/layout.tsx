// src/app/(main)/layout.tsx
"use client";
import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, logout, isAdmin, isStaff } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [user, loading, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-gray-400 text-sm">로딩 중...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-white border-b px-4 py-3 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-6">
          <span className="font-semibold text-gray-800">근무표</span>
          <nav className="flex gap-4">
            <Link
              href="/dashboard"
              className={`text-sm ${pathname === "/dashboard" ? "text-blue-600 font-medium" : "text-gray-600 hover:text-gray-900"}`}
            >
              홈
            </Link>
            <Link
              href="/calendar"
              className={`text-sm ${pathname === "/calendar" ? "text-blue-600 font-medium" : "text-gray-600 hover:text-gray-900"}`}
            >
              달력
            </Link>
            {(isAdmin() || isStaff()) && (
              <Link
                href="/settings"
                className={`text-sm ${pathname === "/settings" ? "text-blue-600 font-medium" : "text-gray-600 hover:text-gray-900"}`}
              >
                설정
              </Link>
            )}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">{user.name}</span>
          <button onClick={logout} className="text-sm text-gray-400 hover:text-gray-600">로그아웃</button>
        </div>
      </header>
      <main className="flex-1 overflow-auto">{children}</main>
    </div>
  );
}
