// src/features/access/LoginPage.tsx
"use client";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthProfileLoadError, useAuth } from "@/lib/auth-context";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { AUTH_ICONS, AuthFormError, AuthShell, AuthSubmitButton } from "@/features/access/AuthShell";

interface FieldErrors {
  loginId?: string;
  password?: string;
  form?: string;
}

const DISABLED_MESSAGE = "아직 관리자 승인이 완료되지 않았거나 사용이 중지된 계정입니다. 승인이 완료되면 같은 아이디로 바로 로그인할 수 있습니다. 궁금하시면 센터 관리자에게 문의해주세요.";

function loginErrorMessage(err: unknown): string {
  // 비밀번호는 맞았는데 사용자 문서로 로그인 상태를 확정하지 못했다(A4-001) — 이동하지 않고 이유를 보인다.
  if (err instanceof AuthProfileLoadError) {
    if (err.reason === "inactive") return DISABLED_MESSAGE;
    if (err.reason === "profile-missing") return "계정 정보를 찾을 수 없습니다. 센터 관리자에게 문의해주세요.";
    return "계정 정보를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 로그인해주세요.";
  }
  // 회원가입 승인 전(또는 관리자가 비활성화한) 계정은 Auth가 disabled 상태다.
  const code = (err as { code?: string } | null)?.code;
  if (code === "auth/user-disabled") return DISABLED_MESSAGE;
  return "아이디 또는 비밀번호가 올바르지 않습니다. 아이디는 영문과 숫자로만 되어 있습니다.";
}

export function LoginPage() {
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
    } catch (err) {
      setErrors({ form: loginErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      icon={AUTH_ICONS.clipboard}
      title="근무표 관리"
      subtitle="스마트 스케줄 시스템"
      footer={
        // '초기 설정'(최초 관리자 부트스트랩)은 개발/운영자 전용이라 노출하지 않는다.
        // 일반 사용자는 회원가입으로 진입하고, 부트스트랩이 필요하면 /setup에 직접 접속한다.
        <p>
          계정이 없으신가요?{" "}
          <a href="/signup" className="text-primary font-medium hover:underline">
            회원가입
          </a>
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <AuthFormError message={errors.form} />
        <div>
          <label htmlFor={`${id}-loginId`} className="form-label">아이디</label>
          <input
            id={`${id}-loginId`}
            type="text"
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            className="form-input"
            placeholder="아이디를 입력하세요"
            aria-invalid={errors.loginId ? "true" : undefined}
            autoFocus
          />
          {errors.loginId && <p className="form-error">{errors.loginId}</p>}
        </div>
        <div>
          <label htmlFor={`${id}-password`} className="form-label">비밀번호</label>
          <PasswordInput
            id={`${id}-password`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="비밀번호를 입력하세요"
            aria-invalid={errors.password ? "true" : undefined}
          />
          {errors.password && <p className="form-error">{errors.password}</p>}
        </div>
        <AuthSubmitButton busy={loading} label="로그인" busyLabel="로그인 중..." />
      </form>
    </AuthShell>
  );
}
