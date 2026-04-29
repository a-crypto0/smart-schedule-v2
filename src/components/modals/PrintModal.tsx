// src/components/modals/PrintModal.tsx
"use client";
import { useState } from "react";

interface PrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  onExport: () => Promise<void>;
}

export function PrintModal({ isOpen, onClose, year, month, onExport }: PrintModalProps) {
  const [generating, setGenerating] = useState(false);

  const handleExport = async () => {
    setGenerating(true);
    try {
      await onExport();
    } finally {
      setGenerating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
      <div className="bg-white rounded-lg shadow-lg w-80 p-6">
        <h2 className="text-base font-semibold mb-2">달력 내보내기 (PDF)</h2>
        <p className="text-sm text-gray-500 mb-6">
          {year}년 {month}월 달력을 현재 화면 그대로 PDF로 저장합니다.
        </p>
        <div className="flex gap-2">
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
