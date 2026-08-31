// src/features/calendar/components/ScenarioApplyModal.tsx
// 시나리오를 실제 근무표로 반영(적용)하기 전 확인 모달. 현재 필터 범위의 실제 근무를 시나리오 내용으로
// 교체함을 명시하고 추가/삭제/유지 건수를 미리 보여준다. 실제 교체는 부모가 서버 경로로 수행(재검증).
"use client";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

export function ScenarioApplyModal({
  isOpen,
  name,
  year,
  month,
  addedCount,
  removedCount,
  keptCount,
  scopeLabel,
  applying,
  onConfirm,
  onClose,
}: {
  isOpen: boolean;
  name: string;
  year: number;
  month: number;
  addedCount: number;
  removedCount: number;
  keptCount: number;
  scopeLabel: string;
  applying: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="시나리오를 실제 근무표로 반영">
      <div className="space-y-4 text-sm">
        <p className="leading-relaxed text-gray-700">
          <strong>{year}년 {month}월</strong>의 실제 근무표({scopeLabel})를 시나리오
          <strong> “{name}” </strong>에 맞춥니다. <strong>바뀐 것만</strong> 쓰고 그대로인
          근무는 건드리지 않습니다. 서버가 겹침·한도·가산을 다시 검증합니다.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-xs">
          <span>새로 추가 <strong className="text-green-600">{addedCount}건</strong></span>
          <span>삭제 <strong className="text-red-600">{removedCount}건</strong></span>
          <span>유지 <strong className="text-gray-700">{keptCount}건</strong> (건드리지 않음)</span>
        </div>
        {removedCount > 0 && (
          <p className="text-xs text-red-600">
            삭제 {removedCount}건은 시나리오에 없는 실제 근무입니다. 화면 필터를 걸고 시나리오를
            만들었다면, 걸러져 보이지 않던 근무가 여기 포함될 수 있으니 건수를 확인하세요.
          </p>
        )}
        <p className="text-xs text-gray-500">
          되돌리려면 반영 전 상태를 다른 시나리오로 먼저 저장해 두는 것을 권장합니다.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={applying}>취소</Button>
          <Button variant="primary" size="sm" onClick={onConfirm} disabled={applying}>
            {applying ? "반영 중…" : "실제로 반영"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
