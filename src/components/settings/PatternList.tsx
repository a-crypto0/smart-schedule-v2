// src/components/settings/PatternList.tsx
"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { PatternModal } from "./PatternModal";
import { subscribePatterns, togglePatternActive } from "@/services/pattern.service";
import { subscribeClients, subscribeWorkers } from "@/services/settings.service";
import { useAuth } from "@/lib/auth-context";
import toast from "react-hot-toast";
import type { Pattern, Client, Worker } from "@/types";

const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

export function PatternList() {
  const { user } = useAuth();
  const [patterns, setPatterns] = useState<Pattern[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [editTarget, setEditTarget] = useState<Pattern | null | "new">(null);

  useEffect(() => {
    const unsubs = [
      subscribePatterns(setPatterns),
      subscribeClients(setClients),
      subscribeWorkers((all) => setWorkers(all.filter((w) => w.role === "worker"))),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const handleToggle = async (p: Pattern) => {
    try {
      await togglePatternActive(p.id, !p.isActive);
    } catch {
      toast.error("변경 중 오류가 발생했습니다.");
    }
  };

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-gray-700">근무 패턴</h2>
        <Button size="sm" onClick={() => setEditTarget("new")}>+ 패턴 추가</Button>
      </div>
      <ul className="space-y-2">
        {patterns.length === 0 && (
          <li className="text-xs text-gray-400 py-4 text-center">등록된 패턴이 없습니다.</li>
        )}
        {patterns.map((p) => (
          <li
            key={p.id}
            className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${
              p.isActive ? "bg-white" : "bg-gray-50 opacity-60"
            }`}
          >
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="flex gap-0.5 shrink-0">
                {(Array.isArray(p.dayOfWeek) ? p.dayOfWeek : [p.dayOfWeek]).map((d) => (
                  <span key={d} className="w-6 h-6 flex items-center justify-center text-xs font-bold rounded-full bg-blue-100 text-blue-700">
                    {DAY_LABELS[d]}
                  </span>
                ))}
              </div>
              <div className="min-w-0">
                <p className="font-medium text-gray-800 truncate">
                  {p.clientName} · {p.service}
                </p>
                <p className="text-xs text-gray-500 truncate">
                  {p.workerName} · {p.startTime}~{p.endTime}
                  {p.skipHolidays && " · 공휴일 제외"}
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
