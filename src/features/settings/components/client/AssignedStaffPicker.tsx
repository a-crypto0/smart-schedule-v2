// src/features/settings/components/client/AssignedStaffPicker.tsx
// 대상자 편집의 "담당자" 배정 — 150명 체크박스에서 한 명을 찾아 고르는 화면.
//
// 예전에는 활성 인력 전원을 역할별로 한 줄씩 흘려 놓기만 했다. 20명일 때는 읽혔지만
// 150명이 되자 세 가지가 동시에 무너졌다:
//   ① 찾기 — 눈으로 훑는 것 말고는 방법이 없다.
//   ② 확인 — 이미 배정한 사람이 그 150개 사이에 흩어져 있어 "누가 담당인지" 안 보인다.
//   ③ 해제 — 빼려면 그 사람을 다시 찾아야 한다.
// 그래서 셋을 각각 담당하는 세 조각으로 나눴다: 검색 입력(초성 지원) · 선택 칩 줄 ·
// 높이를 묶은 후보 목록. 저장 규칙은 손대지 않았다 — 여기는 고르는 방법만 바꾼다.
"use client";
import { useMemo, useState } from "react";
import { hasRole } from "@/domain/access/roles";
import { matchesNameQuery } from "@/domain/shared/nameSearch";
import { ROLE_LABELS } from "@/constants";
import type { AppUser } from "@/types";
import { typeAsHangul } from "@/domain/shared/hangulTyping";

/** 후보 목록에 담는 역할 — 겸직(staff+worker)은 예전처럼 두 줄 모두에 나온다. */
const CANDIDATE_ROLES = ["staff", "worker"] as const;

export function AssignedStaffPicker({
  staffList,
  assignedIds,
  onToggle,
}: {
  staffList: AppUser[];
  assignedIds: Set<string>;
  onToggle: (uid: string) => void;
}) {
  const [query, setQuery] = useState("");

  // 이름 순은 구독이 이미 맞춰 준다(subscribeStaffAndWorkers) — 여기서는 활성만 남긴다.
  const activeStaff = useMemo(
    () => staffList.filter((u) => u.isActive !== false && !!u.uid),
    [staffList],
  );

  // 배정된 사람은 후보 목록이 아니라 위쪽 칩 줄에서 본다 — 검색어와 무관하게 항상 보여야
  // "지금 누가 담당인지"와 "빼기"가 한 자리에서 끝난다.
  const assigned = useMemo(
    () => activeStaff.filter((u) => assignedIds.has(u.uid!)),
    [activeStaff, assignedIds],
  );

  const groups = useMemo(
    () =>
      CANDIDATE_ROLES.map((role) => ({
        role,
        members: activeStaff.filter((u) => hasRole(u, role) && matchesNameQuery(u.name ?? "", query)),
      })).filter((group) => group.members.length > 0),
    [activeStaff, query],
  );

  // 겸직은 두 줄에 나오므로 "결과 n명"과 Enter 단축키는 uid로 센다.
  const matchedIds = useMemo(
    () => new Set(groups.flatMap((group) => group.members.map((u) => u.uid!))),
    [groups],
  );
  const onlyMatchId = matchedIds.size === 1 ? [...matchedIds][0] : undefined;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <svg
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" />
          </svg>
          <input
            value={query}
            onChange={(event) => setQuery(typeAsHangul(event.target.value))}
            lang="ko"
            onKeyDown={(event) => {
              // 딱 한 명만 남았으면 Enter로 바로 체크한다 — "ㄱㄱㅅ" + Enter가 가장 빠른 길이다.
              if (event.key === "Enter" && onlyMatchId) {
                event.preventDefault();
                onToggle(onlyMatchId);
                setQuery("");
              }
            }}
            placeholder="이름 또는 초성으로 찾기 (예: ㄱㄱㅅ)"
            aria-label="담당자 이름 검색"
            className="settings-input has-leading-icon has-trailing-icon w-full"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="검색어 지우기"
              className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <svg className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
        <span className="shrink-0 text-muted-foreground">
          {query ? `검색 ${matchedIds.size}명` : `전체 ${activeStaff.length}명`} · 배정 {assigned.length}명
        </span>
      </div>

      {assigned.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">배정됨</span>
          {assigned.map((u) => (
            <button
              key={u.uid}
              type="button"
              onClick={() => onToggle(u.uid!)}
              title={`${u.name} 담당 해제`}
              className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 py-0.5 pl-2 pr-1.5 text-foreground hover:bg-primary/20"
            >
              {u.name}
              <svg className="size-3 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              <span className="sr-only">담당 해제</span>
            </button>
          ))}
        </div>
      )}

      {/* 후보 목록은 높이를 묶어 둔다 — 150명이 그대로 펼쳐지면 아래 한도 입력이 화면 밖으로 밀린다. */}
      <div className="max-h-56 overflow-auto rounded-lg border border-border p-2 custom-scrollbar">
        {groups.length === 0 ? (
          <p className="px-1 py-2 text-muted-foreground">
            {activeStaff.length === 0 ? "배정할 수 있는 인력이 없습니다." : `"${query.trim()}"에 해당하는 인력이 없습니다.`}
          </p>
        ) : (
          groups.map((group) => (
            <div key={group.role} className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 last:mb-0">
              <span className="w-16 shrink-0 text-muted-foreground">{ROLE_LABELS[group.role]}</span>
              {group.members.map((u) => (
                <label key={u.uid} className="flex min-h-[28px] cursor-pointer select-none items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={assignedIds.has(u.uid!)}
                    onChange={() => onToggle(u.uid!)}
                    className="size-4 rounded accent-primary"
                  />
                  <span className={assignedIds.has(u.uid!) ? "text-foreground" : "text-muted-foreground"}>{u.name}</span>
                </label>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
