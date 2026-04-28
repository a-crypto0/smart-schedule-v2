// src/components/modals/PrintModal.tsx
"use client";
import { useState } from "react";
import { generateCalendarPDF } from "@/utils/calendar-print";
import toast from "react-hot-toast";
import type { Schedule, Todo, HouseCoachShift, Client } from "@/types";

interface PrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  schedules: Schedule[];
  todos: Todo[];
  coachShifts: HouseCoachShift[];
  clients: Client[];
}

export function PrintModal({
  isOpen,
  onClose,
  year,
  month,
  schedules,
  todos,
  coachShifts,
  clients,
}: PrintModalProps) {
  const [selectedClients, setSelectedClients] = useState<string[]>([]);
  const [options, setOptions] = useState({
    includeSchedules: true,
    includeTodos: false,
    includeCoachShifts: false,
  });
  const [generating, setGenerating] = useState(false);

  const handleClientToggle = (clientId: string) => {
    setSelectedClients((prev) =>
      prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId]
    );
  };

  const handleExport = async () => {
    setGenerating(true);
    try {
      await generateCalendarPDF({
        year,
        month,
        schedules: options.includeSchedules ? schedules : [],
        todos: options.includeTodos ? todos : [],
        coachShifts: options.includeCoachShifts ? coachShifts : [],
        clients,
        filteredClientIds: selectedClients.length > 0 ? selectedClients : undefined,
      });
      toast.success("PDF가 다운로드되었습니다.");
      onClose();
    } catch (error) {
      toast.error("PDF 생성 중 오류가 발생했습니다.");
      console.error(error);
    } finally {
      setGenerating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
      <div className="bg-white rounded-lg shadow-lg max-w-lg w-full max-h-[90vh] overflow-y-auto p-6">
        <h2 className="text-lg font-semibold mb-4">달력 내보내기 (PDF/인쇄)</h2>

        {/* 범위 선택 */}
        <fieldset className="mb-4 p-3 border rounded bg-gray-50">
          <legend className="font-medium text-sm">기간</legend>
          <label className="flex gap-2 mt-2">
            <input type="radio" name="range" defaultChecked readOnly />
            <span>
              현재월 ({year}년 {month}월)
            </span>
          </label>
        </fieldset>

        {/* 대상자 필터 */}
        <fieldset className="mb-4 p-3 border rounded bg-gray-50">
          <legend className="font-medium text-sm">대상자</legend>
          <label className="flex gap-2 mt-2">
            <input
              type="radio"
              name="client"
              checked={selectedClients.length === 0}
              onChange={() => setSelectedClients([])}
            />
            <span>전체</span>
          </label>
          {clients.filter((c) => c.isActive).map((c) => (
            <label key={c.id} className="flex gap-2 mt-1">
              <input
                type="checkbox"
                checked={selectedClients.includes(c.id)}
                onChange={() => handleClientToggle(c.id)}
              />
              <span className="text-sm">{c.name}</span>
            </label>
          ))}
        </fieldset>

        {/* 포함 항목 */}
        <fieldset className="mb-4 p-3 border rounded bg-gray-50">
          <legend className="font-medium text-sm">포함 항목</legend>
          <label className="flex gap-2 mt-2">
            <input
              type="checkbox"
              checked={options.includeSchedules}
              onChange={(e) =>
                setOptions({ ...options, includeSchedules: e.target.checked })
              }
            />
            <span className="text-sm">근무 일정</span>
          </label>
          <label className="flex gap-2 mt-1">
            <input
              type="checkbox"
              checked={options.includeTodos}
              onChange={(e) =>
                setOptions({ ...options, includeTodos: e.target.checked })
              }
            />
            <span className="text-sm">할일</span>
          </label>
          <label className="flex gap-2 mt-1">
            <input
              type="checkbox"
              checked={options.includeCoachShifts}
              onChange={(e) =>
                setOptions({ ...options, includeCoachShifts: e.target.checked })
              }
            />
            <span className="text-sm">주거코치 근무</span>
          </label>
        </fieldset>

        {/* 버튼 */}
        <div className="flex gap-2 mt-6">
          <button
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 rounded text-gray-600 hover:bg-gray-100 flex-1 text-sm"
          >
            취소
          </button>
          <button
            onClick={handleExport}
            disabled={generating}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 flex-1 text-sm"
          >
            {generating ? "생성 중..." : "내보내기"}
          </button>
        </div>
      </div>
    </div>
  );
}
