// src/components/modals/PrintModal.tsx
"use client";

interface PrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  onExport: () => void;
}

export function PrintModal({ isOpen, onClose, year, month, onExport }: PrintModalProps) {
  if (!isOpen) return null;

  return (
    <div className="no-print fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
      <div className="bg-white rounded-lg shadow-lg w-80 p-6">
        <h2 className="text-base font-semibold mb-2">달력 인쇄 / PDF 저장</h2>
        <p className="text-sm text-gray-500 mb-1">
          {year}년 {month}월 달력을 인쇄합니다.
        </p>
        <p className="text-xs text-gray-400 mb-6">
          브라우저 인쇄 창에서 <strong>PDF로 저장</strong>을 선택하면 파일로 내보낼 수 있습니다.
        </p>
        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 rounded text-gray-600 hover:bg-gray-100 flex-1 text-sm"
          >
            취소
          </button>
          <button
            onClick={onExport}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 flex-1 text-sm"
          >
            인쇄하기
          </button>
        </div>
      </div>
    </div>
  );
}
