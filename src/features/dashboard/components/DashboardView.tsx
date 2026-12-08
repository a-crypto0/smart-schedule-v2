// src/features/dashboard/components/DashboardView.tsx
"use client";
import { useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ko } from "date-fns/locale";
import { NextShiftHero } from "./NextShiftHero";
import { DashboardSearch } from "./DashboardSearch";
import { QuickActions } from "./QuickActions";
import { Skeleton } from "@/components/ui/Skeleton";
import { InstallPrompt } from "@/features/dashboard/pwa/InstallPrompt";
import { FirstRunGuide } from "@/features/dashboard/onboarding/FirstRunGuide";
import { PendingApprovalsCard } from "@/features/dashboard/components/PendingApprovalsCard";
import { useDashboardOverview } from "@/features/dashboard/useDashboardOverview";
import { settingsHref } from "@/features/settings/navigation";
import { canStaffManageWorkerAccount } from "@/domain/access/roles";

import { AssignedWorkerCard, ClientCard, QuickScheduleCard, TodayCoachShiftCard, TodayTodoCard, StatCard } from "./cards";
import { EditWorkerProfileModal } from "./EditWorkerProfileModal";
import { MyAvailabilityCard } from "./MyAvailabilityCard";
import type { Worker } from "@/types";
export function DashboardView() {
  const {
    isAdmin,
    today,
    clients,
    assignedClients,
    connectedWorkers,
    todaySchedules,
    todayTodos,
    weekSchedules,
    clientStats,
    totalTodayHours,
    incompleteTodos,
    canWrite,
    isWorkerOnly,
    isStaffViewer,
    isCoachOnly,
    todayCoachShifts,
    nextShift,
    handleTodoToggle,
    loadFailed,
    clientsLoaded,
    isLoading,
  } = useDashboardOverview();
  const todayStr = format(today, "yyyy-MM-dd");
  const [showAllClients, setShowAllClients] = useState(false);
  const [showAllSchedules, setShowAllSchedules] = useState(false);
  const [editWorker, setEditWorker] = useState<Worker | null>(null);
  const CLIENT_CARD_LIMIT = 6;
  const SCHEDULE_LIMIT = 8;
  // 홈 인력 편집 모달 소속 자동완성 — 담당 지원인력들의 기존 소속 합집합
  const workerOrgSuggestions = Array.from(
    new Set(connectedWorkers.flatMap((w) => w.organizations ?? [])),
  ).sort((a, b) => a.localeCompare(b, "ko"));

  // 역할별 본문을 조합하기 위한 재사용 블록 — 표시는 동일, 배치만 역할에 따라 달라진다.
  const scheduleBlock = (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          오늘의 일정
        </h2>
        <span className="text-sm text-muted-foreground">{todaySchedules.length}건</span>
      </div>
      {todaySchedules.length > 0 ? (
        <div className="grid gap-2">
          {(showAllSchedules ? todaySchedules : todaySchedules.slice(0, SCHEDULE_LIMIT)).map((s) => (
            <QuickScheduleCard key={s.id} schedule={s} />
          ))}
          {todaySchedules.length > SCHEDULE_LIMIT && (
            <button
              onClick={() => setShowAllSchedules((v) => !v)}
              className="text-sm text-primary hover:text-primary/80 font-medium py-2 rounded-lg border border-border hover:bg-muted transition-colors"
            >
              {showAllSchedules ? "접기" : `+${todaySchedules.length - SCHEDULE_LIMIT}건 더 보기`}
            </button>
          )}
        </div>
      ) : (
        <div className="text-center py-12 bg-card rounded-xl border border-border/60">
          <svg className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <p className="text-sm text-muted-foreground">오늘 예정된 일정이 없습니다</p>
          {canWrite && (
            <Link
              href="/calendar"
              className="mt-3 inline-flex items-center min-h-[44px] px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              근무표에서 일정 추가
            </Link>
          )}
        </div>
      )}
    </section>
  );

  const todoBlock = (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          오늘의 할 일
        </h2>
        {todayTodos.length > 0 && (
          <span className="text-sm text-muted-foreground">{todayTodos.filter((t) => !t.isDone).length}/{todayTodos.length}</span>
        )}
      </div>
      {todayTodos.length > 0 ? (
        <div className="grid gap-2">
          {todayTodos.map((t) => (
            <TodayTodoCard key={t.id} todo={t} onToggle={canWrite ? handleTodoToggle : undefined} />
          ))}
        </div>
      ) : (
        <div className="text-center py-12 bg-card rounded-xl border border-border/60">
          <p className="text-sm text-muted-foreground">오늘 할 일이 없습니다</p>
        </div>
      )}
    </section>
  );

  const clientBlock = (compact: boolean) => (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">담당 대상자</h2>
        {assignedClients.length > 0 && (
          <span className="text-sm text-muted-foreground">{assignedClients.length}명</span>
        )}
      </div>
      {assignedClients.length === 0 ? (
        <div className="text-center py-12 bg-card rounded-xl border border-border/60">
          <svg className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          <p className="text-sm text-muted-foreground mb-3">담당 대상자가 없습니다</p>
          {isAdmin() ? (
            <Link
              href={settingsHref("clients")}
              className="inline-flex items-center min-h-[44px] px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              대상자 화면에서 배정
            </Link>
          ) : (
            <p className="text-sm text-muted-foreground">관리자에게 대상자 배정을 요청해 주세요</p>
          )}
        </div>
      ) : (
        <>
          <div className={compact ? "grid grid-cols-2 gap-2" : "grid gap-3"}>
            {(showAllClients ? assignedClients : assignedClients.slice(0, CLIENT_CARD_LIMIT)).map((client) => (
              <ClientCard
                key={client.id}
                client={client}
                todayHours={clientStats[client.id]?.todayHours ?? 0}
                upcomingCount={clientStats[client.id]?.upcomingCount ?? 0}
                compact={compact}
                showActions={canWrite}
              />
            ))}
          </div>
          {assignedClients.length > CLIENT_CARD_LIMIT && (
            <button
              onClick={() => setShowAllClients((v) => !v)}
              className="w-full text-sm text-primary hover:text-primary/80 font-medium py-2 rounded-lg border border-border hover:bg-muted transition-colors"
            >
              {showAllClients ? "접기" : `+${assignedClients.length - CLIENT_CARD_LIMIT}명 더 보기`}
            </button>
          )}
        </>
      )}
    </section>
  );

  // 주거코치 전용 — 대상자·근무·할일을 읽을 수 없는 역할이라(rules) 대상자 블록·'배정 요청' 대신
  // 오늘 내 주거코치 근무를 보인다. 예전에는 늘 '일정 없음·관리자에게 대상자 배정 요청'이었다(A6-005).
  const coachShiftBlock = (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          오늘 내 주거코치 근무
        </h2>
        <span className="text-sm text-muted-foreground">{todayCoachShifts.length}건</span>
      </div>
      {todayCoachShifts.length > 0 ? (
        <div className="grid gap-2">
          {todayCoachShifts.map((shift) => <TodayCoachShiftCard key={shift.id} shift={shift} todayStr={todayStr} />)}
        </div>
      ) : (
        <div className="text-center py-10 bg-card rounded-xl border border-border/60">
          <p className="text-sm text-muted-foreground">오늘 예정된 주거코치 근무가 없습니다</p>
        </div>
      )}
      <Link
        href="/calendar"
        className="inline-flex items-center min-h-[44px] px-4 rounded-lg border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted transition-colors"
      >
        근무표에서 이번 달 근무 보기
      </Link>
    </section>
  );

  // 담당 지원인력 카드 그리드는 일정 읽기가 아니라 인력 관리다 — 모바일에서는 감춘다
  // (프로필 편집 EditWorkerProfileModal도 데스크톱 경로로만 남는다).
  const workerBlock = (
    <section className="hidden space-y-4 md:block">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">담당 지원인력</h2>
        {connectedWorkers.length > 0 && (
          <span className="text-sm text-muted-foreground">{connectedWorkers.length}명</span>
        )}
      </div>
      {connectedWorkers.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {connectedWorkers.map((w) => (
            <AssignedWorkerCard
              key={w.id}
              worker={w}
              // 다른 역할(admin·staff·coach)을 겸한 계정은 서버가 403으로 막는다(A3-001) — 편집 창
              // (소속·메모·비밀번호 재설정)을 열지 않고 읽기 전용 카드로 둔다. 기준은 서버와 같은 술어 하나다.
              onClick={canStaffManageWorkerAccount(w) ? () => setEditWorker(w) : undefined}
            />
          ))}
        </div>
      ) : (
        <div className="text-center py-12 bg-card rounded-xl border border-border/60">
          <p className="text-sm text-muted-foreground">담당 대상자에 연결된 지원인력이 없습니다</p>
        </div>
      )}
    </section>
  );

  return (
    <div className="min-h-full bg-[radial-gradient(circle_at_top_left,hsl(var(--primary)/0.09),transparent_30rem)]">
      <div className="mx-auto max-w-[90rem] space-y-6 px-4 py-6 sm:space-y-8 sm:p-8">
        {/* 머리줄에 날짜·검색·근무표 열기를 함께 둔다 — 검색이 첫 화면 맨 위에서 바로 보인다.
            검색 후보 목록이 띠 밖으로 펼쳐져야 해서 overflow-hidden을 걸지 않는다. */}
        <header className="rounded-3xl border border-primary/10 bg-primary text-primary-foreground shadow-[0_24px_70px_-45px_hsl(var(--primary))]">
          {/* 글씨 크기 "아주 크게"(125%)에서도 안 잘리게: 날짜는 "9월 1일(화)"로 줄이고
              링크는 화면 폭과 무관하게 "근무표 열기"만, 그래도 모자라면 줄바꿈되게 flex-wrap. */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 sm:flex-nowrap sm:gap-4 sm:px-7 lg:px-9">
            <p className="min-w-0 text-lg font-bold tracking-tight text-primary-foreground sm:text-xl">
              {format(today, "M월 d일(E)", { locale: ko })}
            </p>
            <Link
              href="/calendar"
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-white px-5 text-sm font-bold text-primary shadow-sm transition-transform hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              근무표 열기
              <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </div>
          <div className="px-5 pb-4 pt-3 sm:px-7 lg:px-9">
            {/* 대상자명 / 날짜 검색 — 근무표로 바로 이동 */}
            <DashboardSearch clients={clients} embedded />
          </div>
        </header>

        {/* 역할별 바로 가기 — 링크만이라 새로 읽는 데이터가 없다. 담당 대상자를 받기 전에는 대상자가 빠진 주소가
            만들어지므로 null(받는 중)로 넘겨 그 링크를 잠근다. */}
        <QuickActions
          isAdmin={isAdmin()}
          isStaffViewer={isStaffViewer}
          assignedClientIds={clientsLoaded ? assignedClients.map((client) => client.id) : null}
        />

        <FirstRunGuide isWorkerOnly={isWorkerOnly} canWrite={canWrite} />

        {/* 관리자: 가입 승인 대기 알림 (0명이면 미표시) */}
        <PendingApprovalsCard />

        <InstallPrompt />

        {/* 로딩 스켈레톤 — 첫 스냅샷 전 빈 화면 방지 */}
        {isLoading && (
          <>
            {isWorkerOnly && <Skeleton className="h-24 rounded-xl" />}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-20 rounded-xl" />
              <Skeleton className="h-20 rounded-xl hidden md:block" />
              <Skeleton className="h-20 rounded-xl hidden md:block" />
            </div>
            <div className="grid gap-2">
              <Skeleton className="h-16 rounded-lg" />
              <Skeleton className="h-16 rounded-lg" />
              <Skeleton className="h-16 rounded-lg" />
            </div>
          </>
        )}

        {/* 구독이 거부·실패해도 로딩은 끝낸다 — 아래 목록이 비어 보이는 이유를 먼저 알린다. */}
        {!isLoading && loadFailed && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <span>일부 정보를 불러오지 못했습니다. 아래 목록이 비어 있거나 모자랄 수 있습니다.</span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] rounded-lg border border-destructive/40 bg-card px-4 font-semibold hover:bg-muted"
            >
              새로고침
            </button>
          </div>
        )}

        {!isLoading && isWorkerOnly && (
          <NextShiftHero shift={nextShift} todayCount={todaySchedules.length} todayHours={totalTodayHours} />
        )}

        {/* Stats — 숫자 카드는 지원인력/코치 등 기존 뷰어에만. 사회복지사·관리자는 제거.
            모바일에서는 통째로 감춘다 — 오늘 근무 건수·시간은 위 NextShiftHero가 이미
            한 줄로 보여주고, 좁은 화면에서는 이 격자가 정작 일정 목록을 밀어낸다. */}
        {!isLoading && !isStaffViewer && !isAdmin() && assignedClients.length > 0 && (
          <div className={isWorkerOnly ? "hidden md:grid grid-cols-2 gap-4 max-w-xl" : "hidden md:grid grid-cols-2 md:grid-cols-4 gap-4"}>
            <StatCard
              label="오늘 근무시간"
              value={`${totalTodayHours}h`}
              color="bg-primary/10 text-primary"
              icon={
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              }
            />
            <StatCard
              label={isWorkerOnly ? "이번 주 일정" : "오늘 일정"}
              value={isWorkerOnly ? weekSchedules.length : todaySchedules.length}
              color="bg-emerald-100 text-emerald-600"
              icon={
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
              }
            />
            {/* 지원인력에게 할일/대상자 수는 부차 정보 — 핵심 2개만 표시 */}
            {!isWorkerOnly && (
              <>
                <StatCard
                  label="미완료 할일"
                  value={incompleteTodos}
                  color="bg-amber-100 text-amber-600"
                  icon={
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />
                <StatCard
                  label="담당 대상자"
                  value={assignedClients.length}
                  color="bg-purple-100 text-purple-600"
                  icon={
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                  }
                />
              </>
            )}
          </div>
        )}

        {!isLoading && (
          isCoachOnly ? (
            /* 주거코치 전용: 오늘 내 근무만(대상자·할일은 볼 수 없는 역할) */
            <div className="grid gap-6 lg:grid-cols-2">
              {coachShiftBlock}
            </div>
          ) : isStaffViewer ? (
            /* 사회복지사: 오늘의 할 일(좌) · 담당 대상자(중, 2열) · 담당 지원인력(우, 2열) */
            <div className="grid gap-6 lg:grid-cols-3">
              {todoBlock}
              {clientBlock(true)}
              {workerBlock}
            </div>
          ) : isAdmin() ? (
            /* 관리자: 오늘의 할 일 먼저, 이어서 오늘의 일정 */
            <div className="grid gap-6 lg:grid-cols-2">
              {todoBlock}
              {scheduleBlock}
            </div>
          ) : (
            /* 지원인력/코치 등 기존 뷰어 — 종전 레이아웃 유지 */
            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-6">
                {scheduleBlock}
                {todayTodos.length > 0 && todoBlock}
              </div>
              <div className="space-y-6">
                {clientBlock(false)}
                <MyAvailabilityCard />
              </div>
            </div>
          )
        )}

      </div>

      {/* 담당 지원인력 소속·메모 편집 (사회복지사) */}
      {editWorker && (
        <EditWorkerProfileModal
          worker={editWorker}
          orgSuggestions={workerOrgSuggestions}
          onClose={() => setEditWorker(null)}
        />
      )}
    </div>
  );
}
