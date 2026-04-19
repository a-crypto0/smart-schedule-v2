"use client";
import { useEffect, useState } from "react";
import { subscribeAllUsers, createAccount, toggleUserActive } from "@/services/settings.service";
import { ROLE_LABELS } from "@/constants";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import type { AppUser, UserRole } from "@/types";

const ROLES: UserRole[] = ["admin", "staff", "houseCoach", "worker"];

export function AccountList() {
  const [accounts, setAccounts] = useState<AppUser[]>([]);
  const [form, setForm] = useState({ name: "", loginId: "", password: "", role: "worker" as UserRole });
  const [adding, setAdding] = useState(false);

  useEffect(() => subscribeAllUsers(setAccounts), []);

  const handleAdd = async () => {
    if (!form.name || !form.loginId || !form.password) {
      toast.error("이름, 아이디, 비밀번호를 모두 입력해주세요.");
      return;
    }
    setAdding(true);
    try {
      await createAccount(form.loginId, form.password, form.name, form.role);
      setForm({ name: "", loginId: "", password: "", role: "worker" });
      toast.success("계정이 생성됐습니다.");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "오류 발생");
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (uid: string, currentActive: boolean) => {
    try {
      await toggleUserActive(uid, !currentActive);
      toast.success(!currentActive ? "활성화됐습니다." : "비활성화됐습니다.");
    } catch {
      toast.error("변경 중 오류가 발생했습니다.");
    }
  };

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div>
      <h3 className="text-sm font-semibold text-gray-700 mb-3">계정 관리</h3>

      <div className="border rounded-xl p-4 mb-4 bg-gray-50 space-y-2">
        <p className="text-xs font-medium text-gray-500 mb-2">새 계정 추가</p>
        <div className="grid grid-cols-2 gap-2">
          <input
            placeholder="이름"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            className="border rounded px-2 py-1.5 text-sm"
          />
          <input
            placeholder="아이디"
            value={form.loginId}
            onChange={(e) => set("loginId", e.target.value)}
            className="border rounded px-2 py-1.5 text-sm"
          />
          <input
            type="password"
            placeholder="비밀번호 (6자 이상)"
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            className="border rounded px-2 py-1.5 text-sm"
          />
          <select
            value={form.role}
            onChange={(e) => set("role", e.target.value)}
            className="border rounded px-2 py-1.5 text-sm"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </div>
        <Button size="sm" onClick={handleAdd} disabled={adding}>
          {adding ? "생성 중..." : "계정 추가"}
        </Button>
      </div>

      <ul className="divide-y border rounded-lg overflow-hidden">
        {accounts.map((a) => (
          <li key={a.uid} className="flex items-center justify-between px-3 py-2 bg-white gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`text-sm font-medium truncate ${!a.isActive ? "text-gray-400 line-through" : ""}`}>
                {a.name}
              </span>
              <span className="text-xs text-gray-400 shrink-0">({a.loginId})</span>
              <span className="text-xs bg-gray-100 rounded px-1.5 py-0.5 shrink-0">
                {ROLE_LABELS[a.role]}
              </span>
            </div>
            <button
              onClick={() => handleToggle(a.uid, a.isActive)}
              className={`text-xs shrink-0 ${a.isActive ? "text-red-400 hover:text-red-600" : "text-green-500 hover:text-green-700"}`}
            >
              {a.isActive ? "비활성화" : "활성화"}
            </button>
          </li>
        ))}
        {accounts.length === 0 && (
          <li className="px-3 py-4 text-sm text-gray-400 text-center">계정이 없습니다.</li>
        )}
      </ul>
    </div>
  );
}
