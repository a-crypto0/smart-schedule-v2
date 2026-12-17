// src/features/settings/components/ClientList.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { LIST_PAGE_SIZE, clampPage, pageCountOf, pageItems } from "@/domain/shared/pagination";
import { subscribeClientsForUser, subscribeInactiveClients, saveClient, hardDeleteClient } from "@/services/client.service";
import { subscribeWorkers } from "@/services/worker-directory.service";
import { subscribeStaffAndWorkers } from "@/services/user.service";
import { useClientCsvImport } from "./useClientCsvImport";
import { LimitChips, type StaffListEntry } from "./client/clientParts";
import { TeamConfigEditor } from "./client/TeamConfigEditor";
import { useTeamConfig } from "@/features/settings/hooks/useTeamConfig";
import { useAuth } from "@/lib/auth-context";
import { getAssignedClients } from "@/domain/access/permissions";
import { hasRole } from "@/domain/access/roles";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { CsvImportSection } from "@/features/settings/components/CsvImportSection";
import { SearchField } from "@/features/settings/components/SearchField";
import toast from "react-hot-toast";
import type { Client, Worker } from "@/types";

import { ClientInlineEditor } from "./client/ClientInlineEditor";
import { ClientInlineDetail } from "./client/ClientInlineDetail";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

/**
 * staff의 담당자 표시용 목록 — 인력 디렉터리에서 지원인력만 남긴다.
 * 예전 users 쿼리(`roles array-contains worker` + 활성, 이름 순)와 같은 범위·순서다.
 */
function assignableWorkersOf(workers: Worker[]): StaffListEntry[] {
  return workers
    .filter((w) => hasRole(w, "worker"))
    .map((w) => ({ uid: w.id, name: w.name, role: w.role, roles: w.roles, isActive: w.isActive }))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "ko"));
}

// 복구 확인(설계 D4-01) — 담당·남은 근무가 조용히 돌아오던 것. 지울 때 끈 패턴은 다시 켜지 않는다.
async function reactivateClient(id: string, name: string) {
  if (!confirm(
    `"${name}"을(를) 복구할까요? 담당자 지정과 남아 있는 근무·할 일이 다시 보입니다. `
    + "비활성화할 때 끈 반복 패턴은 꺼진 채로 남습니다 — 필요하면 패턴 화면에서 다시 켜세요.",
  )) return;
  try {
    await saveClient({ isActive: true }, id);
    toast.success(`"${name}"을(를) 복구했습니다.`);
  } catch {
    toast.error("복구 중 오류가 발생했습니다.");
  }
}

// overflow-clip으로 둔다 — overflow-hidden이면 ul이 스크롤 상자가 되어 편집기의 저장 줄(sticky)이 화면에 붙지 않는다.
const CLIENT_LIST = "divide-y divide-border rounded-xl border border-border overflow-clip";

export function ClientList() {
  const { user, isAdmin } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [newName, setNewName] = useState("");
  const [staffList, setStaffList] = useState<StaffListEntry[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [inactiveClients, setInactiveClients] = useState<Client[]>([]);

  // 인원이 많을 때 찾기 — 이름·초성 검색, 담당만 보기(staff), 20명 단위 페이지
  // staff는 기본으로 담당 대상자만 표시(전체 목록이 불편) — 다른 대상자는 검색으로 노출
  const [query, setQuery] = useState("");
  const [assignedOnly, setAssignedOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const {
    csvPreview, csvErrors, csvImporting, clearCsv, csvInputRef,
    handleCSVFileSelect, handleCSVImport, downloadTemplate,
  } = useClientCsvImport(clients);

  // admin은 모든 클라이언트를 수정 가능, staff는 담당 클라이언트만
  const isAdminUser = isAdmin();
  const teams = useTeamConfig();
  const assignedClientIdSet = useMemo(
    () => new Set(isAdminUser ? clients.map((c) => c.id) : getAssignedClients(user, clients).map((c) => c.id)),
    [clients, isAdminUser, user],
  );
  const staffNameByUid = useMemo(
    () => new Map(staffList.map((staff) => [staff.uid, staff.name])),
    [staffList],
  );

  // 검색·담당 필터 적용 (이름 부분일치 또는 초성, 담당만 보기)
  const normalizedQuery = query.trim();
  const filteredClients = useMemo(
    () =>
      clients.filter((c) => {
        // 검색 중에는 담당 범위를 넘어 전체에서 찾도록 허용 (다른 대상자는 검색으로 노출)
        if (assignedOnly && !normalizedQuery && !assignedClientIdSet.has(c.id)) return false;
        if (!matchesNameQuery(c.name, normalizedQuery)) return false;
        return true;
      }),
    [clients, assignedOnly, assignedClientIdSet, normalizedQuery],
  );
  // 20명 단위 페이지. 목록이 줄어들어(삭제·검색) 현재 페이지가 비면 마지막 페이지로 되돌린다.
  const pageCount = pageCountOf(filteredClients.length, LIST_PAGE_SIZE);
  const currentPage = clampPage(page, pageCount);
  const visibleClients = pageItems(filteredClients, currentPage, LIST_PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [normalizedQuery, assignedOnly]);

  useEffect(() => {
    return subscribeClientsForUser(user, setClients);
  }, [user]);

  // admin은 담당자 배정 후보에 사회복지사가 있어 users를 직접 읽는다(디렉터리는 worker/coach만 담는다).
  // staff는 담당 지원인력 이름만 보면 된다 — users 쿼리는 열 때마다 활성 인력 수(≈150)만큼 읽었다.
  useEffect(() => {
    if (isAdminUser) return subscribeStaffAndWorkers(setStaffList);
    return subscribeWorkers((workers) => setStaffList(assignableWorkersOf(workers)));
  }, [isAdminUser]);

  useEffect(() => {
    if (!isAdminUser || !showInactive) {
      setInactiveClients([]);
      return;
    }
    return subscribeInactiveClients(setInactiveClients);
  }, [isAdminUser, showInactive]);

  const handleHardDeleteInactive = async (id: string, name: string) => {
    if (!confirm(`"${name}"을(를) 완전히 삭제하시겠습니까? 되돌릴 수 없습니다.`)) return;
    try {
      await hardDeleteClient(id);
      toast.success("완전히 삭제됐습니다.");
    } catch (e) {
      toast.error(apiErrorText(e, "삭제하지 못했습니다."));
    }
  };

  const handleAdd = async () => {
    if (!newName.trim()) return;
    try {
      const clientData = { name: newName.trim(), assigneeIds: [], isActive: true };
      await saveClient(clientData);

      setNewName("");
      toast.success("대상자가 추가됐습니다. 목록에서 펼쳐 담당 인력을 지정해야 근무를 등록할 수 있습니다.", { duration: 8000 });
    } catch {
      toast.error("추가 중 오류 발생");
    }
  };

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="대상자 관리"
        description={`총 ${clients.length}명의 대상자`}
      />

      {isAdminUser && (
        <>
          <TeamConfigEditor />

          <div className="flex gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              placeholder="대상자 이름을 입력하세요"
              className="settings-input flex-1"
            />
            <Button size="sm" onClick={handleAdd}>추가</Button>
          </div>

          {/* CSV 일괄 등록 (기본 접힘 — 목록을 먼저 보이게) */}
          <CsvImportSection
            itemLabel="대상자"
            tone="emerald"
            errors={csvErrors}
            previewCount={csvPreview.length}
            previewMaxHeight="max-h-32"
            importing={csvImporting}
            onDownloadTemplate={downloadTemplate}
            onFileSelect={handleCSVFileSelect}
            onImport={handleCSVImport}
            onCancel={clearCsv}
            inputRef={csvInputRef}
          >
            <div className="flex flex-wrap gap-1">
              {csvPreview.map((c, i) => (
                <span key={i} className="text-xs px-2 py-1 bg-muted rounded-full">{c.name}</span>
              ))}
            </div>
          </CsvImportSection>
        </>
      )}

      <div>
        <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
          <h4 className="settings-label mb-0">대상자 목록</h4>
          <span className="text-xs text-muted-foreground">
            {normalizedQuery || assignedOnly
              ? `${filteredClients.length}명 / 총 ${clients.length}명`
              : `총 ${clients.length}명`}
            {pageCount > 1 && ` · ${currentPage}/${pageCount} 페이지`}
          </span>
        </div>

        {/* 찾기: 이름 검색 + 담당만 보기(staff) */}
        <div className="flex items-center gap-2 mb-3 flex-wrap">
          <SearchField
            className="relative flex-1 min-w-[180px]"
            value={query}
            onChange={setQuery}
            placeholder="이름 검색 (초성도 가능 — 예: ㄱㅅ)"
            label="대상자 이름 검색 (초성 검색 가능)"
          />
          {!isAdminUser && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={assignedOnly}
                onChange={(e) => setAssignedOnly(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-primary"
              />
              담당만 보기
            </label>
          )}
        </div>
        {!isAdminUser && assignedOnly && !normalizedQuery && (
          <p className="-mt-1 mb-3 text-xs text-muted-foreground">
            담당 대상자만 표시 중입니다. 다른 대상자는 이름으로 검색하세요.
          </p>
        )}

        <ul className={CLIENT_LIST}>
          {visibleClients.map((c) => {
            const assigneeNames = (c.assigneeIds || [])
              .map((uid) => staffNameByUid.get(uid))
              .filter((n): n is string => !!n)
              .sort((a, b) => a.localeCompare(b, "ko"))
              .join(", ");
            const isEditable = assignedClientIdSet.has(c.id);
            const isReadonly = !isEditable;
            const isExpanded = expandedIds.has(c.id);

            return (
              <li key={c.id} className={`px-4 py-3 ${isReadonly ? "bg-muted/30" : isExpanded ? "bg-card" : "bg-card hover:bg-muted/30"} transition-colors`}>
                <div className="flex items-start gap-2">
                  <button
                    onClick={() => toggleExpand(c.id)}
                    aria-expanded={isExpanded}
                    aria-label={isExpanded ? "상세 접기" : "상세 펼치기"}
                    className="mt-1 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                  >
                    <svg className={`w-4 h-4 transition-transform ${isExpanded ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600 font-medium text-sm shrink-0">
                        {c.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <button
                          onClick={() => toggleExpand(c.id)}
                          className={`text-sm font-medium hover:text-primary hover:underline text-left ${isReadonly ? "text-muted-foreground" : "text-foreground"}`}
                          title={isEditable ? "펼쳐서 수정" : "펼쳐서 상세 보기"}
                        >
                          {c.name}
                        </button>
                        {assigneeNames && (
                          <p className="text-xs text-muted-foreground truncate">담당: {assigneeNames}</p>
                        )}
                        {c.team && (
                          <span className="mt-0.5 inline-block text-[11px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">{c.team}</span>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5">
                      <LimitChips client={c} />
                    </div>

                    {isExpanded && (
                      isEditable ? (
                        <ClientInlineEditor
                          client={c}
                          isAdminUser={isAdminUser}
                          staffList={staffList}
                          teams={teams}
                          onClose={() => toggleExpand(c.id)}
                        />
                      ) : (
                        <ClientInlineDetail client={c} staffList={staffList} />
                      )
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {clients.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">등록된 대상자가 없습니다</li>
          )}
          {clients.length > 0 && filteredClients.length === 0 && (
            <li className="px-4 py-8 text-sm text-muted-foreground text-center">검색 결과가 없습니다</li>
          )}
        </ul>

        <Pagination
          page={currentPage}
          pageCount={pageCount}
          onChange={setPage}
          label="대상자 목록 페이지"
        />
      </div>

      {/* Inactive (deleted) clients — admin recovery / permanent delete */}
      {isAdminUser && (
        <div>
          <button
            onClick={() => setShowInactive((v) => !v)}
            className="text-xs text-muted-foreground hover:text-foreground underline"
          >
            {showInactive ? "비활성 대상자 숨기기" : "비활성(삭제된) 대상자 보기"}
          </button>
          {showInactive && (
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border overflow-hidden">
              {inactiveClients.map((c) => (
                <li key={c.id} className="flex items-center justify-between px-4 py-3 bg-muted/30">
                  <div className="flex items-center gap-3 min-w-0 opacity-70">
                    <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-medium text-sm shrink-0">
                      {c.name.charAt(0)}
                    </div>
                    <span className="text-sm font-medium text-foreground truncate line-through">{c.name}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <button
                      onClick={() => reactivateClient(c.id, c.name)}
                      className="text-xs text-emerald-600 hover:text-emerald-700 transition-colors"
                    >
                      복구
                    </button>
                    <button
                      onClick={() => handleHardDeleteInactive(c.id, c.name)}
                      className="text-xs text-destructive/70 hover:text-destructive transition-colors"
                    >
                      완전 삭제
                    </button>
                  </div>
                </li>
              ))}
              {inactiveClients.length === 0 && (
                <li className="px-4 py-6 text-sm text-muted-foreground text-center">비활성 대상자가 없습니다.</li>
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
