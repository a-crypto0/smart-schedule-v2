// src/features/settings/components/AccountList.tsx
"use client";
// 계정 관리 화면 — 머리줄(요약·계정 추가), 새 계정 폼, CSV 일괄 등록, 찾기, 가입 승인 대기, 활성·비활성 목록, 수정·비밀번호 재설정 창.
// 상태·동작은 useAccountManagement(사용 중지·역할 바꾸기의 확인은 useAccountChanges), 구역은 account/ 아래 컴포넌트가 그리고 이 파일은 엮기만 한다(B1 3-E).
import { ACCOUNT_CSV_HELP } from "@/domain/access/accountCsv";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { CsvImportSection } from "@/features/settings/components/CsvImportSection";
import type { AppUser } from "@/types";
import { AccountFilters } from "./account/AccountFilters";
import { AccountRow } from "./account/AccountRow";
import { AddAccountForm } from "./account/AddAccountForm";
import { EditAccountModal } from "./account/EditAccountModal";
import { PendingSignupList } from "./account/PendingSignupList";
import { ResetPasswordDialog } from "./account/ResetPasswordDialog";
import { useAccountManagement } from "./account/useAccountManagement";
import { useAccountChanges } from "./account/useAccountChanges";
import { formatRoleLabels } from "@/domain/access/roles";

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
    page,
    pageCount,
    setPage,
    csvPreview,
    setCSVPreview,
    csvErrors,
    setCSVErrors,
    csvImporting,
    csvInputRef,
    resetPasswordState,
    resolvingUid,
    pendingAccounts,
    totalActiveAll,
    activeAccounts,
    inactiveAccounts,
    visibleActive,
    isFiltering,
    handleCSVFileSelect,
    handleCSVImport,
    downloadTemplate,
    handleAdd,
    toggleFormRole,
    rolesForPending,
    togglePendingRole,
    handleResolveSignup,
    handleResetPasswordClick,
    handleConfirmResetPassword,
    handleCopyPassword,
    handleClosePasswordReset,
    setFormField,
  } = useAccountManagement();
  const changes = useAccountChanges();

  /** 활성·비활성 목록이 같은 행을 쓴다. */
  const renderRow = (a: AppUser) => (
    <AccountRow
      key={a.uid}
      account={a}
      onEdit={() => setEditTarget(a)}
      onResetPassword={() => handleResetPasswordClick(a.uid, a.name)}
      onToggleActive={() => changes.toggleActive(a)}
      onSaveRoles={(roles) => changes.saveRoles(a, roles)}
    />
  );

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="계정 관리"
        description={`총 ${accounts.length}개 계정 (활성 ${totalActiveAll}명${pendingAccounts.length > 0 ? `, 승인 대기 ${pendingAccounts.length}명` : ""})`}
        actions={
          <Button size="sm" onClick={() => setShowAddForm(!showAddForm)}>
            {showAddForm ? "취소" : "+ 계정 추가"}
          </Button>
        }
      />

      {showAddForm && (
        <AddAccountForm form={form} adding={adding} onField={setFormField} onToggleRole={toggleFormRole} onSubmit={handleAdd} />
      )}

      {/* CSV 일괄 등록 (기본 접힘 — 목록을 먼저 보이게) */}
      <CsvImportSection
        itemLabel="계정"
        help={<p className="text-xs text-muted-foreground leading-relaxed">{ACCOUNT_CSV_HELP}</p>}
        errors={csvErrors}
        previewCount={csvPreview.length}
        importing={csvImporting}
        onDownloadTemplate={downloadTemplate}
        onFileSelect={handleCSVFileSelect}
        onImport={handleCSVImport}
        onCancel={() => {
          setCSVPreview([]);
          setCSVErrors([]);
        }}
        inputRef={csvInputRef}
      >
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
      </CsvImportSection>

      <AccountFilters query={query} onQueryChange={setQuery} roleFilter={roleFilter} onRoleFilterChange={setRoleFilter} />

      <PendingSignupList
        accounts={accounts}
        resolvingUid={resolvingUid}
        rolesFor={rolesForPending}
        onToggleRole={togglePendingRole}
        onResolve={handleResolveSignup}
      />

      <div>
        <h4 className="settings-label mb-2">
          활성 계정 ({activeAccounts.length}{isFiltering ? ` / ${totalActiveAll}` : ""})
          {pageCount > 1 && (
            <span className="ml-1 font-normal text-muted-foreground">· {page}/{pageCount} 페이지</span>
          )}
        </h4>
        <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
          {visibleActive.map(renderRow)}
          {activeAccounts.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">
              {isFiltering ? "검색 결과가 없습니다." : "활성 계정이 없습니다."}
            </li>
          )}
        </ul>
        <Pagination page={page} pageCount={pageCount} onChange={setPage} label="활성 계정 목록 페이지" />
      </div>

      {inactiveAccounts.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">비활성 계정 ({inactiveAccounts.length})</h4>
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {inactiveAccounts.map(renderRow)}
          </ul>
        </div>
      )}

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

      <ResetPasswordDialog
        state={resetPasswordState}
        onConfirm={handleConfirmResetPassword}
        onCopy={handleCopyPassword}
        onClose={handleClosePasswordReset}
      />
      {changes.dialog}
    </div>
  );
}
