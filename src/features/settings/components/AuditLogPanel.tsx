// src/features/settings/components/AuditLogPanel.tsx
"use client";
import { useEffect, useMemo, useState } from "react";
import { subscribeRecentAuditLogs } from "@/services/audit-log.service";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { formatAuditAction, formatAuditSummary, formatAuditTimestamp } from "@/features/settings/components/auditLogView";
import type { AuditLog } from "@/domain/audit/auditLog";

/** 리소스 대분류 필터 — 액션 문자열의 접두어로 묶는다 */
const RESOURCE_FILTERS = [
  { value: "", label: "전체 유형" },
  { value: "schedule", label: "근무" },
  { value: "client", label: "대상자" },
  { value: "todo", label: "할일" },
  { value: "pattern", label: "패턴" },
  { value: "houseCoach", label: "주거코치" },
  { value: "staffAttendance", label: "근태" },
  { value: "admin", label: "계정/관리" },
  { value: "user", label: "가입" },
  { value: "settings", label: "설정" },
] as const;

export function AuditLogPanel() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("");

  useEffect(() => subscribeRecentAuditLogs(setLogs), []);

  // 로드된 최근 100건 안에서 클라이언트 필터링 — 추가 읽기 없음
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter && !log.action.startsWith(actionFilter)) return false;
      if (!q) return true;
      const haystack = `${log.actorName} ${formatAuditAction(log.action)} ${formatAuditSummary(log)} ${log.resourceId}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-5">
      <SettingsPanelHeader
        title="변경 이력"
        description="최근 서버 작업 기록을 확인합니다 (최근 100건)"
      />

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="이름·내용으로 검색"
          className="settings-input sm:flex-1"
          aria-label="변경 이력 검색"
        />
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="settings-select sm:w-40"
          aria-label="작업 유형 필터"
        >
          {RESOURCE_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>{f.label}</option>
          ))}
        </select>
      </div>
      {(search || actionFilter) && (
        <p className="text-xs text-muted-foreground -mt-2">
          {filtered.length}건 일치 (최근 100건 내 검색)
        </p>
      )}

      <div className="border border-border rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            {logs.length === 0 ? "표시할 변경 이력이 없습니다." : "조건에 맞는 기록이 없습니다."}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((log) => (
              <div key={`${log.timestamp}-${log.resource}-${log.resourceId}`} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="inline-flex items-center rounded-md border border-border bg-muted px-2 py-1 text-xs font-medium text-foreground">
                    {formatAuditAction(log.action)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatAuditTimestamp(log.timestamp)}
                  </span>
                </div>
                <p className="text-sm text-foreground">{formatAuditSummary(log)}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {log.actorName} ({log.actorRole}) · {log.resource}/{log.resourceId}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
