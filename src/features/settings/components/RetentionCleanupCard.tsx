// src/features/settings/components/RetentionCleanupCard.tsx — 관리 › 데이터 '오래된 기록 정리'(설계 D8-06 · 실행 목록 E59)
// 보존 규칙이 생기기 전에 쌓인 문서를 한 번 정리한다 — 운영 스크립트 대신(운영자가 스크립트를 돌릴 수 없다, D10-07과 같은 이유).
// '세어 보기'(읽기만) → '정리하기'. 누를 때만 부른다.
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  retentionCountTotal,
  type RetentionCleanupCounts,
  type RetentionCleanupResponse,
} from "@/domain/admin/retentionCleanup";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import { applyRetentionCleanup, previewRetentionCleanup } from "@/services/retention.service";

const COUNT_LABELS: Array<[keyof RetentionCleanupCounts, string]> = [
  ["availabilityMonthsExpired", "보존 기간(1년)이 지난 근무 불가 기록(달 단위) — 지웁니다"],
  ["availabilityMonthsTagged", "남는 근무 불가 기록(달 단위) — 지울 날짜를 붙입니다"],
  ["staleRateLimitBuckets", "오래된 호출 제한 기록 — 지웁니다"],
  ["legacyMonthlyUsageCaches", "쓰지 않는 옛 이월 계산 결과 — 지웁니다"],
];

function CountList({ counts }: { counts: RetentionCleanupCounts }) {
  return (
    <ul className="space-y-1 text-sm text-foreground">
      {COUNT_LABELS.map(([key, label]) => (
        <li key={key} className="flex justify-between gap-4">
          <span>{label}</span>
          <span className="tabular-nums font-semibold">{counts[key].toLocaleString()}건</span>
        </li>
      ))}
    </ul>
  );
}

export function RetentionCleanupCard() {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<RetentionCleanupResponse | null>(null);
  const [result, setResult] = useState<RetentionCleanupResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (apply: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (apply) {
        setResult(await applyRetentionCleanup());
        setPreview(null);
      } else {
        setPreview(await previewRetentionCleanup());
        setResult(null);
      }
    } catch (caught) {
      setError(apiErrorText(caught, "기록을 정리하지 못했습니다. 잠시 후 다시 눌러 주세요."));
    } finally {
      setBusy(false);
    }
  };

  const nothingToDo = preview !== null && retentionCountTotal(preview.counts) === 0;

  return (
    <section className="bg-card border border-border rounded-xl p-5 space-y-4" aria-labelledby="retention-cleanup-title">
      <div>
        <h4 id="retention-cleanup-title" className="text-sm font-semibold text-foreground">오래된 기록 정리</h4>
        <p className="text-sm text-muted-foreground mt-1">
          근무 불가 기록은 그 달이 끝나고 1년이 지나면 지웁니다(개인 사정이라 짧게 둡니다). 그 규칙이 생기기 전에 쌓인 기록을 정리합니다 —
          먼저 &lsquo;세어 보기&rsquo;로 건수를 보고 &lsquo;정리하기&rsquo;를 누르세요. 보통 한 번이면 됩니다.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => void run(false)} disabled={busy}>
          {busy && !preview ? "세는 중…" : "세어 보기"}
        </Button>
        {preview && !nothingToDo && (
          <Button size="sm" onClick={() => void run(true)} disabled={busy}>
            {busy ? "정리하는 중…" : "정리하기"}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {preview && (nothingToDo ? (
        <p role="status" className="text-sm text-foreground">정리할 기록이 없습니다.</p>
      ) : (
        <div role="status" className="space-y-2">
          <p className="text-sm font-semibold text-foreground">정리할 기록</p>
          <CountList counts={preview.counts} />
          {preview.bucketsRemaining && (
            <p className="text-xs text-muted-foreground">호출 제한 기록이 더 있습니다 — 정리한 뒤 한 번 더 누르세요.</p>
          )}
        </div>
      ))}
      {result && (
        <div role="status" className="space-y-2">
          <p className="text-sm font-semibold text-foreground">
            {retentionCountTotal(result.counts) === 0 ? "정리할 기록이 없었습니다." : "정리했습니다."}
          </p>
          {retentionCountTotal(result.counts) > 0 && <CountList counts={result.counts} />}
          {result.bucketsRemaining && (
            <p className="text-sm text-foreground">호출 제한 기록이 더 남았습니다 — &lsquo;세어 보기&rsquo;부터 한 번 더 하세요.</p>
          )}
        </div>
      )}
    </section>
  );
}
