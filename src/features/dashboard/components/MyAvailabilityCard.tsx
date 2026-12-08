// src/features/dashboard/components/MyAvailabilityCard.tsx
// 지원인력 홈 '내 근무 불가' — 사회복지사가 받아 적은 내 근무 불가(날짜·시간·사유)와 매주 근무 가능 시간을 **읽기만** 한다(설계 D8-08).
// 열 때만 읽는다(`GET /api/worker-availability/mine` — 읽기 2 + 인증 1, 달을 넘길 때마다 다시). 고치는 길은 두지 않는다 — 근무 불가는
// 근무표를 짜는 사람이 관리 › 근무 불가에 적고, 본인은 틀린 것을 담당 사회복지사에게 알린다.
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { WEEKDAY_LABELS } from "@/constants";
import { hasRole } from "@/domain/access/roles";
import { blockTimeLabel, dayLabel, sortBlocks } from "@/domain/availability/unavailableBlocks";
import { pad2 } from "@/domain/shared/dateHelpers";
import { useAuth } from "@/lib/auth-context";
import { fetchMyAvailability } from "@/services/worker-availability.service";
import type { MyAvailability, WeeklyWindows } from "@/types";

/** 매주 근무 가능 시간 — 미설정(null)·모든 요일 불가(`{}`)·요일별 줄. 둘을 헷갈리면 뜻이 정반대가 된다(A6-003). */
export function weeklyLines(weekly: WeeklyWindows | null): string[] {
  if (weekly === null) return ["따로 정해 둔 요일·시간이 없어요. 언제든 근무할 수 있는 것으로 봐요."];
  if (Object.keys(weekly).length === 0) return ["모든 요일 근무 불가로 적혀 있어요."];
  return WEEKDAY_LABELS.map((label, day) => {
    const windows = weekly[day];
    return windows && windows.length > 0
      ? `${label} ${windows.map((window) => `${window.startTime}–${window.endTime}`).join(", ")}`
      : `${label} 근무 불가`;
  });
}

function MyAvailabilityModal({ onClose }: { onClose: () => void }) {
  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const monthKey = `${cursor.year}-${pad2(cursor.month)}`;
  const [data, setData] = useState<MyAvailability | null>(null);
  const [failed, setFailed] = useState(false);
  /** 달을 빠르게 넘기면 응답이 엇갈린다 — 마지막 요청만 반영한다. */
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setFailed(false);
    try {
      const next = await fetchMyAvailability(monthKey);
      if (seq === requestSeq.current) setData(next);
    } catch {
      if (seq === requestSeq.current) setFailed(true);
    }
  }, [monthKey]);

  useEffect(() => { void load(); }, [load]);

  const shift = (delta: number) => {
    const next = new Date(cursor.year, cursor.month - 1 + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() + 1 });
  };
  const fresh = data?.month === monthKey ? data : null;
  const navButton = "min-h-[44px] rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted";

  return (
    <Modal isOpen onClose={onClose} title="내 근무 불가">
      <div className="space-y-4 text-sm">
        <div className="flex items-center justify-between gap-2">
          <button type="button" className={navButton} onClick={() => shift(-1)}>이전 달</button>
          <span className="font-semibold">{cursor.year}년 {cursor.month}월</span>
          <button type="button" className={navButton} onClick={() => shift(1)}>다음 달</button>
        </div>

        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive">
            불러오지 못했습니다.
            <button type="button" className={navButton} onClick={() => { void load(); }}>다시 시도</button>
          </div>
        ) : !fresh ? (
          <p className="text-muted-foreground">불러오는 중…</p>
        ) : (
          <>
            <section className="space-y-1">
              <h3 className="font-semibold">{cursor.month}월 근무 불가</h3>
              {fresh.blocks.length === 0 ? (
                <p className="text-muted-foreground">{cursor.month}월에 적힌 근무 불가가 없어요.</p>
              ) : (
                <ul className="space-y-1">
                  {sortBlocks(fresh.blocks).map((block) => (
                    <li key={`${block.date}|${block.startTime ?? ""}`}>
                      {dayLabel(block.date)} · {blockTimeLabel(block)} ·{" "}
                      <span className={block.reason ? "" : "text-muted-foreground"}>{block.reason ?? "사유 없음"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">매주 근무 가능 시간</h3>
              <ul className="space-y-0.5">
                {weeklyLines(fresh.weekly).map((line) => <li key={line}>{line}</li>)}
              </ul>
            </section>
          </>
        )}

        <p className="text-xs text-muted-foreground">
          여기서는 고칠 수 없어요. 틀린 것이 있으면 담당 사회복지사에게 알려 주세요.
        </p>
      </div>
    </Modal>
  );
}

/** 지원인력 역할이 있을 때만 — 근무 불가를 적어 두는 대상이 지원인력이다. */
export function MyAvailabilityCard() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || !hasRole(user, "worker")) return null;

  return (
    <section className="space-y-2 rounded-xl border border-border/60 bg-card p-4">
      <h2 className="text-lg font-semibold text-foreground">내 근무 불가</h2>
      <p className="text-sm text-muted-foreground">사회복지사가 적어 둔 내 근무 불가 날짜와 사유를 확인해요.</p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-[44px] items-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
      >
        내 근무 불가 보기
      </button>
      {open && <MyAvailabilityModal onClose={() => setOpen(false)} />}
    </section>
  );
}
