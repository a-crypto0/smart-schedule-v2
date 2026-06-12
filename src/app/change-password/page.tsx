// src/app/change-password/page.tsx
"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { changeOwnPassword } from "@/services/settings.service";
import toast from "react-hot-toast";

export default function ChangePasswordPage() {
  const { user, loading, logout, refreshUser } = useAuth();
  const router = useRouter();
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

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
    if (newPassword.length < 6) {
      toast.error("비밀번호는 6자 이상이어야 합니다.");
      return;
    }
    if (newPassword !== confirm) {
      toast.error("비밀번호가 일치하지 않습니다.");
      return;
    }
    setSaving(true);
    try {
      await changeOwnPassword(newPassword);
      await refreshUser();
      toast.success("비밀번호가 변경됐습니다.");
      router.replace("/dashboard");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "변경에 실패했습니다.");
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
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">새 비밀번호</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full border border-border rounded-lg px-4 py-2.5 text-sm bg-background text-foreground
                           placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                placeholder="6자 이상"
                autoFocus
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-2">새 비밀번호 확인</label>
              <input
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full border border-border rounded-lg px-4 py-2.5 text-sm bg-background text-foreground
                           placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                placeholder="새 비밀번호 다시 입력"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full bg-primary text-primary-foreground py-2.5 rounded-lg text-sm font-semibold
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
