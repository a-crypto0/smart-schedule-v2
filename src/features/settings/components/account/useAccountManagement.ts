// src/features/settings/components/account/useAccountManagement.ts
"use client";

import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { getUserRoles, hasAnyRole } from "@/domain/access/roles";
import { generateAccountTemplate, parseAccountsFromCSV, type ParsedAccount } from "@/domain/access/accountCsv";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { LIST_PAGE_SIZE, clampPage, pageCountOf, pageItems } from "@/domain/shared/pagination";
import { useCsvPreview } from "@/features/settings/hooks/useCsvPreview";
import { subscribeClients } from "@/services/client.service";
import { subscribeAllUsers } from "@/services/user.service";
import { createAccount, resetAccountPassword, resolveSignupRequest, toggleUserActive, updateAccount } from "@/services/account.service";
import type { AppUser, Client, UserRole } from "@/types";
import {
  UPDATE_ERROR_LABELS,
  accountCreateErrorMessage,
  accountErrorMessage,
  isPendingSignup,
} from "@/features/settings/components/account/accountParts";
import type { AddAccountFormValues } from "./AddAccountForm";
import type { ResetPasswordState } from "./ResetPasswordDialog";
import { downloadTextFile } from "@/utils/downloadTextFile";

const ACCOUNT_PAGE_SIZE = LIST_PAGE_SIZE;

export function useAccountManagement() {
  const [accounts, setAccounts] = useState<AppUser[]>([]);
  // 활성 대상자 — '계정 수정' 창의 담당 대상자 체크 목록에만 쓴다. null은 "아직 받지 않음"(창이 닫혀 있거나 첫 스냅샷 전).
  const [clients, setClients] = useState<Client[] | null>(null);
  const [form, setForm] = useState<AddAccountFormValues>({ name: "", loginId: "", password: "", roles: ["worker"] });
  const [adding, setAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editTarget, setEditTarget] = useState<AppUser | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "all">("all");
  const [page, setPage] = useState(1);
  const { csvPreview, setCSVPreview, csvErrors, setCSVErrors, csvImporting, setCSVImporting, handleCSVFileSelect } =
    useCsvPreview<ParsedAccount>(
      (text) => parseAccountsFromCSV(text, accounts.map((account) => account.loginId)),
      "계정",
    );
  // 'CSV 일괄 등록' 블록의 파일 입력 — 등록을 마치면 이것만 비운다(대상자·패턴 화면과 같다).
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [resolvingUid, setResolvingUid] = useState<string | null>(null);
  const [pendingRoles, setPendingRoles] = useState<Record<string, UserRole[]>>({});
  const [resetPasswordState, setResetPasswordState] = useState<ResetPasswordState>({
    isOpen: false,
    selectedUid: null,
    selectedName: null,
    newPassword: null,
    isLoading: false,
  });

  useEffect(() => subscribeAllUsers(setAccounts), []);
  // 대상자(≈150건)는 담당 대상자를 고를 수 있는 계정(사회복지사·지원인력)의 수정 창이 **열려 있을 때만** 구독한다
  // (A6-056). 예전에는 계정 화면에 들어오기만 해도 구독해 창을 열지 않아도 진입마다 그만큼 읽었다.
  // 닫으면 목록을 비운다 — 다음에 열 때 낡은 배정으로 체크를 초기화하면 저장이 남의 변경을 되돌린다.
  const editingAssignments = editTarget !== null && hasAnyRole(editTarget, ["staff", "worker"]);
  useEffect(() => {
    if (!editingAssignments) {
      setClients(null);
      return;
    }
    return subscribeClients(setClients);
  }, [editingAssignments]);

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
    if (csvInputRef.current) csvInputRef.current.value = "";
    toast.success(`${successCount}개의 계정이 생성되었습니다.`);
    if (failedItems.length > 0) toast.error(`${failedItems.length}개의 계정 생성에 실패했습니다.`);
  };

  const downloadTemplate = () => {
    downloadTextFile(generateAccountTemplate(), "account_template.csv");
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
      toast.error(accountCreateErrorMessage(error));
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
    } catch (error) {
      toast.error(accountErrorMessage(error, "변경 중 오류가 발생했습니다."));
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
      toast.error(accountErrorMessage(error, error instanceof Error ? error.message : "처리 중 오류가 발생했습니다."));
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

  const normalizedQuery = query.trim();
  const isFiltering = normalizedQuery.length > 0 || roleFilter !== "all";
  /**
   * 이름은 `matchesNameQuery`로 — 부분일치에 더해 자음만 입력하면 **초성**으로 찾는다
   * (인력 150명 중 "ㄱㅅ" 두 글자로 한두 명까지 좁혀진다). 아이디는 한글이 아니라
   * 초성 개념이 없으므로 그대로 부분일치로 본다.
   */
  const matchesFilter = (account: AppUser) => {
    if (roleFilter !== "all" && !getUserRoles(account).includes(roleFilter)) return false;
    if (!normalizedQuery) return true;
    if (matchesNameQuery(account.name ?? "", normalizedQuery)) return true;
    return (account.loginId ?? "").toLowerCase().includes(normalizedQuery.toLowerCase());
  };
  const isPending = isPendingSignup;
  const pendingAccounts = accounts.filter(isPending);
  const totalActiveAll = accounts.filter((account) => account.isActive && !isPending(account)).length;
  const activeAccounts = accounts.filter((account) => account.isActive && !isPending(account) && matchesFilter(account));
  const inactiveAccounts = accounts.filter((account) => !account.isActive && !isPending(account) && matchesFilter(account));
  // 20건 단위 페이지. 비활성·승인 대기는 원래 수가 적어 그대로 다 보여준다.
  const pageCount = pageCountOf(activeAccounts.length, ACCOUNT_PAGE_SIZE);
  const currentPage = clampPage(page, pageCount);
  const visibleActive = pageItems(activeAccounts, currentPage, ACCOUNT_PAGE_SIZE);

  useEffect(() => setPage(1), [normalizedQuery, roleFilter]);

  return {
    accounts, clients, form, adding, showAddForm, setShowAddForm, editTarget, setEditTarget,
    query, setQuery, roleFilter, setRoleFilter,
    csvPreview, setCSVPreview, csvErrors, setCSVErrors, csvImporting, csvInputRef, resetPasswordState, resolvingUid,
    pendingAccounts, totalActiveAll, activeAccounts, inactiveAccounts, visibleActive,
    page: currentPage, pageCount, setPage,
    isFiltering, handleCSVFileSelect, handleCSVImport, downloadTemplate,
    handleAdd, toggleFormRole, handleToggle, handleSaveRoles, rolesForPending,
    togglePendingRole, handleResolveSignup, handleResetPasswordClick,
    handleConfirmResetPassword, handleCopyPassword, handleClosePasswordReset, setFormField,
  };
}
