// src/features/access/ChangePasswordPage.tsx
"use client";
import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { changeOwnPassword } from "@/services/account.service";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { AuthField, AuthShell, AuthSubmitButton } from "@/features/access/AuthShell";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/domain/access/signup";
import { RECENT_LOGIN_REQUIRED_MESSAGE } from "@/domain/access/recentLogin";
import toast from "react-hot-toast";

interface FieldErrors {
  newPassword?: string;
  confirm?: string;
}

/** 다시 로그인해야만 풀리는 거부 — 화면에 '다시 로그인' 단추를 함께 보인다. */
const RELOGIN_CODES = new Set(["recent-login-required", "invalid-token", "missing-token"]);

/**
 * 비밀번호는 바뀌었는데 임시 표시 끄기·변경 이력을 쓰지 못한 응답(E69, 서버 `account/password.ts`).
 * 새 비밀번호로 다시 로그인하고, 임시 표시가 남았으면 이 화면이 그대로 남아 한 번 더 바꾸게 된다.
 */
const PASSWORD_CHANGED_RECORD_FAILED = "password-changed-record-failed";
const PASSWORD_CHANGED_RECORD_FAILED_MESSAGE =
  "비밀번호는 바뀌었습니다 — 이제부터 새 비밀번호로 로그인하세요. 기록이 늦어 한 번 더 바꾸라고 나올 수 있습니다.";

/** 서버 오류 코드 → 고령 사용자도 따라 할 수 있는 안내. 모르는 코드는 일반 문구(코드를 그대로 보이지 않는다). */
function passwordChangeErrorMessage(code: string): string {
  if (code === "recent-login-required") return RECENT_LOGIN_REQUIRED_MESSAGE;
  if (code === "invalid-token" || code === "missing-token") return "로그인 정보가 만료됐습니다. 로그아웃한 뒤 다시 로그인해 주세요.";
  if (code === "invalid-password") return `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상 ${PASSWORD_MAX_LENGTH}자 이하로 입력해 주세요.`;
  if (code === "rate-limit-exceeded") return "변경 시도가 너무 잦습니다. 잠시 후 다시 시도해 주세요.";
  if (code === "maintenance-mode") return "지금은 점검 중입니다. 잠시 후 다시 시도해 주세요.";
  return "비밀번호를 바꾸지 못했습니다. 잠시 후 다시 시도해 주세요.";
}

type ChangeOutcome = { kind: "changed" } | { kind: "changed-unrecorded" } | { kind: "failed"; code: string };

/**
 * 서버에 바꾸고 새 비밀번호로 다시 로그인한다. 서버(Admin SDK)가 비밀번호를 바꾸면 Firebase가 이 세션의 토큰을
 * 폐기한 것으로 본다 — 그대로 두면 관리 화면(토큰 폐기 확인)이 거부되고 1시간 안에 갑자기 로그아웃된다.
 * 기록만 실패한 응답(E69)도 비밀번호는 바뀌었으므로 다시 로그인한다.
 */
async function submitPasswordChange(newPassword: string, signIn: () => Promise<unknown>): Promise<ChangeOutcome> {
  try {
    await changeOwnPassword(newPassword);
    await signIn();
    return { kind: "changed" };
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (code !== PASSWORD_CHANGED_RECORD_FAILED) return { kind: "failed", code };
    await signIn().catch(() => {});
    return { kind: "changed-unrecorded" };
  }
}

/** 폼 위 안내 — 바뀌었지만 기록이 늦은 상태(E69), 다시 로그인해야 바꿀 수 있는 상태(단추와 함께). */
function PasswordChangeNotices({ changedNotice, reloginMessage, onRelogin }: {
  changedNotice: string | null;
  reloginMessage: string | null;
  onRelogin: () => void;
}) {
  return (
    <>
      {changedNotice && (
        <p role="status" className="mb-5 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-foreground">
          {changedNotice}
        </p>
      )}
      {reloginMessage && (
        <div role="alert" className="mb-5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
          <p>{reloginMessage}</p>
          <button
            type="button"
            onClick={onRelogin}
            className="mt-3 w-full h-10 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
          >
            로그아웃하고 다시 로그인
          </button>
        </div>
      )}
    </>
  );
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
  const [changedNotice, setChangedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace("/login"); return; }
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
    if (newPassword.length < PASSWORD_MIN_LENGTH) next.newPassword = `비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`;
    if (newPassword !== confirm) next.confirm = "비밀번호가 일치하지 않습니다.";
    setErrors(next);
    if (next.newPassword || next.confirm) return;
    setSaving(true);
    // 다시 로그인이 실패하면 사용자 문서만 다시 읽는다(1건 읽기 — 종전 refreshUser와 같다).
    const outcome = await submitPasswordChange(newPassword, () => login(user.loginId, newPassword).catch(() => refreshUser()));
    setSaving(false);
    if (outcome.kind === "changed") {
      toast.success("비밀번호가 변경됐습니다.");
      router.replace("/dashboard");
    } else if (outcome.kind === "changed-unrecorded") {
      // 임시 표시가 꺼졌으면 위 effect가 앱으로 보내고, 남았으면 이 화면에서 한 번 더 바꾼다.
      setNewPassword("");
      setConfirm("");
      setChangedNotice(PASSWORD_CHANGED_RECORD_FAILED_MESSAGE);
      toast.success(PASSWORD_CHANGED_RECORD_FAILED_MESSAGE, { duration: 8000 });
    } else {
      const message = passwordChangeErrorMessage(outcome.code);
      if (RELOGIN_CODES.has(outcome.code)) setReloginMessage(message);
      toast.error(message);
    }
  };

  return (
    <AuthShell
      title="비밀번호 변경"
      subtitle={
        <>
          <span className="font-medium text-foreground">{user.name}</span>님, 처음 로그인하셨습니다.<br />
          안전을 위해 임시 비밀번호를 새 비밀번호로 변경해주세요.
        </>
      }
      footer={
        <button
          onClick={async () => { await logout(); router.replace("/login"); }}
          className="text-sm text-muted-foreground hover:text-foreground hover:underline"
        >
          로그아웃
        </button>
      }
    >
      <PasswordChangeNotices changedNotice={changedNotice} reloginMessage={reloginMessage} onRelogin={() => { void logout(); }} />
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <AuthField inputId={`${id}-new`} label="새 비밀번호" error={errors.newPassword}>
          <PasswordInput
            id={`${id}-new`}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder={`${PASSWORD_MIN_LENGTH}자 이상`}
            aria-invalid={errors.newPassword ? "true" : undefined}
            autoFocus
          />
        </AuthField>
        <AuthField inputId={`${id}-confirm`} label="새 비밀번호 확인" error={errors.confirm}>
          <PasswordInput
            id={`${id}-confirm`}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="새 비밀번호 다시 입력"
            aria-invalid={errors.confirm ? "true" : undefined}
          />
        </AuthField>
        <AuthSubmitButton busy={saving} label="비밀번호 변경하고 시작하기" busyLabel="변경 중..." />
      </form>
    </AuthShell>
  );
}
