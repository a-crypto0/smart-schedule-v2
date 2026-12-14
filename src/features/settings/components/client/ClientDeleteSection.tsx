// src/features/settings/components/client/ClientDeleteSection.tsx
// 대상자 편집의 삭제 칸(관리자) — 비활성화(이력 보존, 확인 창 `ClientDeactivateDialog`)와 완전 삭제(이력이 전혀 없을 때만).
"use client";

export function ClientDeleteSection({
  deleting,
  onDeactivate,
  onHardDelete,
}: {
  deleting: boolean;
  onDeactivate: () => void;
  onHardDelete: () => void;
}) {
  return (
    <div className="pt-3 border-t border-border space-y-2">
      <p className="text-xs font-medium text-muted-foreground">삭제</p>
      <div className="flex gap-2">
        <button
          onClick={onDeactivate}
          disabled={deleting}
          className="flex-1 text-xs px-3 py-2 rounded-lg border border-border text-foreground hover:bg-muted disabled:opacity-50 transition-colors"
        >
          비활성화 (이력 보존)
        </button>
        <button
          onClick={onHardDelete}
          disabled={deleting}
          className="flex-1 text-xs px-3 py-2 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 disabled:opacity-50 transition-colors"
        >
          완전 삭제
        </button>
      </div>
      <p className="text-xs text-muted-foreground">완전 삭제는 근무·할일·패턴 이력이 전혀 없을 때만 가능합니다(잘못 추가한 대상자 정리용).</p>
    </div>
  );
}
