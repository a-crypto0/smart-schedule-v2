// src/features/settings/components/account/AddAccountForm.tsx
// 계정 관리의 '새 계정 추가' 폼 — 이름·아이디·임시 비밀번호와 역할(여러 개, 기본 지원인력).
// AccountList에서 분리(동작 불변, B1 3-E). 값과 검증·생성은 useAccountManagement가 맡고 여기서는 그리기만 한다.
"use client";
import { ROLE_LABELS } from "@/constants";
import { Button } from "@/components/ui/Button";
import type { UserRole } from "@/types";
import { ROLES } from "./accountParts";

export interface AddAccountFormValues {
  name: string;
  loginId: string;
  password: string;
  roles: UserRole[];
}

export function AddAccountForm({
  form,
  adding,
  onField,
  onToggleRole,
  onSubmit,
}: {
  form: AddAccountFormValues;
  adding: boolean;
  onField: (key: "name" | "loginId" | "password", value: string) => void;
  onToggleRole: (role: UserRole) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="bg-muted/50 rounded-xl p-4 space-y-4 border border-border">
      <p className="text-sm font-medium text-foreground">새 계정 추가</p>
      <div className="grid grid-cols-2 gap-3">
        <input
          placeholder="이름"
          value={form.name}
          onChange={(e) => onField("name", e.target.value)}
          className="settings-input"
        />
        <input
          placeholder="아이디"
          value={form.loginId}
          onChange={(e) => onField("loginId", e.target.value)}
          className="settings-input"
        />
        <input
          type="password"
          placeholder="비밀번호 (6자 이상)"
          value={form.password}
          onChange={(e) => onField("password", e.target.value)}
          className="settings-input"
        />
      </div>
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-1.5">역할 (여러 개 선택 가능 — 예: 주거코치 + 지원인력 겸직)</p>
        <div className="flex flex-wrap gap-2">
          {ROLES.map((r) => {
            const checked = form.roles.includes(r);
            return (
              <button
                key={r}
                type="button"
                onClick={() => onToggleRole(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  checked
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {ROLE_LABELS[r]}
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        입력한 비밀번호는 <span className="font-medium text-foreground">임시 비밀번호</span>입니다. 사용자가 첫 로그인 시 직접 변경합니다.
      </p>
      <Button size="sm" onClick={onSubmit} disabled={adding}>
        {adding ? "생성 중..." : "계정 생성"}
      </Button>
    </div>
  );
}
