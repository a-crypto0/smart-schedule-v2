// src/features/settings/components/AccountCheckCard.tsx — 관리 › 데이터 '계정 점검'(설계 D9-04 · 실행 목록 E67)
// 로그인 계정(Firebase Auth)과 앱 계정 정보(사용자 문서)가 어긋난 사람을 찾아 무엇이 문제이고 어디서 고치는지 알린다.
// 누를 때만 부른다 — 사용자 문서 전부와 Auth 목록을 읽기 때문이다(≈사용자 수만큼 읽기).
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { AccountConsistencyIssue } from "@/domain/admin/accountConsistency";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import { checkAccountConsistency } from "@/services/account.service";

const ISSUE_TEXT: Record<AccountConsistencyIssue["kind"], { problem: string; fix: string }> = {
  "missing-firestore": {
    problem: "로그인 계정만 있고 앱 계정 정보가 없습니다 — 로그인해도 앱을 쓸 수 없습니다.",
    fix: "운영자가 Firebase 콘솔 › Authentication에서 이 로그인 계정을 지운 뒤, 관리 › 계정에서 다시 만드세요.",
  },
  "missing-auth": {
    problem: "앱 계정 정보만 있고 로그인 계정이 없습니다 — 이 사람은 로그인할 수 없습니다.",
    fix: "관리 › 계정에서 이 계정을 사용 중지하고, 계속 일할 사람이면 새 계정을 만드세요.",
  },
  "active-mismatch": {
    problem: "로그인 허용 여부와 계정 목록의 '사용' 표시가 다릅니다.",
    fix: "관리 › 계정에서 이 사람의 사용 스위치를 껐다가 원하는 상태로 다시 누르세요 — 두 곳이 함께 맞춰집니다.",
  },
  "name-mismatch": {
    problem: "로그인 계정의 이름이 앱 이름과 다릅니다(화면에는 앱 이름이 보입니다).",
    fix: "관리 › 계정에서 이 사람을 열어 그대로 저장하세요 — 로그인 계정의 이름이 앱 이름으로 맞춰집니다.",
  },
};

type CheckResult = { consistent: boolean; issues: AccountConsistencyIssue[] };

export function AccountCheckCard() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runCheck = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await checkAccountConsistency());
    } catch (caught) {
      setResult(null);
      setError(apiErrorText(caught, "계정을 점검하지 못했습니다. 잠시 후 다시 눌러 주세요."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-card border border-border rounded-xl p-5 space-y-4" aria-labelledby="account-check-title">
      <div>
        <h4 id="account-check-title" className="text-sm font-semibold text-foreground">계정 점검</h4>
        <p className="text-sm text-muted-foreground mt-1">
          로그인 계정과 앱 계정 정보가 서로 맞는지 봅니다. 로그인이 안 된다는 사람이 있거나, 계정을 지우고 만든 일이 많았을 때 눌러 보세요.
          누를 때마다 모든 계정을 읽습니다.
        </p>
      </div>
      <Button variant="secondary" size="sm" onClick={() => void runCheck()} disabled={busy}>
        {busy ? "점검하는 중…" : result ? "다시 점검" : "계정 점검"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (result.consistent ? (
        <p role="status" className="text-sm text-foreground">모든 계정이 맞습니다.</p>
      ) : (
        <div role="status" className="space-y-2">
          <p className="text-sm font-semibold text-foreground">어긋난 곳 {result.issues.length}건</p>
          <ul className="space-y-2">
            {result.issues.map((issue) => (
              <li key={`${issue.kind}-${issue.uid}`} className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                <p className="font-semibold text-foreground">
                  {issue.name ?? "이름 없는 계정"}
                  {issue.kind === "name-mismatch" && issue.authName && (
                    <span className="font-normal text-muted-foreground"> (로그인 계정 이름: {issue.authName})</span>
                  )}
                </p>
                <p className="text-foreground">{ISSUE_TEXT[issue.kind].problem}</p>
                <p className="text-muted-foreground">고치는 곳: {ISSUE_TEXT[issue.kind].fix}</p>
                <p className="text-xs text-muted-foreground">계정 번호 {issue.uid}</p>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
