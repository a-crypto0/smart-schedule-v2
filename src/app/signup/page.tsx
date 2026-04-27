// src/app/signup/page.tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { createAccount } from "@/services/settings.service";
import toast from "react-hot-toast";

export default function SignupPage() {
  const { login, user } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [termsAgree, setTermsAgree] = useState(false);
  const [loading, setLoading] = useState(false);

  if (user) {
    router.replace("/dashboard");
    return null;
  }

  const validateForm = (): string | null => {
    if (!name.trim()) return "이름을 입력하세요";
    if (!loginId.trim()) return "아이디를 입력하세요";
    if (loginId.length < 3) return "아이디는 3글자 이상이어야 합니다";
    if (!password) return "비밀번호를 입력하세요";
    if (password.length < 6) return "비밀번호는 6글자 이상이어야 합니다";
    if (password !== passwordConfirm) return "비밀번호가 일치하지 않습니다";
    if (!termsAgree) return "약관에 동의해야 가입할 수 있습니다";
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const validationError = validateForm();
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setLoading(true);
    try {
      // Create account with role="worker"
      await createAccount(loginId, password, name, "worker");

      // Auto-login
      await login(loginId, password);

      toast.success("회원가입이 완료되었습니다!");
      router.replace("/dashboard");
    } catch (error) {
      if (error instanceof Error) {
        if (error.message.includes("already exists")) {
          toast.error("이미 사용 중인 아이디입니다");
        } else {
          toast.error("가입 중 오류가 발생했습니다");
          console.error("Signup error:", error);
        }
      } else {
        toast.error("가입 중 오류가 발생했습니다");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary shadow-lg mb-4">
            <svg className="w-8 h-8 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-foreground">회원가입</h1>
          <p className="text-muted-foreground text-sm mt-1">지원인력 계정 생성</p>
        </div>

        {/* Signup Card */}
        <div className="bg-card rounded-2xl shadow-lg border border-border p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Name */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">이름 *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full border border-border rounded-lg px-4 py-2.5 text-sm bg-background text-foreground
                           placeholder:text-muted-foreground
                           focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary
                           transition-all duration-150"
                placeholder="이름을 입력하세요"
                autoFocus
              />
            </div>

            {/* Login ID */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">아이디 *</label>
              <input
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                className="w-full border border-border rounded-lg px-4 py-2.5 text-sm bg-background text-foreground
                           placeholder:text-muted-foreground
                           focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary
                           transition-all duration-150"
                placeholder="아이디를 입력하세요"
              />
              <p className="text-xs text-muted-foreground mt-1">3글자 이상의 영문, 숫자, 언더스코어</p>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">비밀번호 *</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full border border-border rounded-lg px-4 py-2.5 text-sm bg-background text-foreground
                           placeholder:text-muted-foreground
                           focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary
                           transition-all duration-150"
                placeholder="비밀번호를 입력하세요"
              />
              <p className="text-xs text-muted-foreground mt-1">6글자 이상</p>
            </div>

            {/* Password Confirm */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">비밀번호 확인 *</label>
              <input
                type="password"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                className="w-full border border-border rounded-lg px-4 py-2.5 text-sm bg-background text-foreground
                           placeholder:text-muted-foreground
                           focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary
                           transition-all duration-150"
                placeholder="비밀번호를 다시 입력하세요"
              />
            </div>

            {/* Terms Agreement */}
            <div className="border-t border-border pt-5">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={termsAgree}
                  onChange={(e) => setTermsAgree(e.target.checked)}
                  className="w-5 h-5 rounded border border-border mt-0.5 accent-primary cursor-pointer"
                />
                <div className="flex-1">
                  <p className="text-sm text-foreground">
                    <a
                      href="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary font-medium hover:underline"
                    >
                      약관 및 개인정보 보호 정책
                    </a>
                    에 동의합니다 *
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">필수항목입니다</p>
                </div>
              </label>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg text-sm font-semibold
                         hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed
                         shadow-sm hover:shadow-md
                         transition-all duration-150 flex items-center justify-center gap-2 mt-6"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  가입 중...
                </>
              ) : (
                "회원가입"
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <p className="mt-6 text-center text-sm text-muted-foreground">
          이미 계정이 있으신가요?{" "}
          <a href="/login" className="text-primary font-medium hover:underline">
            로그인
          </a>
        </p>
      </div>
    </div>
  );
}
