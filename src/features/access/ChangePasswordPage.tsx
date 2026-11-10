// src/features/access/ChangePasswordPage.tsx
"use client";
import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { changeOwnPassword } from "@/services/settings.service";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { RECENT_LOGIN_REQUIRED_MESSAGE } from "@/domain/access/recentLogin";
import toast from "react-hot-toast";

interface FieldErrors {
  newPassword?: string;
  confirm?: string;
}

/** 다시 로그인해야만 풀리는 거부 — 화면에 '다시 로그인' 단추를 함께 보인다. */
const RELOGIN_CODES = new Set(["recent-login-required", "invalid-token", "missing-token"]);

/** 서버 오류 코드 → 고령 사용자도 따라 할 수 있는 안내. 모르는 코드는 일반 문구(코드를 그대로 보이지 않는다). */
function passwordChangeErrorMessage(code: string): string {
  if (code === "recent-login-required") return RECENT_LOGIN_REQUIRED_MESSAGE;
  if (code === "invalid-token" || code === "missing-token") return "로그인 정보가 만료됐습니다. 로그아웃한 뒤 다시 로그인해 주세요.";
  if (code === "invalid-password") return "비밀번호는 6자 이상 128자 이하로 입력해 주세요.";
  if (code === "rate-limit-exceeded") return "변경 시도가 너무 잦습니다. 잠시 후 다시 시도해 주세요.";
  if (code === "maintenance-mode") return "지금은 점검 중입니다. 잠시 후 다시 시도해 주세요.";
  return "비밀번호를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.";
}

export function ChangePasswordPage() {
  const { user, loading, login, logout, refreshUser } = useAuth();
  const router = useRouter();
  const id = useId();
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  // 서버가 "다시 로그인해야 바꿀 수 있다"고 답한 상태 — 안내와 단추를 폼 위에 띄운다.
  const [reloginMessage, setReloginMessage] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace("/login"); return; }
    // 강제 변경 대상이 아니면 앱으로
    if (!user.mustChangePassword) router.replace("/dashboard");
  }, [user, loading, router]);

  if (loading || !user || !user.mustChangePassword) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const next: FieldErrors = {};
    if (newPassword.length < 6) next.newPassword = "비밀번호는 6자 이상이어야 합니다.";
    if (newPassword !== confirm) next.confirm = "비밀번호가 일치하지 않습니다.";
    setErrors(next);
    if (next.newPassword || next.confirm) return;
    setSaving(true);
    try {
      await changeOwnPassword(newPassword);
      // 서버(Admin SDK)가 비밀번호를 바꾸면 Firebase가 이 세션의 토큰을 폐기한 것으로 본다 — 그대로 두면
      // 관리 화면(토큰 폐기 확인)이 거부되고 1시간 안에 갑자기 로그아웃된다. 새 비밀번호로 바로 다시
      // 로그인해 새 토큰을 받는다(사용자 문서 1건 읽기 — 종전 refreshUser와 같다).
      try {
        await login(user.loginId, newPassword);
      } catch {
        await refreshUser();
      }
      toast.success("비밀번호가 변경됐습니다.");
      router.replace("/dashboard");
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      const message = passwordChangeErrorMessage(code);
      if (RELOGIN_CODES.has(code)) setReloginMessage(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/30 px-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-foreground">비밀번호 변경</h1>
          <p className="text-muted-foreground text-sm mt-2">
            <span className="font-medium text-foreground">{user.name}</span>님, 처음 로그인하셨습니다.<br />
            안전을 위해 임시 비밀번호를 새 비밀번호로 변경해주세요.
          </p>
        </div>

        <div className="bg-card rounded-2xl shadow-lg border border-border p-8">
          {reloginMessage && (
            <div role="alert" className="mb-5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
              <p>{reloginMessage}</p>
              <button
                type="button"
                onClick={() => { void logout(); }}
                className="mt-3 w-full h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
              >
                로그아웃하고 다시 로그인
              </button>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div>
              <label htmlFor={`${id}-new`} className="form-label">새 비밀번호</label>
              <PasswordInput
                id={`${id}-new`}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="6자 이상"
                aria-invalid={errors.newPassword ? "true" : undefined}
                autoFocus
              />
              {errors.newPassword && <p className="form-error">{errors.newPassword}</p>}
            </div>
            <div>
              <label htmlFor={`${id}-confirm`} className="form-label">새 비밀번호 확인</label>
              <PasswordInput
                id={`${id}-confirm`}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="새 비밀번호 다시 입력"
                aria-invalid={errors.confirm ? "true" : undefined}
              />
              {errors.confirm && <p className="form-error">{errors.confirm}</p>}
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full bg-primary text-primary-foreground h-11 rounded-lg text-base font-semibold
                         hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-150"
            >
              {saving ? "변경 중..." : "비밀번호 변경하고 시작하기"}
            </button>
          </form>
        </div>

        <div className="mt-6 text-center">
          <button
            onClick={async () => { await logout(); router.replace("/login"); }}
            className="text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            로그아웃
          </button>
        </div>
      </div>
    </div>
  );
}
