"use client";
import { useEffect, useState } from "react";
import { subscribeAllUsers, createAccount, toggleUserActive } from "@/services/settings.service";
import { ROLE_LABELS } from "@/constants";
import { Button } from "@/components/ui/Button";
import { parseAccountsFromCSV, generateAccountTemplate, type ParsedAccount, type ParseError } from "@/utils/csv-parser";
import toast from "react-hot-toast";
import type { AppUser, UserRole } from "@/types";

const ROLES: UserRole[] = ["admin", "staff", "houseCoach", "worker"];

export function AccountList() {
  const [accounts, setAccounts] = useState<AppUser[]>([]);
  const [form, setForm] = useState({ name: "", loginId: "", password: "", role: "worker" as UserRole });
  const [adding, setAdding] = useState(false);

  // CSV 업로드 상태
  const [csvPreview, setCSVPreview] = useState<ParsedAccount[]>([]);
  const [csvErrors, setCSVErrors] = useState<ParseError[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);

  useEffect(() => subscribeAllUsers(setAccounts), []);

  const handleCSVFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const existingIds = accounts.map((a) => a.loginId);
      const { valid, errors } = parseAccountsFromCSV(text, existingIds);
      setCSVPreview(valid);
      setCSVErrors(errors);

      if (errors.length === 0 && valid.length > 0) {
        toast.success(`${valid.length}개의 계정이 준비되었습니다.`);
      }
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
    const failedItems: { account: ParsedAccount; error: string }[] = [];

    for (const account of csvPreview) {
      try {
        await createAccount(account.loginId, account.password, account.name, account.role);
        successCount++;
      } catch (err) {
        failedItems.push({
          account,
          error: err instanceof Error ? err.message : "오류 발생",
        });
      }
    }

    setCSVImporting(false);
    setCSVPreview([]);
    setCSVErrors([]);
    (document.querySelector('input[type="file"]') as HTMLInputElement).value = "";

    toast.success(`${successCount}개의 계정이 생성되었습니다.`);
    if (failedItems.length > 0) {
      toast.error(`${failedItems.length}개의 계정 생성에 실패했습니다.`);
    }
  };

  const downloadTemplate = () => {
    const template = generateAccountTemplate();
    const blob = new Blob([template], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "account_template.csv";
    link.click();
  };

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

      {/* CSV 일괄 업로드 */}
      <div className="border rounded-xl p-4 mb-4 bg-blue-50 space-y-2">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-medium text-gray-600">CSV 파일 일괄 등록</p>
          <button
            onClick={downloadTemplate}
            className="text-xs text-blue-600 hover:text-blue-800 underline"
          >
            템플릿 다운로드
          </button>
        </div>
        <input
          type="file"
          accept=".csv"
          onChange={handleCSVFileSelect}
          className="border rounded px-2 py-1.5 text-sm w-full"
        />

        {/* 에러 목록 */}
        {csvErrors.length > 0 && (
          <div className="bg-red-50 border border-red-200 rounded p-2">
            <p className="text-xs font-medium text-red-700 mb-1">검증 오류:</p>
            <ul className="text-xs text-red-600 space-y-1">
              {csvErrors.slice(0, 5).map((err, i) => (
                <li key={i}>
                  줄 {err.lineNumber}: {err.errors.join(", ")}
                </li>
              ))}
              {csvErrors.length > 5 && <li>... 외 {csvErrors.length - 5}개</li>}
            </ul>
          </div>
        )}

        {/* 미리보기 */}
        {csvPreview.length > 0 && (
          <div className="bg-white border border-blue-200 rounded p-2 max-h-40 overflow-y-auto">
            <p className="text-xs font-medium text-gray-600 mb-2">{csvPreview.length}개 계정 준비됨:</p>
            <table className="text-xs w-full">
              <thead className="border-b bg-gray-50">
                <tr>
                  <th className="px-2 py-1 text-left">이름</th>
                  <th className="px-2 py-1 text-left">아이디</th>
                  <th className="px-2 py-1 text-left">역할</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.map((a, i) => (
                  <tr key={i} className="border-b">
                    <td className="px-2 py-1">{a.name}</td>
                    <td className="px-2 py-1">{a.loginId}</td>
                    <td className="px-2 py-1">{ROLE_LABELS[a.role]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {csvPreview.length > 0 && (
          <div className="flex gap-2 pt-2">
            <Button
              size="sm"
              onClick={handleCSVImport}
              disabled={csvImporting}
              className="bg-blue-600 hover:bg-blue-700"
            >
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
