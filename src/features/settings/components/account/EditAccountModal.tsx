// src/features/settings/components/account/EditAccountModal.tsx
// AccountList에서 분리한 계정 수정 모달(이름·역할 편집). 동작 불변.
"use client";
import { useEffect, useRef, useState } from "react";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { saveClientsBatch } from "@/services/client.service";
import { updateAccount } from "@/services/account.service";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { getUserRoles, hasAnyRole, hasRole } from "@/domain/access/roles";
import { ROLE_LABELS } from "@/constants";
import { ROLES, UPDATE_ERROR_LABELS } from "./accountParts";
import { useTeamConfig } from "@/features/settings/hooks/useTeamConfig";
import { DEFAULT_TEAMS } from "@/domain/team/teamConfig";
import toast from "react-hot-toast";
import type { AppUser, Client, UserRole } from "@/types";

export function EditAccountModal({
  account,
  clients,
  orgSuggestions = [],
  onClose,
  onResetPassword,
}: {
  account: AppUser;
  /** 활성 대상자 — null이면 아직 받는 중(창이 열릴 때 구독을 시작한다, A6-056). */
  clients: Client[] | null;
  orgSuggestions?: string[];
  onClose: () => void;
  onResetPassword: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [roles, setRoles] = useState<UserRole[]>(getUserRoles(account));
  const [saving, setSaving] = useState(false);

  // 소속(제공기관)·메모 — 지원인력 계정만 (사회복지사가 근무표 작성 시 참고)
  const isWorkerAccount = hasRole(account, "worker");
  const [organizations, setOrganizations] = useState<string[]>(account.organizations ?? []);
  const [orgInput, setOrgInput] = useState("");
  const [memo, setMemo] = useState(account.memo ?? "");

  const addOrg = (raw: string) => {
    const value = raw.trim();
    if (!value) return;
    setOrganizations((prev) => (prev.includes(value) ? prev : [...prev, value]));
    setOrgInput("");
  };
  const removeOrg = (value: string) => setOrganizations((prev) => prev.filter((o) => o !== value));

  // 담당 팀 — 사회복지사 계정만. 설정된 팀 목록에서 다중 선택(기존 값이 목록 밖이면 함께 노출).
  const isStaffAccount = hasRole(account, "staff");
  const configuredTeams = useTeamConfig();
  const [teams, setTeams] = useState<string[]>(account.teams ?? []);
  const teamOptions = Array.from(new Set([...(configuredTeams.length ? configuredTeams : [...DEFAULT_TEAMS]), ...teams]));
  const toggleTeam = (t: string) =>
    setTeams((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));

  // 담당 대상자 — 사회복지사/지원인력 계정만 (이 계정이 담당할 대상자를 선택)
  const canAssignClients = hasAnyRole(account, ["staff", "worker"]);
  const [assignedClientIds, setAssignedClientIds] = useState<Set<string>>(new Set());
  const [clientQuery, setClientQuery] = useState("");
  const initedRef = useRef(false);

  // 대상자 목록이 준비되면 현재 배정으로 1회 초기화 (구독 지연 대비)
  useEffect(() => {
    if (initedRef.current || !clients || clients.length === 0) return;
    setAssignedClientIds(new Set(clients.filter((c) => c.assignedStaffIds?.includes(account.uid)).map((c) => c.id)));
    initedRef.current = true;
  }, [clients, account.uid]);

  const toggleRole = (r: UserRole) =>
    setRoles((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));

  const toggleClient = (id: string) =>
    setAssignedClientIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // 이름 부분일치 + 초성(자음만 입력하면) — 담당자 선택기·달력 필터와 같은 규칙.
  const visibleClients = (clients ?? []).filter((c) => matchesNameQuery(c.name, clientQuery));

  const handleSave = async () => {
    if (!name.trim()) { toast.error("이름을 입력해주세요."); return; }
    if (roles.length === 0) { toast.error("역할을 1개 이상 선택해주세요."); return; }
    setSaving(true);
    try {
      await updateAccount(account.uid, {
        name: name.trim(),
        roles,
        ...(isStaffAccount && { teams }),
        ...(isWorkerAccount && { organizations, memo: memo.trim() }),
      });

      // 담당 대상자 배정 반영 — 변경된 대상자만, 이 uid만 토글(다른 담당자는 보존).
      // 목록을 아직 받지 못했으면(clients === null) 배정은 건드리지 않는다.
      if (canAssignClients && clients) {
        const batch: { id: string; data: Partial<Client> }[] = [];
        for (const c of clients) {
          const has = c.assignedStaffIds?.includes(account.uid) ?? false;
          const should = assignedClientIds.has(c.id);
          if (has === should) continue;
          const base = c.assignedStaffIds ?? [];
          const next = should ? [...base, account.uid] : base.filter((uid) => uid !== account.uid);
          batch.push({ id: c.id, data: { assignedStaffIds: next } });
        }
        if (batch.length > 0) await saveClientsBatch(batch);
      }

      toast.success("계정이 수정됐습니다.");
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "수정 실패";
      toast.error(UPDATE_ERROR_LABELS[msg] ?? msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`${account.loginId} — 계정 수정`}>
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">이름</label>
          <input value={name} onChange={(e) => setName(e.target.value)} className="settings-input w-full" />
        </div>
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-1.5">역할 (여러 개 선택 가능 — 겸직 지원)</p>
          <div className="flex flex-wrap gap-2">
            {ROLES.map((r) => {
              const checked = roles.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => toggleRole(r)}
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

        {/* 담당 팀 (사회복지사 계정만) — 팀 단위 열람 범위 */}
        {isStaffAccount && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">담당 팀 (여러 개 선택 가능)</p>
            {teamOptions.length === 0 ? (
              <p className="text-xs text-muted-foreground">설정된 팀이 없습니다. 대상자 관리에서 팀을 먼저 만들어주세요.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {teamOptions.map((t) => {
                  const checked = teams.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTeam(t)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        checked
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-muted-foreground border-border hover:border-primary/50"
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 소속(제공기관)·메모 (지원인력 계정만) */}
        {isWorkerAccount && (
          <>
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-1.5">소속(제공기관)</p>
              {organizations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {organizations.map((org) => (
                    <span
                      key={org}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border"
                    >
                      {org}
                      <button
                        type="button"
                        onClick={() => removeOrg(org)}
                        aria-label={`${org} 삭제`}
                        className="text-muted-foreground hover:text-red-600 leading-none"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  value={orgInput}
                  onChange={(e) => setOrgInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addOrg(orgInput);
                    }
                  }}
                  list="account-org-suggestions"
                  placeholder="기관명 입력 후 Enter (여러 개 가능)"
                  aria-label="소속 기관 추가"
                  className="settings-input w-full"
                />
                <Button type="button" size="sm" variant="secondary" onClick={() => addOrg(orgInput)}>
                  추가
                </Button>
              </div>
              <datalist id="account-org-suggestions">
                {orgSuggestions.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="account-memo">
                  메모
                </label>
                {/* 지우고 저장하면 필드가 비워진다 — 지우는 길이 보이도록 버튼으로 뒀다. */}
                {memo !== "" && (
                  <button
                    type="button"
                    onClick={() => setMemo("")}
                    className="text-xs font-medium text-destructive/80 hover:text-destructive"
                  >
                    🗑 메모 지우기
                  </button>
                )}
              </div>
              <textarea
                id="account-memo"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                rows={3}
                placeholder="예: 수요일은 17시까지만 근무 가능 / 매월 첫째주 목요일 근무 불가"
                className="settings-input w-full resize-y"
              />
              <p className="text-[11px] text-muted-foreground mt-1">
                근무표 작성 시 사회복지사가 홈 화면에서 확인합니다.
              </p>
            </div>
          </>
        )}

        {/* 담당 대상자 (사회복지사/지원인력 계정만) */}
        {canAssignClients && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-1.5">
              담당 대상자 ({assignedClientIds.size}명)
            </p>
            {clients === null ? (
              <p className="text-xs text-muted-foreground" role="status">대상자 목록을 불러오는 중입니다…</p>
            ) : clients.length === 0 ? (
              <p className="text-xs text-muted-foreground">등록된 대상자가 없습니다.</p>
            ) : (
              <>
                <div className="relative mb-2">
                  <svg
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"
                    fill="none" stroke="currentColor" viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
                  </svg>
                  <input
                    value={clientQuery}
                    onChange={(e) => setClientQuery(e.target.value)}
                    placeholder="대상자 검색"
                    aria-label="대상자 검색"
                    className="settings-input w-full has-leading-icon"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                  {visibleClients.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-muted/50">
                      <input
                        type="checkbox"
                        checked={assignedClientIds.has(c.id)}
                        onChange={() => toggleClient(c.id)}
                        className="w-4 h-4 rounded accent-primary"
                      />
                      <span className="text-sm text-foreground">{c.name}</span>
                    </label>
                  ))}
                  {visibleClients.length === 0 && (
                    <p className="px-3 py-3 text-xs text-muted-foreground text-center">검색 결과가 없습니다.</p>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-border">
          <button
            type="button"
            onClick={onResetPassword}
            className="text-xs text-blue-600 hover:text-blue-700 font-medium"
          >
            🔑 비밀번호 재설정
          </button>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onClose} disabled={saving}>취소</Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
