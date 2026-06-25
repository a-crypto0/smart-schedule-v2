// src/app/login/page.tsx
"use client";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { PasswordInput } from "@/components/ui/PasswordInput";

interface FieldErrors {
  loginId?: string;
  password?: string;
  form?: string;
}

export default function LoginPage() {
  const { login, user } = useAuth();
  const router = useRouter();
  const id = useId();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);

  if (user) {
    router.replace(user.mustChangePassword ? "/change-password" : "/dashboard");
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: FieldErrors = {};
    if (!loginId.trim()) next.loginId = "아이디를 입력해주세요.";
    if (!password) next.password = "비밀번호를 입력해주세요.";
    setErrors(next);
    if (next.loginId || next.password) return;

    setLoading(true);
    try {
      await login(loginId, password);
      router.replace("/dashboard");
    } catch {
      setErrors({ form: "아이디 또는 비밀번호가 올바르지 않습니다." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 relative overflow-hidden">
      {/* 장식용 블러 블롭 — 라벤더 배경에 깊이감 */}
      <div className="bg-blob -top-[12%] -left-[12%] w-96 h-96 bg-indigo-300" />
      <div className="bg-blob -bottom-[12%] -right-[12%] w-[28rem] h-[28rem] bg-indigo-400" />

      <div className="w-full max-w-md relative z-10">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/60 shadow-neumorphic mb-4 border border-white/80">
            <svg className="w-8 h-8 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">근무표 관리</h1>
          <p className="text-muted-foreground text-sm mt-1.5">스마트 스케줄 시스템</p>
        </div>

        {/* Login Card */}
        <div className="glass-panel p-8 shadow-glass">
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {errors.form && (
              <p className="rounded-xl bg-destructive/10 text-destructive text-sm px-4 py-3 border border-destructive/20" role="alert">
                {errors.form}
              </p>
            )}
            <div>
              <label htmlFor={`${id}-loginId`} className="form-label">아이디</label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none z-10">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                </span>
                <input
                  id={`${id}-loginId`}
                  type="text"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  className="form-input pl-12"
                  placeholder="아이디를 입력하세요"
                  aria-invalid={errors.loginId ? "true" : undefined}
                  autoFocus
                />
              </div>
              {errors.loginId && <p className="form-error">{errors.loginId}</p>}
            </div>
            <div>
              <label htmlFor={`${id}-password`} className="form-label">비밀번호</label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none z-10">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </span>
                <PasswordInput
                  id={`${id}-password`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-12"
                  placeholder="비밀번호를 입력하세요"
                  aria-invalid={errors.password ? "true" : undefined}
                />
              </div>
              {errors.password && <p className="form-error">{errors.password}</p>}
            </div>
            <button
              type="submit"
              disabled={loading}
              className="neumorphic-btn-primary w-full h-12 rounded-xl text-base font-semibold
                         disabled:opacity-50 disabled:cursor-not-allowed
                         transition-all duration-200 flex items-center justify-center gap-2
                         focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2"
            >
              {loading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  로그인 중...
                </>
              ) : (
                "로그인"
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <div className="mt-6 text-center text-sm text-muted-foreground">
          <p>
            처음 사용하시나요?{" "}
            <a href="/setup" className="text-primary font-semibold hover:underline">
              초기 설정
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
