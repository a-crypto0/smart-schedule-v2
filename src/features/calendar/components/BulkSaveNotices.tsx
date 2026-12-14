// src/features/calendar/components/BulkSaveNotices.tsx
// 일괄 패널의 적용 전 안내 두 줄 — 나눠 저장(`chunkedSaveNotice`)과 하루 읽기 한도(`readQuotaNotice`, 설계 D7-05 — 막지 않는다).
export function BulkSaveNotices({ notice, quotaNotice }: { notice: string | null; quotaNotice: string | null }) {
  return (
    <>
      {notice && <p className="text-xs text-gray-500" role="status">{notice}</p>}
      {quotaNotice && (
        <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800" role="status">{quotaNotice}</p>
      )}
    </>
  );
}
