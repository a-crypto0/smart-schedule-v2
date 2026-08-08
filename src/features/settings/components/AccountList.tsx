"use client";
import { ROLE_LABELS, formatRoleLabels } from "@/constants";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { CsvErrorList } from "@/components/ui/CsvErrorList";
import { ROLES } from "./account/accountParts";
import { AccountRow } from "./account/AccountRow";
import { EditAccountModal } from "./account/EditAccountModal";
import { ACCOUNT_PAGE_SIZE, useAccountManagement } from "./account/useAccountManagement";

export function AccountList() {
  const {
    accounts,
    clients,
    form,
    adding,
    showAddForm,
    setShowAddForm,
    editTarget,
    setEditTarget,
    query,
    setQuery,
    roleFilter,
    setRoleFilter,
    setVisibleCount,
    showCsv,
    setShowCsv,
    csvPreview,
    setCSVPreview,
    csvErrors,
    setCSVErrors,
    csvImporting,
    resetPasswordState,
    resolvingUid,
    pendingAccounts,
    totalActiveAll,
    activeAccounts,
    inactiveAccounts,
    visibleActive,
    hiddenActiveCount,
    isFiltering,
    handleCSVFileSelect,
    handleCSVImport,
    downloadTemplate,
    handleAdd,
    toggleFormRole,
    handleToggle,
    handleSaveRoles,
    rolesForPending,
    togglePendingRole,
    handleResolveSignup,
    handleResetPasswordClick,
    handleConfirmResetPassword,
    handleCopyPassword,
    handleClosePasswordReset,
    setFormField: set,
  } = useAccountManagement();
  return (
    <div className="space-y-6">
      {/* Header */}
      <SettingsPanelHeader
        title="계정 관리"
        description={`총 ${accounts.length}개 계정 (활성 ${totalActiveAll}명${pendingAccounts.length > 0 ? `, 승인 대기 ${pendingAccounts.length}명` : ""})`}
        actions={
          <Button size="sm" onClick={() => setShowAddForm(!showAddForm)}>
            {showAddForm ? "취소" : "+ 계정 추가"}
          </Button>
        }
      />

      {/* Add Form */}
      {showAddForm && (
        <div className="bg-muted/50 rounded-xl p-4 space-y-4 border border-border">
          <p className="text-sm font-medium text-foreground">새 계정 추가</p>
          <div className="grid grid-cols-2 gap-3">
            <input
              placeholder="이름"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className="settings-input"
            />
            <input
              placeholder="아이디"
              value={form.loginId}
              onChange={(e) => set("loginId", e.target.value)}
              className="settings-input"
            />
            <input
              type="password"
              placeholder="비밀번호 (6자 이상)"
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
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
                    onClick={() => toggleFormRole(r)}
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
          <Button size="sm" onClick={handleAdd} disabled={adding}>
            {adding ? "생성 중..." : "계정 생성"}
          </Button>
        </div>
      )}

      {/* CSV Upload (기본 접힘 — 목록을 먼저 보이게) */}
      <div>
        <button
          onClick={() => setShowCsv((v) => !v)}
          className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          aria-expanded={showCsv}
        >
          <svg className={`w-4 h-4 transition-transform ${showCsv ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
          CSV 일괄 등록
        </button>
      {showCsv && (
      <div className="mt-2 bg-primary/5 rounded-xl p-4 space-y-3 border border-primary/20">
        <div className="flex items-center justify-end">
          <button
            onClick={downloadTemplate}
            className="text-xs text-primary hover:underline font-medium"
          >
            템플릿 다운로드
          </button>
        </div>
        <input
          type="file"
          accept=".csv"
          onChange={handleCSVFileSelect}
          className="settings-input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-primary file:text-primary-foreground file:text-xs file:font-medium file:cursor-pointer"
        />

        {/* Errors */}
        <CsvErrorList errors={csvErrors} fileLabel="계정" />

        {/* Preview */}
        {csvPreview.length > 0 && (
          <div className="bg-card border border-border rounded-lg p-3 max-h-40 overflow-y-auto">
            <p className="text-xs font-medium text-foreground mb-2">{csvPreview.length}개 계정 준비됨:</p>
            <table className="text-xs w-full">
              <thead className="border-b">
                <tr className="text-muted-foreground">
                  <th className="px-2 py-1 text-left">이름</th>
                  <th className="px-2 py-1 text-left">아이디</th>
                  <th className="px-2 py-1 text-left">역할</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.map((a, i) => (
                  <tr key={i} className="border-b border-border/50">
                    <td className="px-2 py-1.5">{a.name}</td>
                    <td className="px-2 py-1.5 text-muted-foreground">{a.loginId}</td>
                    <td className="px-2 py-1.5">{formatRoleLabels(a.roles)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {csvPreview.length > 0 && (
          <div className="flex gap-2">
            <Button size="sm" onClick={handleCSVImport} disabled={csvImporting}>
              {csvImporting ? "등록 중..." : "일괄 등록"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setCSVPreview([]);
                setCSVErrors([]);
                (document.querySelector('input[type="file"]') as HTMLInputElement).value = "";
              }}
            >
              취소
            </Button>
          </div>
        )}
      </div>
      )}
      </div>

      {/* 찾기: 이름·아이디 검색 + 역할 필터 */}
      <div className="space-y-2">
        <div className="relative">
          <svg
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
            fill="none" stroke="currentColor" viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름 또는 아이디 검색"
            aria-label="계정 검색"
            className="settings-input w-full has-leading-icon has-trailing-icon"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="검색어 지우기"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["all", ...ROLES] as const).map((r) => {
            const selected = roleFilter === r;
            return (
              <button
                key={r}
                onClick={() => setRoleFilter(r)}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  selected
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:border-primary/50"
                }`}
              >
                {r === "all" ? "전체" : ROLE_LABELS[r]}
              </button>
            );
          })}
        </div>
      </div>

      {/* 가입 승인 대기 (회원가입 신청) */}
      {pendingAccounts.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">가입 승인 대기 ({pendingAccounts.length})</h4>
          <ul className="divide-y divide-amber-200 rounded-xl border border-amber-300 bg-amber-50/50 overflow-hidden">
            {pendingAccounts.map((a) => (
              <li key={a.uid} className="px-4 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center text-amber-700 font-medium text-sm shrink-0">
                      {a.name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-foreground truncate block">{a.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {a.loginId} · 신청 {new Date(a.createdAt).toLocaleDateString("ko-KR")}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      onClick={() => handleResolveSignup(a, "approve")}
                      disabled={resolvingUid === a.uid}
                    >
                      {resolvingUid === a.uid ? "처리 중..." : "승인"}
                    </Button>
                    <button
                      onClick={() => handleResolveSignup(a, "reject")}
                      disabled={resolvingUid === a.uid}
                      className="text-xs text-destructive/70 hover:text-destructive disabled:opacity-50 transition-colors"
                    >
                      거절
                    </button>
                  </div>
                </div>
                {/* 승인할 역할 — 가입은 지원인력으로 신청되므로 필요 시 여기서 조정 후 승인 */}
                <div className="flex flex-wrap items-center gap-1.5 pl-11">
                  <span className="text-xs text-muted-foreground mr-0.5">승인할 역할:</span>
                  {ROLES.map((r) => {
                    const checked = rolesForPending(a).includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => togglePendingRole(a, r)}
                        disabled={resolvingUid === a.uid}
                        aria-pressed={checked}
                        className={`px-2 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 ${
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
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Active Accounts */}
      <div>
        <h4 className="settings-label mb-2">
          활성 계정 ({activeAccounts.length}{isFiltering ? ` / ${totalActiveAll}` : ""})
        </h4>
        <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
          {visibleActive.map((a) => (
            <AccountRow
              key={a.uid}
              account={a}
              onEdit={() => setEditTarget(a)}
              onResetPassword={() => handleResetPasswordClick(a.uid, a.name)}
              onToggleActive={() => handleToggle(a.uid, a.isActive)}
              onSaveRoles={(roles) => handleSaveRoles(a, roles)}
            />
          ))}
          {activeAccounts.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">
              {isFiltering ? "검색 결과가 없습니다." : "활성 계정이 없습니다."}
            </li>
          )}
        </ul>
        {hiddenActiveCount > 0 && (
          <button
            onClick={() => setVisibleCount((n) => n + ACCOUNT_PAGE_SIZE)}
            className="mt-2 w-full text-sm text-primary hover:text-primary/80 font-medium py-2 rounded-lg border border-border hover:bg-muted transition-colors"
          >
            더 보기 ({hiddenActiveCount}명 더)
          </button>
        )}
      </div>

      {/* Inactive Accounts */}
      {inactiveAccounts.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">비활성 계정 ({inactiveAccounts.length})</h4>
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {inactiveAccounts.map((a) => (
              <AccountRow
                key={a.uid}
                account={a}
                onEdit={() => setEditTarget(a)}
                onResetPassword={() => handleResetPasswordClick(a.uid, a.name)}
                onToggleActive={() => handleToggle(a.uid, a.isActive)}
                onSaveRoles={(roles) => handleSaveRoles(a, roles)}
              />
            ))}
          </ul>
        </div>
      )}

      {/* Edit Account Modal */}
      {editTarget && (
        <EditAccountModal
          account={editTarget}
          clients={clients}
          orgSuggestions={Array.from(new Set(accounts.flatMap((a) => a.organizations ?? []))).sort((a, b) => a.localeCompare(b, "ko"))}
          onClose={() => setEditTarget(null)}
          onResetPassword={() => {
            const target = editTarget;
            setEditTarget(null);
            handleResetPasswordClick(target.uid, target.name);
          }}
        />
      )}

      {/* Password Reset Modal */}
      {resetPasswordState.isOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-card rounded-2xl shadow-xl border border-border p-6 max-w-sm w-full">
            {resetPasswordState.newPassword ? (
              <>
                {/* Success State */}
                <h3 className="text-lg font-semibold text-foreground mb-4">비밀번호 재설정 완료</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  <span className="font-medium text-foreground">{resetPasswordState.selectedName}</span>님의 임시 비밀번호가 생성되었습니다.
                </p>
                <div className="bg-muted rounded-lg p-4 mb-4">
                  <p className="text-xs text-muted-foreground mb-1">임시 비밀번호</p>
                  <div className="flex items-center gap-2">
                    <code className="text-sm font-mono font-bold text-foreground flex-1">
                      {resetPasswordState.newPassword}
                    </code>
                    <button
                      onClick={handleCopyPassword}
                      className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors"
                    >
                      복사
                    </button>
                  </div>
                </div>
                <p className="text-xs text-destructive/70 mb-4">
                  ⚠️ 이 비밀번호를 사용자에게 전달하신 후 창을 닫으세요. 사용자는 다음 로그인 시 비밀번호를 직접 변경해야 합니다.
                </p>
                <button
                  onClick={handleClosePasswordReset}
                  className="w-full px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 transition-colors"
                >
                  닫기
                </button>
              </>
            ) : (
              <>
                {/* Confirmation State */}
                <h3 className="text-lg font-semibold text-foreground mb-4">비밀번호 재설정</h3>
                <p className="text-sm text-muted-foreground mb-6">
                  <span className="font-medium text-foreground">{resetPasswordState.selectedName}</span>님의 비밀번호를 재설정하시겠습니까?
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={handleConfirmResetPassword}
                    disabled={resetPasswordState.isLoading}
                    className="flex-1 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {resetPasswordState.isLoading ? "처리 중..." : "확인"}
                  </button>
                  <button
                    onClick={handleClosePasswordReset}
                    disabled={resetPasswordState.isLoading}
                    className="flex-1 px-4 py-2.5 bg-muted text-foreground rounded-lg text-sm font-semibold hover:bg-muted/80 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    취소
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
