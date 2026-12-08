// src/features/calendar/components/SummaryPanel.tsx
// 현황 패널 — 역할에 따라 워커/매니저 뷰로 분기하는 얇은 디스패처.
"use client";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { isWorkerOnlyUser, readsAsWorkerOnly } from "@/domain/access/roles";
import { buildClientNameMap, withCurrentClientNames } from "@/domain/client/clientName";
import { subscribeMyMonthSchedules } from "@/services/schedule.service";
import { WorkerSummaryPanel } from "./summary/WorkerSummaryPanel";
import { ManagerSummaryPanel } from "./summary/ManagerSummaryPanel";
import type { Props } from "./summary/summaryShared";
import type { Schedule } from "@/types";

// ── 메인 컴포넌트 (역할별 분기) ───────────────────────────────

/**
 * 현황 패널은 역할에 따라 목적이 다르다.
 * - 지원인력 본인 요약: 본인이 이번 달 어느 대상자를 각각 몇시간 근무해 총 몇시간(급여)인지.
 *   대상자 한도·바우처를 읽지 못하는 계정(`readsAsWorkerOnly` — 지원인력 전용, 주거코치+지원인력 겸직)이 본다.
 *   겸직에게 매니저 뷰를 주면 배정이 전부 '—'인 표만 남는다 — 겸직은 본인 요약만 보면 된다(업무 결정 2026-11-10).
 * - 사회복지사/관리자/주거코치 전용: 대상자별 한도·바우처 대비 배치 현황 + 인력별 가산(추가 수당) 시간.
 *   주거코치 전용은 본인 지원인력 근무가 없어 그대로 둔다(검색으로 연 대상자의 사용 현황).
 */
export function SummaryPanel(props: Props) {
  const { user } = useAuth();
  if (user && readsAsWorkerOnly(user)) {
    // 지원인력 전용은 근무표가 이미 본인 월 근무(worker 축 `/api/schedules/mine`)를 받았다 — 그대로 쓴다.
    // 겸직은 근무표가 고른 대상자 축이라 본인 월 근무를 따로 받는다(아래).
    return isWorkerOnlyUser(user)
      ? <WorkerSummaryPanel {...props} workerId={user.uid} />
      : <OwnMonthWorkerSummaryPanel {...props} workerId={user.uid} />;
  }
  return <ManagerSummaryPanel {...props} />;
}

/** 겸직 본인 월 근무 — 받은 결과 또는 실패를 어느 달 것인지(`key`)와 함께 둔다. */
type OwnMonthResult = { key: string; schedules: Schedule[] } | { key: string; failed: true };

/**
 * 주거코치+지원인력 겸직의 본인 요약.
 *
 * 근무표는 이 계정에게 **고른 대상자**의 근무(`/api/schedules/by-clients`)를 준다. 그것으로 집계하면 '이번 달 총
 * 근무'가 고른 대상자에 따라 달라지고, 아무도 고르지 않았으면 근무가 있어도 '기록이 없습니다'가 된다.
 * 지원인력 전용과 같은 본인 월 근무(`/api/schedules/mine` — 탭 메모리 10분)를 **패널이 열려 있는 동안만** 받는다.
 * 주거코치 근무(`houseCoachShifts`)는 다른 컬렉션이라 여기 들어오지 않는다 — 지원인력 근무만 센다.
 *
 * 받기가 실패하면 '불러오는 중'에 머물지 않고 못 받았다고 알린다(A6-004와 같은 부류). 이미 받은 달을
 * 화면 복귀 때 다시 받다 실패하면 받아 둔 숫자를 그대로 둔다(토스트가 실패를 알린다).
 * 대상자 이름은 근무 문서에 복사 저장돼 개명을 따라가지 않는다 — 근무표는 `namedSchedules` 한 곳에서
 * 현재 이름으로 바꾸지만 이 패널은 그 경로를 지나지 않으므로 여기서 같은 변환을 한다.
 */
function OwnMonthWorkerSummaryPanel(props: Props & { workerId: string }) {
  const { workerId, year, month, clients } = props;
  const key = `${workerId}:${year}-${month}`;
  // 받은 결과에 어느 달 것인지를 함께 둔다 — 달을 넘기면 새 결과가 올 때까지 지난달 숫자를 보이지 않는다.
  const [loaded, setLoaded] = useState<OwnMonthResult | null>(null);
  useEffect(
    () => subscribeMyMonthSchedules(
      workerId, year, month,
      (schedules) => setLoaded({ key, schedules }),
      () => setLoaded((prev) => (prev?.key === key && "schedules" in prev ? prev : { key, failed: true })),
    ),
    [workerId, year, month, key],
  );
  const current = loaded?.key === key ? loaded : null;
  const rawSchedules = current && "schedules" in current ? current.schedules : null;
  const clientNameById = useMemo(() => buildClientNameMap(clients), [clients]);
  const schedules = useMemo(
    () => (rawSchedules ? withCurrentClientNames(rawSchedules, clientNameById) : null),
    [rawSchedules, clientNameById],
  );
  const failed = current !== null && "failed" in current;
  return (
    <WorkerSummaryPanel
      {...props}
      schedules={schedules ?? []}
      loading={current === null}
      loadFailed={failed}
    />
  );
}
