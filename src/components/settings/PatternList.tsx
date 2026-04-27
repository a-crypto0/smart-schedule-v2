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

  // clients 구독을 독립 effect로 분리하여 무한 루프 방지
  useEffect(() => {
    return subscribeClients((updated) => {
      clientsRef.current = updated;
      setClients(updated);
    });
  }, []);

  useEffect(() => {
    // admin은 모든 클라이언트, staff/worker는 담당 클라이언트만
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

  // 각 그룹 내에서 서비스별 정렬
  Object.keys(grouped).forEach((clientId) => {
    grouped[clientId].sort((a, b) => {
      const aOrder = SERVICE_ORDER[a.service] ?? 999;
      const bOrder = SERVICE_ORDER[b.service] ?? 999;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return 0;
    });
  });

  // 클라이언트별로 정렬
  const sortedGroupKeys = Object.keys(grouped).sort((a, b) => {
    const clientA = clients.find((c) => c.id === a);
    const clientB = clients.find((c) => c.id === b);
    const nameA = clientA?.name || "";
    const nameB = clientB?.name || "";
    return nameA.localeCompare(nameB, "ko");
  });

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-gray-700">근무 패턴</h2>
        <Button size="sm" onClick={() => setEditTarget("new")}>+ 패턴 추가</Button>
      </div>
      {patterns.length === 0 ? (
        <div className="text-xs text-gray-400 py-4 text-center rounded-lg border border-gray-100">
          등록된 패턴이 없습니다.
        </div>
      ) : (
        <div className="space-y-2">
          {sortedGroupKeys.map((clientId) => {
            const groupPatterns = grouped[clientId];
            const client = clients.find((c) => c.id === clientId);
            // clients 배열에 없으면 패턴에서 clientName 가져오기
            const clientName = client?.name || groupPatterns[0]?.clientName || "미정";
            const isExpanded = expandedGroups[clientId] !== false; // default: expanded
            const patternCount = groupPatterns.length;

            return (
              <div key={clientId} className="border rounded-lg overflow-hidden">
                <button
                  onClick={() => toggleGroupExpanded(clientId)}
                  className="w-full flex items-center justify-between bg-gray-50 hover:bg-gray-100 px-3 py-2 text-sm transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-4 h-4 inline-flex items-center justify-center text-gray-400 transition-transform shrink-0 text-xs ${
                        isExpanded ? "" : "-rotate-90"
                      }`}
                    >
                      ▼
                    </span>
                    <span className="font-medium text-gray-800">
                      {clientName} ({patternCount})
                    </span>
                  </div>
                </button>
                {isExpanded && (
                  <ul className="divide-y">
                    {groupPatterns.map((p) => (
                      <li
                        key={p.id}
                        className={`flex items-center justify-between px-3 py-2 text-sm ${
                          p.isActive ? "bg-white" : "bg-gray-50 opacity-60"
                        }`}
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <div className="flex gap-0.5 shrink-0">
                            {(Array.isArray(p.dayOfWeek) ? p.dayOfWeek : [p.dayOfWeek]).map(
                              (d) => (
                                <span
                                  key={d}
                                  className="w-6 h-6 flex items-center justify-center text-xs font-bold rounded-full bg-blue-100 text-blue-700"
                                >
                                  {DAY_LABELS[d]}
                                </span>
                              )
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-gray-800 truncate">{p.service}</p>
                            <p className="text-xs text-gray-500 truncate">
                              {p.workerName} · {p.startTime}~{p.endTime}
                              {p.skipHolidays && " · 공휴일 제외"}
                              {p.isOvernightEnd && " · 야간"}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 ml-2 shrink-0">
                          <button
                            onClick={() => handleToggle(p)}
                            className={`text-xs px-2 py-0.5 rounded-full border transition-colors ${
                              p.isActive
                                ? "border-green-300 text-green-700 hover:bg-green-50"
                                : "border-gray-300 text-gray-500 hover:bg-gray-100"
                            }`}
                          >
                            {p.isActive ? "활성" : "비활성"}
                          </button>
                          <button
                            onClick={() => setEditTarget(p)}
                            className="text-xs text-blue-600 hover:underline"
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
    </section>
  );
}
