// src/components/settings/PatternList.tsx
"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { PatternModal } from "./PatternModal";
import { subscribePatterns, togglePatternActive } from "@/services/pattern.service";
import { subscribeClients, subscribeWorkers } from "@/services/settings.service";
import { useAuth } from "@/lib/auth-context";
import { getAssignedClients } from "@/utils/permissions";
import toast from "react-hot-toast";
import type { Pattern, Client, Worker } from "@/types";

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];
const SERVICE_ORDER: Record<string, number> = {
  "활동지원": 1,
  "주간활동": 2,
  "장기요양": 3,
};

export function PatternList() {
  const { user, isAdmin } = useAuth();
  const [patterns, setPatterns] = useState<Pattern[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [editTarget, setEditTarget] = useState<Pattern | null | "new">(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const clientsRef = useRef<Client[]>([]);

  useEffect(() => {
    return subscribeClients((updated) => {
      clientsRef.current = updated;
      setClients(updated);
    });
  }, []);

  useEffect(() => {
    const assignedClients = isAdmin() ? [] : getAssignedClients(user, clientsRef.current).map((c) => c.id);
    const unsubs = [
      subscribePatterns(setPatterns, isAdmin() ? undefined : { role: user?.role, assignedClients }),
      subscribeWorkers((all) => setWorkers(all.filter((w) => w.role === "worker"))),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user, isAdmin]);

  useEffect(() => {
    const saved = localStorage.getItem("patternGroupState");
    if (saved) {
      try {
        setExpandedGroups(JSON.parse(saved));
      } catch {
        // ignore parse errors
      }
    }
  }, []);

  const toggleGroupExpanded = (clientId: string) => {
    const updated = { ...expandedGroups, [clientId]: !expandedGroups[clientId] };
    setExpandedGroups(updated);
    localStorage.setItem("patternGroupState", JSON.stringify(updated));
  };

  const handleToggle = async (p: Pattern) => {
    try {
      await togglePatternActive(p.id, !p.isActive);
    } catch {
      toast.error("변경 중 오류가 발생했습니다.");
    }
  };

  // 클라이언트별 그룹화 및 정렬
  const grouped = patterns.reduce((acc, p) => {
    if (!acc[p.clientId]) acc[p.clientId] = [];
    acc[p.clientId].push(p);
    return acc;
  }, {} as Record<string, Pattern[]>);

  Object.keys(grouped).forEach((clientId) => {
    grouped[clientId].sort((a, b) => {
      const aOrder = SERVICE_ORDER[a.service] ?? 999;
      const bOrder = SERVICE_ORDER[b.service] ?? 999;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return 0;
    });
  });

  const sortedGroupKeys = Object.keys(grouped).sort((a, b) => {
    const clientA = clients.find((c) => c.id === a);
    const clientB = clients.find((c) => c.id === b);
    const nameA = clientA?.name || "";
    const nameB = clientB?.name || "";
    return nameA.localeCompare(nameB, "ko");
  });

  const totalPatterns = patterns.length;
  const activePatterns = patterns.filter(p => p.isActive).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold text-foreground">근무 패턴</h3>
          <p className="text-sm text-muted-foreground mt-0.5">
            총 {totalPatterns}개 패턴 (활성 {activePatterns}개)
          </p>
        </div>
        <Button size="sm" onClick={() => setEditTarget("new")}>
          + 패턴 추가
        </Button>
      </div>

      {/* Pattern List */}
      {patterns.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center border border-dashed border-border rounded-xl">
          <svg className="w-12 h-12 text-muted-foreground/30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <p className="text-sm text-muted-foreground">등록된 패턴이 없습니다</p>
          <p className="text-xs text-muted-foreground/70 mt-1">패턴을 추가하여 자동으로 근무를 생성하세요</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedGroupKeys.map((clientId) => {
            const groupPatterns = grouped[clientId];
            const client = clients.find((c) => c.id === clientId);
            const clientName = client?.name || groupPatterns[0]?.clientName || "미정";
            const isExpanded = expandedGroups[clientId] !== false;
            const patternCount = groupPatterns.length;
            const activeCount = groupPatterns.filter(p => p.isActive).length;

            return (
              <div key={clientId} className="rounded-xl border border-border overflow-hidden bg-card">
                <button
                  onClick={() => toggleGroupExpanded(clientId)}
                  className="w-full flex items-center justify-between bg-muted/50 hover:bg-muted px-4 py-3 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-5 h-5 inline-flex items-center justify-center text-muted-foreground transition-transform duration-200 ${
                        isExpanded ? "" : "-rotate-90"
                      }`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </span>
                    <span className="font-medium text-foreground">{clientName}</span>
                    <span className="text-xs text-muted-foreground">
                      {patternCount}개 패턴 ({activeCount}개 활성)
                    </span>
                  </div>
                </button>
                {isExpanded && (
                  <ul className="divide-y divide-border">
                    {groupPatterns.map((p) => (
                      <li
                        key={p.id}
                        className={`flex items-center justify-between px-4 py-3 ${
                          p.isActive ? "bg-card" : "bg-muted/30 opacity-60"
                        }`}
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          {/* Day badges */}
                          <div className="flex gap-0.5 shrink-0">
                            {(Array.isArray(p.dayOfWeek) ? p.dayOfWeek : [p.dayOfWeek]).map((d) => (
                              <span
                                key={d}
                                className={`w-6 h-6 flex items-center justify-center text-[10px] font-bold rounded-full ${
                                  d === 0 
                                    ? "bg-red-100 text-red-600" 
                                    : d === 6 
                                      ? "bg-blue-100 text-blue-600" 
                                      : "bg-primary/10 text-primary"
                                }`}
                              >
                                {DAY_LABELS[d]}
                              </span>
                            ))}
                          </div>
                          {/* Info */}
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate text-sm">{p.service}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              {p.workerName} · {p.startTime}~{p.endTime}
                              {p.skipHolidays && (
                                <span className="ml-1 text-amber-600">· 공휴일 제외</span>
                              )}
                              {p.isOvernightEnd && (
                                <span className="ml-1 text-purple-600">· 야간</span>
                              )}
                            </p>
                          </div>
                        </div>
                        {/* Actions */}
                        <div className="flex items-center gap-2 ml-3 shrink-0">
                          <button
                            onClick={() => handleToggle(p)}
                            className={`text-xs px-2.5 py-1 rounded-full border transition-all duration-200 ${
                              p.isActive
                                ? "border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                                : "border-border text-muted-foreground hover:bg-muted"
                            }`}
                          >
                            {p.isActive ? "활성" : "비활성"}
                          </button>
                          <button
                            onClick={() => setEditTarget(p)}
                            className="text-xs text-primary hover:underline font-medium"
                          >
                            수정
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editTarget !== null && (
        <PatternModal
          pattern={editTarget === "new" ? null : editTarget}
          clients={clients}
          workers={workers}
          user={user}
          onClose={() => setEditTarget(null)}
        />
      )}
    </div>
  );
}
