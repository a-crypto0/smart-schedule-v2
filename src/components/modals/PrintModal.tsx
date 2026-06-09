// src/components/modals/PrintModal.tsx
"use client";

interface PrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  onPdf: () => void;
  onPrint: () => void;
}

export function PrintModal({ isOpen, onClose, year, month, onPdf, onPrint }: PrintModalProps) {
  if (!isOpen) return null;

  return (
    <div className="no-print fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
      <div className="bg-white rounded-lg shadow-lg w-96 max-w-[calc(100vw-2rem)] p-6">
        <h2 className="text-base font-semibold mb-2">근무표 내보내기</h2>
        <p className="text-sm text-gray-500 mb-1">
          {year}년 {month}월 근무표를 A4 가로 형식으로 내보냅니다.
        </p>
        <p className="text-xs text-gray-400 mb-6">
          PDF 파일로 바로 저장하거나 브라우저 인쇄창을 열 수 있습니다.
        </p>
        <div className="grid gap-2">
          <button
            onClick={onPdf}
            className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 text-sm font-medium"
          >
            PDF 파일 저장
          </button>
          <button
            onClick={onPrint}
            className="px-4 py-2 border border-gray-300 rounded text-gray-700 hover:bg-gray-100 text-sm font-medium"
          >
            인쇄 열기
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-500 hover:text-gray-700 text-sm"
          >
            취소
          </button>
        </div>
      </div>
    </div>
  );
}
