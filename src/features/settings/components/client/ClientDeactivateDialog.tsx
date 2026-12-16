// src/features/settings/components/client/ClientDeactivateDialog.tsx
// 대상자 비활성화 확인 창(설계 D4-01 · E17) — 내일부터의 근무·할 일과 켜진 반복 패턴 건수를 보이고, 함께 지울지 고른다(기본: 함께 지움).
// 패턴은 늘 끈다. 정리는 대상자를 지우기 **전에** 한다 — 도중에 멈추면 대상자는 그대로라 다시 누르면 남은 것만 센다.
// ⚠️ 오늘 근무는 지우지 않는다 — 이미 한 근무일 수 있다(정산에 쓰인다). 지난 근무·할 일도 그대로다.
"use client";
import { useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import toast from "react-hot-toast";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { deleteClient } from "@/services/client.service";
import {
  ClientCleanupError,
  cleanUpClientFollowUps,
  countClientFollowUps,
  type ClientCleanupDone,
  type ClientFollowUps,
} from "@/services/client-cleanup.service";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import type { Client } from "@/types";

/** 끝낸 정리를 한 줄로 — 아무것도 안 했으면 빈 문자열. */
export function describeClientCleanup(done: ClientCleanupDone): string {
  const parts = [
    done.schedulesDeleted > 0 ? `근무 ${done.schedulesDeleted}건` : "",
    done.todosDeleted > 0 ? `할 일 ${done.todosDeleted}건` : "",
  ].filter(Boolean);
  const removed = parts.length > 0 ? `${parts.join("·")}을 지웠고` : "";
  const patterns = done.patternsOff > 0 ? `반복 패턴 ${done.patternsOff}개를 껐습니다` : "";
  if (removed && patterns) return `${removed} ${patterns}.`;
  if (removed) return `${removed.replace(/고$/, "습니다")}.`;
  return patterns ? `${patterns}.` : "";
}

export function ClientDeactivateDialog({
  client,
  onClose,
  onDeactivated,
  now = () => new Date(),
}: {
  client: Client;
  onClose: () => void;
  onDeactivated: () => void;
  /** 시험용 — '내일'의 기준 */
  now?: () => Date;
}) {
  const [fromDate] = useState(() => format(addDays(now(), 1), "yyyy-MM-dd"));
  const [counts, setCounts] = useState<ClientFollowUps | null>(null);
  const [countFailed, setCountFailed] = useState(false);
  const [removeRecords, setRemoveRecords] = useState(true);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let cancelled = false;
    countClientFollowUps(client.id, fromDate)
      .then((result) => { if (!cancelled) setCounts(result); })
      .catch(() => { if (!cancelled) setCountFailed(true); });
    return () => { cancelled = true; };
  }, [client.id, fromDate]);

  const handleConfirm = async () => {
    setRunning(true);
    let done: ClientCleanupDone = { patternsOff: 0, schedulesDeleted: 0, todosDeleted: 0 };
    try {
      done = await cleanUpClientFollowUps(client.id, fromDate, { removeRecords, known: counts });
    } catch (error) {
      const partial = error instanceof ClientCleanupError ? describeClientCleanup(error.done) : "";
      const reason = error instanceof ClientCleanupError ? error.reason : error;
      toast.error([
        "정리하다 멈춰 비활성화하지 않았습니다.",
        partial,
        apiErrorText(reason, ""),
        "다시 누르면 남은 것만 정리합니다.",
      ].filter(Boolean).join(" "));
      setRunning(false);
      return;
    }
    try {
      await deleteClient(client.id);
    } catch (error) {
      const partial = describeClientCleanup(done);
      toast.error([partial, apiErrorText(error, "비활성화하지 못했습니다. 다시 시도해 주세요.")].filter(Boolean).join(" "));
      setRunning(false);
      return;
    }
    const partial = describeClientCleanup(done);
    toast.success(partial ? `비활성화했습니다. ${partial}` : "비활성화했습니다.");
    onDeactivated();
  };

  const tomorrow = `${Number(fromDate.slice(5, 7))}월 ${Number(fromDate.slice(8, 10))}일`;
  const records = counts ? counts.schedules + counts.todos : null;

  return (
    <Modal isOpen onClose={running ? () => {} : onClose} title={`"${client.name}" 비활성화`} dirty={false}>
      <div className="space-y-3 text-sm">
        <p className="text-muted-foreground">지난 근무·오늘 근무와 기록은 남습니다(정산에 쓰입니다). 비활성 대상자는 관리 화면의 &apos;비활성 대상자 보기&apos;에서 복구할 수 있습니다.</p>
        {counts ? (
          <ul className="rounded-lg border border-border px-3 py-2 space-y-1" aria-label="함께 정리할 것">
            <li>{tomorrow}부터의 근무 <strong>{counts.schedules}건</strong> · 할 일 <strong>{counts.todos}건</strong></li>
            <li>켜진 반복 패턴 <strong>{counts.activePatterns}개</strong> — 비활성화하면 끕니다</li>
          </ul>
        ) : countFailed ? (
          <p role="alert" className="text-destructive">건수를 불러오지 못했습니다. 그래도 아래 선택대로 정리할 수 있습니다.</p>
        ) : (
          <p className="text-muted-foreground">건수를 세는 중…</p>
        )}
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={removeRecords}
            onChange={(event) => setRemoveRecords(event.target.checked)}
            disabled={running}
            className="mt-0.5"
          />
          <span>
            {tomorrow}부터의 근무·할 일도 함께 지웁니다(추천)
            {!removeRecords && records !== 0 && (
              <span className="block text-xs text-amber-700">
                지우지 않으면 화면에서는 사라지지만 그 인력의 겹침 판정·가산·급여에는 계속 들어갑니다.
              </span>
            )}
          </span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button size="sm" variant="secondary" onClick={onClose} disabled={running}>취소</Button>
          <Button size="sm" onClick={handleConfirm} disabled={running}>{running ? "정리하는 중..." : "비활성화"}</Button>
        </div>
      </div>
    </Modal>
  );
}
