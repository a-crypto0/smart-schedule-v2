"use client";
import { useEffect, useState } from "react";
import { subscribeRecentAuditLogs } from "@/services/audit-log.service";
import { formatAuditAction, formatAuditSummary, formatAuditTimestamp } from "@/utils/auditLogView";
import type { AuditLog } from "@/utils/auditLog";

export function AuditLogPanel() {
  const [logs, setLogs] = useState<AuditLog[]>([]);

  useEffect(() => subscribeRecentAuditLogs(setLogs), []);

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-semibold text-foreground">감사 로그</h3>
        <p className="text-sm text-muted-foreground mt-0.5">
          최근 서버 작업 기록을 확인합니다
        </p>
      </div>

      <div className="border border-border rounded-xl overflow-hidden">
        {logs.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">
            표시할 감사 로그가 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {logs.map((log) => (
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
