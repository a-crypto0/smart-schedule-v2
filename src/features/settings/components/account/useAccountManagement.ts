"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import toast from "react-hot-toast";
import { getUserRoles } from "@/domain/access/roles";
import { generateAccountTemplate, parseAccountsFromCSV, type ParsedAccount } from "@/domain/shared/csv/accounts";
import type { ParseError } from "@/domain/shared/csv/core";
import {
  createAccount,
  resetAccountPassword,
  resolveSignupRequest,
  subscribeAllUsers,
  subscribeClients,
  toggleUserActive,
  updateAccount,
} from "@/services/settings.service";
import type { AppUser, Client, UserRole } from "@/types";
import { UPDATE_ERROR_LABELS } from "@/features/settings/components/account/accountParts";

export const ACCOUNT_PAGE_SIZE = 20;

export function useAccountManagement() {
  const [accounts, setAccounts] = useState<AppUser[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [form, setForm] = useState({ name: "", loginId: "", password: "", roles: ["worker"] as UserRole[] });
  const [adding, setAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editTarget, setEditTarget] = useState<AppUser | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "all">("all");
  const [visibleCount, setVisibleCount] = useState(ACCOUNT_PAGE_SIZE);
  const [showCsv, setShowCsv] = useState(false);
  const [csvPreview, setCSVPreview] = useState<ParsedAccount[]>([]);
  const [csvErrors, setCSVErrors] = useState<ParseError[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);
  const [resolvingUid, setResolvingUid] = useState<string | null>(null);
  const [pendingRoles, setPendingRoles] = useState<Record<string, UserRole[]>>({});
  const [resetPasswordState, setResetPasswordState] = useState({
    isOpen: false,
    selectedUid: null as string | null,
    selectedName: null as string | null,
    newPassword: null as string | null,
    isLoading: false,
  });

  useEffect(() => subscribeAllUsers(setAccounts), []);
  useEffect(() => subscribeClients(setClients), []);

  const handleCSVFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const { valid, errors } = parseAccountsFromCSV(await file.text(), accounts.map((account) => account.loginId));
      setCSVPreview(valid);
      setCSVErrors(errors);
      if (errors.length === 0 && valid.length > 0) toast.success(`${valid.length}개의 계정이 준비되었습니다.`);
    } catch {
      toast.error("CSV 파일을 읽을 수 없습니다.");
    }
  };

  const handleCSVImport = async () => {
    if (csvPreview.length === 0) {
      toast.error("가져올 계정이 없습니다.");
      return;
    }
    setCSVImporting(true);
    let successCount = 0;
    const failedItems: ParsedAccount[] = [];
    for (const account of csvPreview) {
      try {
        await createAccount(account.loginId, account.password, account.name, account.roles);
        successCount += 1;
      } catch {
        failedItems.push(account);
      }
    }
    setCSVImporting(false);
    setCSVPreview([]);
    setCSVErrors([]);
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (fileInput) fileInput.value = "";
    toast.success(`${successCount}개의 계정이 생성되었습니다.`);
    if (failedItems.length > 0) toast.error(`${failedItems.length}개의 계정 생성에 실패했습니다.`);
  };

  const downloadTemplate = () => {
    const blob = new Blob([generateAccountTemplate()], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "account_template.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleAdd = async () => {
    if (!form.name || !form.loginId || !form.password) {
      toast.error("이름, 아이디, 비밀번호를 모두 입력해주세요.");
      return;
    }
    if (form.roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return;
    }
    setAdding(true);
    try {
      await createAccount(form.loginId, form.password, form.name, form.roles);
      setForm({ name: "", loginId: "", password: "", roles: ["worker"] });
      setShowAddForm(false);
      toast.success("계정이 생성됐습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "오류 발생");
    } finally {
      setAdding(false);
    }
  };

  const toggleFormRole = (role: UserRole) => setForm((current) => ({
    ...current,
    roles: current.roles.includes(role) ? current.roles.filter((item) => item !== role) : [...current.roles, role],
  }));
  const handleToggle = async (uid: string, currentActive: boolean) => {
    try {
      await toggleUserActive(uid, !currentActive);
      toast.success(!currentActive ? "활성화됐습니다." : "비활성화됐습니다.");
    } catch {
      toast.error("변경 중 오류가 발생했습니다.");
    }
  };
  const handleSaveRoles = async (account: AppUser, roles: UserRole[]): Promise<boolean> => {
    if (roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return false;
    }
    try {
      await updateAccount(account.uid, { roles });
      toast.success("역할이 수정됐습니다.");
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "수정 실패";
      toast.error(UPDATE_ERROR_LABELS[message] ?? message);
      return false;
    }
  };

  const rolesForPending = (account: AppUser): UserRole[] => pendingRoles[account.uid] ?? getUserRoles(account);
  const togglePendingRole = (account: AppUser, role: UserRole) => setPendingRoles((current) => {
    const roles = current[account.uid] ?? getUserRoles(account);
    return { ...current, [account.uid]: roles.includes(role) ? roles.filter((item) => item !== role) : [...roles, role] };
  });
  const handleResolveSignup = async (account: AppUser, action: "approve" | "reject") => {
    if (action === "reject" && !confirm(`${account.name}(${account.loginId})님의 가입 신청을 거절하시겠습니까?\n계정이 삭제되며, 같은 아이디로 다시 신청할 수 있습니다.`)) return;
    const roles = rolesForPending(account);
    if (action === "approve" && roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return;
    }
    setResolvingUid(account.uid);
    try {
      await resolveSignupRequest(account.uid, action, action === "approve" ? roles : undefined);
      toast.success(action === "approve" ? `${account.name}님의 가입을 승인했습니다.` : "가입 신청을 거절했습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "처리 중 오류가 발생했습니다.");
    } finally {
      setResolvingUid(null);
    }
  };

  const handleResetPasswordClick = (uid: string, name: string) => setResetPasswordState({ isOpen: true, selectedUid: uid, selectedName: name, newPassword: null, isLoading: false });
  const handleConfirmResetPassword = async () => {
    if (!resetPasswordState.selectedUid) return;
    setResetPasswordState((current) => ({ ...current, isLoading: true }));
    try {
      const newPassword = await resetAccountPassword(resetPasswordState.selectedUid);
      setResetPasswordState((current) => ({ ...current, newPassword, isLoading: false }));
      toast.success("비밀번호가 재설정되었습니다.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "비밀번호 재설정에 실패했습니다.");
      setResetPasswordState((current) => ({ ...current, isLoading: false }));
    }
  };
  const handleCopyPassword = async () => {
    if (!resetPasswordState.newPassword) return;
    await navigator.clipboard.writeText(resetPasswordState.newPassword);
    toast.success("비밀번호가 복사되었습니다.");
  };
  const handleClosePasswordReset = () => setResetPasswordState({ isOpen: false, selectedUid: null, selectedName: null, newPassword: null, isLoading: false });
  const setFormField = (key: "name" | "loginId" | "password", value: string) => setForm((current) => ({ ...current, [key]: value }));

  const normalizedQuery = query.trim().toLowerCase();
  const isFiltering = normalizedQuery.length > 0 || roleFilter !== "all";
  const matchesFilter = (account: AppUser) => {
    if (roleFilter !== "all" && !getUserRoles(account).includes(roleFilter)) return false;
    return !normalizedQuery || `${account.name} ${account.loginId}`.toLowerCase().includes(normalizedQuery);
  };
  const isPending = (account: AppUser) => account.approvalStatus === "pending";
  const pendingAccounts = accounts.filter(isPending);
  const totalActiveAll = accounts.filter((account) => account.isActive && !isPending(account)).length;
  const activeAccounts = accounts.filter((account) => account.isActive && !isPending(account) && matchesFilter(account));
  const inactiveAccounts = accounts.filter((account) => !account.isActive && !isPending(account) && matchesFilter(account));
  const visibleActive = activeAccounts.slice(0, visibleCount);
  const hiddenActiveCount = activeAccounts.length - visibleActive.length;

  useEffect(() => setVisibleCount(ACCOUNT_PAGE_SIZE), [normalizedQuery, roleFilter]);

  return {
    accounts, clients, form, adding, showAddForm, setShowAddForm, editTarget, setEditTarget,
    query, setQuery, roleFilter, setRoleFilter, setVisibleCount, showCsv, setShowCsv,
    csvPreview, setCSVPreview, csvErrors, setCSVErrors, csvImporting, resetPasswordState, resolvingUid,
    pendingAccounts, totalActiveAll, activeAccounts, inactiveAccounts, visibleActive,
    hiddenActiveCount, isFiltering, handleCSVFileSelect, handleCSVImport, downloadTemplate,
    handleAdd, toggleFormRole, handleToggle, handleSaveRoles, rolesForPending,
    togglePendingRole, handleResolveSignup, handleResetPasswordClick,
    handleConfirmResetPassword, handleCopyPassword, handleClosePasswordReset, setFormField,
  };
}
