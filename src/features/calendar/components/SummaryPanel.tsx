// src/features/calendar/components/SummaryPanel.tsx
// 현황 패널 — 역할에 따라 워커/매니저 뷰로 분기하는 얇은 디스패처.
"use client";
import { useAuth } from "@/lib/auth-context";
import { isWorkerOnlyUser } from "@/domain/access/roles";
import { WorkerSummaryPanel } from "./summary/WorkerSummaryPanel";
import { ManagerSummaryPanel } from "./summary/ManagerSummaryPanel";
import type { Props } from "./summary/summaryShared";

// ── 메인 컴포넌트 (역할별 분기) ───────────────────────────────

/**
 * 현황 패널은 역할에 따라 목적이 다르다.
 * - 지원인력(worker-only): 본인이 이번 달 어느 대상자를 각각 몇시간 근무해 총 몇시간(급여)인지.
 * - 사회복지사/관리자/주거코치: 대상자별 한도·바우처 대비 배치 현황 + 인력별 가산(추가 수당) 시간.
 */
export function SummaryPanel(props: Props) {
  const { user } = useAuth();
  if (user && isWorkerOnlyUser(user)) {
    return <WorkerSummaryPanel {...props} workerId={user.uid} />;
  }
  return <ManagerSummaryPanel {...props} />;
}


