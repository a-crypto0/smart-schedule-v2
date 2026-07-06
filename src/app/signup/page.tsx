// src/app/signup/page.tsx
"use client";
import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { requestSignup } from "@/services/signup.service";
import { SIGNUP_ALLOWED_ROLES, LOGIN_ID_PATTERN, PASSWORD_MIN_LENGTH } from "@/utils/signup";
import { ROLE_LABELS } from "@/constants";
import type { UserRole } from "@/types";

interface FieldErrors {
  name?: string;
  loginId?: string;
  password?: string;
  passwordConfirm?: string;
  roles?: string;
  form?: string;
}

const SERVER_ERROR_LABELS: Record<string, string> = {
  "login-id-taken": "이미 사용 중인 아이디입니다.",
  "invalid-login-id": "아이디는 영문+숫자 3~20자여야 합니다.",
  "invalid-password": `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`,
  "invalid-name": "이름을 올바르게 입력해주세요.",
  "invalid-roles": "역할을 1개 이상 선택해주세요.",
  "admin-role-forbidden": "관리자 역할로는 가입할 수 없습니다.",
  "rate-limit-exceeded": "요청이 너무 많습니다. 잠시 후 다시 시도해주세요.",
};

export default function SignupPage() {
  const { user } = useAuth();
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [roles, setRoles] = useState<UserRole[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  if (user) {
    router.replace("/dashboard");
    return null;
  }

  const toggleRole = (role: UserRole) =>
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: FieldErrors = {};
    if (!name.trim()) next.name = "이름을 입력해주세요.";
    if (!LOGIN_ID_PATTERN.test(loginId.trim())) next.loginId = "영문+숫자 3~20자로 입력해주세요.";
    if (password.length < PASSWORD_MIN_LENGTH) next.password = `${PASSWORD_MIN_LENGTH}자 이상 입력해주세요.`;
    if (password !== passwordConfirm) next.passwordConfirm = "비밀번호가 일치하지 않습니다.";
    if (roles.length === 0) next.roles = "역할을 1개 이상 선택해주세요.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setLoading(true);
    try {
      await requestSignup({ loginId: loginId.trim(), password, name: name.trim(), roles });
      setSubmitted(true);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setErrors({ form: SERVER_ERROR_LABELS[code] ?? "가입 신청 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요." });
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-muted/30 px-4">
        <div className="w-full max-w-sm">
          <div className="bg-card rounded-2xl shadow-lg border border-border p-8 text-center">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-emerald-100 mb-4">
              <svg className="w-7 h-7 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h1 className="text-xl font-bold text-foreground mb-2">가입 신청 완료</h1>
            <p className="text-sm text-muted-foreground mb-6">
              관리자가 승인하면 로그인할 수 있습니다.
              <br />
              승인 여부는 센터 관리자에게 문의해주세요.
            </p>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center h-11 rounded-lg bg-primary text-primary-foreground text-base font-semibold hover:bg-primary/90 transition-colors"
            >
              로그인 화면으로
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 px-4 py-8">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary shadow-lg mb-4">
            <svg className="w-8 h-8 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-foreground">회원가입</h1>
          <p className="text-muted-foreground text-sm mt-1">가입 신청 후 관리자 승인이 필요합니다</p>
        </div>

        {/* Signup Card */}
        <div className="bg-card rounded-2xl shadow-lg border border-border p-8">
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {errors.form && (
              <p className="rounded-lg bg-destructive/10 text-destructive text-sm px-3 py-2.5" role="alert">
                {errors.form}
              </p>
            )}
            <div>
              <label htmlFor={`${id}-name`} className="form-label">이름</label>
              <input
                id={`${id}-name`}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="form-input"
                placeholder="실명을 입력하세요"
                aria-invalid={errors.name ? "true" : undefined}
                autoFocus
              />
              {errors.name && <p className="form-error">{errors.name}</p>}
            </div>
            <div>
              <label htmlFor={`${id}-loginId`} className="form-label">아이디</label>
              <input
                id={`${id}-loginId`}
                type="text"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                className="form-input"
                placeholder="영문+숫자 3~20자"
                autoCapitalize="none"
                autoComplete="username"
                aria-invalid={errors.loginId ? "true" : undefined}
              />
              {errors.loginId && <p className="form-error">{errors.loginId}</p>}
            </div>
            <div>
              <label htmlFor={`${id}-password`} className="form-label">비밀번호</label>
              <PasswordInput
                id={`${id}-password`}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={`${PASSWORD_MIN_LENGTH}자 이상`}
                aria-invalid={errors.password ? "true" : undefined}
              />
              {errors.password && <p className="form-error">{errors.password}</p>}
            </div>
            <div>
              <label htmlFor={`${id}-passwordConfirm`} className="form-label">비밀번호 확인</label>
              <PasswordInput
                id={`${id}-passwordConfirm`}
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                placeholder="비밀번호를 다시 입력하세요"
                aria-invalid={errors.passwordConfirm ? "true" : undefined}
              />
              {errors.passwordConfirm && <p className="form-error">{errors.passwordConfirm}</p>}
            </div>
            <div>
              <p className="form-label">역할 (여러 개 선택 가능 — 겸직 지원)</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="역할 선택">
                {SIGNUP_ALLOWED_ROLES.map((role) => {
                  const checked = roles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole(role)}
                      aria-pressed={checked}
                      className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${
                        checked
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-muted-foreground border-border hover:border-primary/50"
                      }`}
                    >
                      {ROLE_LABELS[role]}
                    </button>
                  );
                })}
              </div>
              {errors.roles && <p className="form-error">{errors.roles}</p>}
            </div>
            <p className="text-xs text-muted-foreground">
              가입 신청 시{" "}
              <Link href="/terms" className="text-primary hover:underline">
                이용약관 및 개인정보 처리방침
              </Link>
              에 동의하는 것으로 간주됩니다.
            </p>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-primary-foreground h-11 rounded-lg text-base font-semibold
                         hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed
                         shadow-sm hover:shadow-md
                         transition-all duration-150 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <div className="w-5 h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  신청 중...
                </>
              ) : (
                "가입 신청"
              )}
            </button>
          </form>
        </div>

        {/* Footer */}
        <div className="mt-6 text-center text-sm text-muted-foreground">
          <p>
            이미 계정이 있으신가요?{" "}
            <Link href="/login" className="text-primary font-medium hover:underline">
              로그인
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
