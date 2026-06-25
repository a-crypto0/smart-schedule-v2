"use client";
import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { format, parseISO, startOfDay, addDays } from "date-fns";
import { ko } from "date-fns/locale";
import { subscribeDashboardClientsForUser } from "@/services/settings.service";
import { subscribeSchedulesByDateRangeForUser } from "@/services/schedule.service";
import { subscribeTodosByDateRangeForUser } from "@/services/todo.service";
import { getAssignedClients, getDefaultClientScope } from "@/utils/permissions";
import { canEditScheduling, isWorkerOnlyUser } from "@/utils/roles";
import { findNextShift } from "@/utils/agenda";
import { NextShiftHero } from "./NextShiftHero";
import { DashboardSearch } from "./DashboardSearch";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/lib/auth-context";
import { DEFAULT_SERVICE_COLOR_STYLE, SERVICE_ABBR, SERVICE_COLOR_STYLES } from "@/constants";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { FontSizeControl } from "@/components/ui/FontSizeControl";
import type { Client, Schedule, Todo } from "@/types";

function ClientCard({ client, todayHours, upcomingCount }: { client: Client; todayHours: number; upcomingCount: number }) {
  const services = Object.keys(client.serviceLimits ?? {});
  return (
    <Link
      href={`/calendar?clients=${client.id}`}
      className="group block glass-card shadow-glass-sm hover:shadow-glass hover:border-primary/30 hover:-translate-y-1 transition-all duration-200 p-5 relative overflow-hidden"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      <div className="relative">
        <div className="flex items-start justify-between mb-3">
          <h3 className="text-lg font-bold text-foreground truncate flex-1">{client.name}</h3>
          <div className="flex items-center gap-1 ml-2">
            <svg className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </div>
        </div>
        
        {services.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {services.map((s) => (
              <span
                key={s}
                className={`text-xs px-2.5 py-1 rounded-full font-medium shadow-sm ${(SERVICE_COLOR_STYLES[s] ?? DEFAULT_SERVICE_COLOR_STYLE).badge}`}
              >
                {s}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground block mb-4">서비스 미등록</span>
        )}

        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          {todayHours > 0 && (
            <div className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              <span>오늘 {todayHours}h</span>
            </div>
          )}
          {upcomingCount > 0 && (
            <div className="flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              <span>이번 주 {upcomingCount}건</span>
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}

function QuickScheduleCard({ schedule }: { schedule: Schedule }) {
  const st = SERVICE_COLOR_STYLES[schedule.service] ?? DEFAULT_SERVICE_COLOR_STYLE;
  const abbr = SERVICE_ABBR[schedule.service] ?? schedule.service;

  return (
    <div
      className="flex items-center gap-3 p-3.5 glass-card hover:bg-white/90 transition-colors"
    >
      <div
        className="w-1.5 h-11 rounded-full shrink-0"
        style={{ backgroundColor: st.accent }}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-0.5">
          <span className="font-semibold text-sm text-foreground">{schedule.clientName}</span>
          <span className={`text-xs px-1.5 py-0.5 rounded-md font-bold ${st.badge}`}>
            {abbr}
          </span>
        </div>
        <div className="text-xs text-muted-foreground">
          {schedule.workerName} · {schedule.startTime}~{schedule.endTime} ({schedule.hours}h)
        </div>
      </div>
    </div>
  );
}

function TodayTodoCard({ todo, onToggle }: { todo: Todo; onToggle?: (id: string, done: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/60 backdrop-blur-sm hover:bg-amber-50/90 transition-colors">
      {onToggle && (
        <input
          type="checkbox"
          checked={todo.isDone}
          onChange={(e) => onToggle(todo.id, e.target.checked)}
          className="shrink-0 w-4 h-4 rounded accent-amber-500"
        />
      )}
      <div className="flex-1 min-w-0">
        <p className={`text-sm ${todo.isDone ? "line-through text-muted-foreground" : "text-foreground"}`}>
          {todo.clientName && <span className="text-amber-600 font-medium">[{todo.clientName}] </span>}
          {todo.content}
        </p>
        {todo.startTime && (
          <p className="text-xs text-muted-foreground mt-0.5">{todo.startTime}{todo.endTime ? `~${todo.endTime}` : ""}</p>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, icon, color }: { label: string; value: string | number; icon: React.ReactNode; color: string }) {
  return (
    <div className="glass-card p-5 flex items-center gap-4 relative overflow-hidden group">
      <div className="absolute -right-4 -top-4 w-20 h-20 rounded-full bg-primary/5 blur-2xl group-hover:bg-primary/10 transition-colors" />
      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${color}`}>
        {icon}
      </div>
      <div className="relative">
        <p className="text-3xl font-display font-bold text-foreground tracking-tight leading-none">{value}</p>
        <p className="text-sm text-muted-foreground mt-1">{label}</p>
      </div>
    </div>
  );
}

export function DashboardView() {
  const { user, isAdmin } = useAuth();
  const [clients, setClients] = useState<Client[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  // 초기 구독 완료 플래그 — 첫 스냅샷 전에는 스켈레톤 표시
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [schedulesLoaded, setSchedulesLoaded] = useState(false);
  const [todosLoaded, setTodosLoaded] = useState(false);
  // 담당 대상자가 많을 때: 검색 + 기본 6명 축소 → 더보기
  const [clientQuery, setClientQuery] = useState("");
  const [clientLimit, setClientLimit] = useState(6);
  // 오늘 일정이 많을 때: 기본 8건 → 더보기
  const [scheduleLimit, setScheduleLimit] = useState(8);

  const today = useMemo(() => new Date(), []);
  const todayStr = format(today, "yyyy-MM-dd");
  const weekEndStr = format(addDays(today, 7), "yyyy-MM-dd");

  useEffect(() => {
    setClientsLoaded(false);
    return subscribeDashboardClientsForUser(user, (c) => {
      setClients(c);
      setClientsLoaded(true);
    });
  }, [user]);

  const clientScope = useMemo(
    () => user ? getDefaultClientScope(user, clients) : [],
    [user, clients],
  );

  useEffect(() => {
    setSchedulesLoaded(false);
    setTodosLoaded(false);
    const unsubs = [
      subscribeSchedulesByDateRangeForUser(todayStr, weekEndStr, user, clientScope, (s) => {
        setSchedules(s);
        setSchedulesLoaded(true);
      }),
      subscribeTodosByDateRangeForUser(todayStr, todayStr, user, clientScope, (t) => {
        setTodos(t);
        setTodosLoaded(true);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [todayStr, weekEndStr, user, clientScope]);

  const isLoading = !(clientsLoaded && schedulesLoaded && todosLoaded);

  const assignedClients = useMemo(
    () => getAssignedClients(user, clients),
    [user, clients]
  );

  const filteredAssigned = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    return q ? assignedClients.filter((c) => c.name.toLowerCase().includes(q)) : assignedClients;
  }, [assignedClients, clientQuery]);
  const displayedAssigned = filteredAssigned.slice(0, clientLimit);

  // 오늘 일정
  const todaySchedules = useMemo(
    () => schedules
      .filter((s) => s.date === todayStr)
      .filter((s) => assignedClients.some((c) => c.id === s.clientId))
      .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [schedules, todayStr, assignedClients]
  );

  // 오늘 할 일
  const todayTodos = useMemo(
    () => todos
      .filter((t) => t.date === todayStr)
      .filter((t) => !t.clientId || assignedClients.some((c) => c.id === t.clientId)),
    [todos, todayStr, assignedClients]
  );

  // 이번 주 일정 수
  const weekSchedules = useMemo(() => {
    const weekEnd = addDays(today, 7);
    return schedules.filter((s) => {
      const d = parseISO(s.date);
      return d >= startOfDay(today) && d <= weekEnd && assignedClients.some((c) => c.id === s.clientId);
    });
  }, [schedules, today, assignedClients]);

  // 클라이언트별 오늘 근무시간 및 이번 주 일정 수
  const clientStats = useMemo(() => {
    const stats: Record<string, { todayHours: number; upcomingCount: number }> = {};
    assignedClients.forEach((c) => {
      stats[c.id] = { todayHours: 0, upcomingCount: 0 };
    });
    todaySchedules.forEach((s) => {
      if (stats[s.clientId]) {
        stats[s.clientId].todayHours += s.hours + (s.bonusHours ?? 0);
      }
    });
    weekSchedules.forEach((s) => {
      if (stats[s.clientId]) {
        stats[s.clientId].upcomingCount += 1;
      }
    });
    return stats;
  }, [assignedClients, todaySchedules, weekSchedules]);

  // 통계
  const totalTodayHours = todaySchedules.reduce((acc, s) => acc + s.hours + (s.bonusHours ?? 0), 0);
  const incompleteTodos = todayTodos.filter((t) => !t.isDone).length;
  const canWrite = canEditScheduling(user);
  const isWorkerOnly = isWorkerOnlyUser(user);

  // 지원인력: 다음(또는 진행 중인) 근무 — 구독 범위는 오늘→+7일
  const nextShift = useMemo(
    () => (isWorkerOnly ? findNextShift(weekSchedules, todayStr, format(new Date(), "HH:mm")) : undefined),
    [isWorkerOnly, weekSchedules, todayStr],
  );

  const handleTodoToggle = async (id: string, isDone: boolean) => {
    // Optimistic update handled by subscription
    const { toggleTodoDone } = await import("@/services/todo.service");
    await toggleTodoDone(id, isDone);
  };

  return (
    <div className="min-h-full">
      <div className="max-w-6xl mx-auto px-4 py-6 sm:p-6 space-y-6 sm:space-y-8">
        {/* Header */}
        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              안녕하세요, {user?.name}님
            </h1>
            <p className="text-muted-foreground mt-1">
              {format(today, "M월 d일 EEEE", { locale: ko })}
            </p>
          </div>
          <Link 
            href="/calendar" 
            className="text-sm text-primary hover:text-primary/80 flex items-center gap-1 font-medium"
          >
            전체 달력 보기
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>

        <InstallPrompt />

        {/* 입주자명 / 날짜 검색 — 달력으로 바로 이동 */}
        <DashboardSearch clients={clients} />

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

        {/* 지원인력: 다음 근무 강조 카드 */}
        {!isLoading && isWorkerOnly && (
          <NextShiftHero shift={nextShift} todayCount={todaySchedules.length} />
        )}

        {/* Stats */}
        {!isLoading && assignedClients.length > 0 && (
          <div className={isWorkerOnly ? "grid grid-cols-2 gap-4 max-w-xl" : "grid grid-cols-2 md:grid-cols-4 gap-4"}>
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

        {/* Main Content Grid */}
        {!isLoading && (
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Today's Schedule */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                오늘의 일정
              </h2>
              <span className="text-sm text-muted-foreground">{todaySchedules.length}건</span>
            </div>
            
            {todaySchedules.length > 0 ? (
              <>
                <div className="grid gap-2">
                  {todaySchedules.slice(0, scheduleLimit).map((s) => (
                    <QuickScheduleCard key={s.id} schedule={s} />
                  ))}
                </div>
                {todaySchedules.length > scheduleLimit && (
                  <button
                    onClick={() => setScheduleLimit((n) => n + 8)}
                    className="w-full mt-2 py-2.5 text-sm font-medium text-primary rounded-xl border border-white/60 bg-white/50 hover:bg-white/70 transition-colors"
                  >
                    {todaySchedules.length - scheduleLimit}건 더보기
                  </button>
                )}
              </>
            ) : (
              <div className="text-center py-12 glass-card">
                <svg className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <p className="text-sm text-muted-foreground">오늘 예정된 일정이 없습니다</p>
                {canWrite && (
                  <Link
                    href="/calendar"
                    className="mt-3 inline-flex items-center min-h-[44px] px-4 rounded-xl neumorphic-btn-primary text-sm font-semibold transition-colors"
                  >
                    달력에서 일정 추가
                  </Link>
                )}
              </div>
            )}

            {/* Today's Todos */}
            {todayTodos.length > 0 && (
              <>
                <div className="flex items-center justify-between mt-6">
                  <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    오늘의 할 일
                  </h2>
                  <span className="text-sm text-muted-foreground">{todayTodos.filter(t => !t.isDone).length}/{todayTodos.length}</span>
                </div>
                <div className="grid gap-2">
                  {todayTodos.map((t) => (
                    <TodayTodoCard key={t.id} todo={t} onToggle={canWrite ? handleTodoToggle : undefined} />
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Client Cards */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-foreground">담당 대상자</h2>
              {assignedClients.length > 6 && (
                <span className="text-sm text-muted-foreground">{clientQuery ? `${filteredAssigned.length}명` : `${assignedClients.length}명`}</span>
              )}
            </div>

            {assignedClients.length > 6 && (
              <input
                value={clientQuery}
                onChange={(e) => { setClientQuery(e.target.value); setClientLimit(6); }}
                placeholder="대상자 검색"
                aria-label="담당 대상자 검색"
                className="form-input h-10"
              />
            )}

            {assignedClients.length === 0 ? (
              <div className="text-center py-12 glass-card">
                <svg className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <p className="text-sm text-muted-foreground mb-3">담당 대상자가 없습니다</p>
                {isAdmin() ? (
                  <Link
                    href="/settings"
                    className="inline-flex items-center min-h-[44px] px-4 rounded-xl neumorphic-btn-primary text-sm font-semibold transition-colors"
                  >
                    설정에서 대상자 배정
                  </Link>
                ) : (
                  <p className="text-sm text-muted-foreground">관리자에게 대상자 배정을 요청해 주세요</p>
                )}
              </div>
            ) : (
              <>
                <div className="grid gap-3">
                  {displayedAssigned.map((client) => (
                    <ClientCard
                      key={client.id}
                      client={client}
                      todayHours={clientStats[client.id]?.todayHours ?? 0}
                      upcomingCount={clientStats[client.id]?.upcomingCount ?? 0}
                    />
                  ))}
                  {displayedAssigned.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-4">검색 결과가 없습니다</p>
                  )}
                </div>
                {filteredAssigned.length > displayedAssigned.length && (
                  <button
                    onClick={() => setClientLimit((n) => n + 6)}
                    className="w-full py-2.5 text-sm font-medium text-primary rounded-xl border border-white/60 bg-white/50 hover:bg-white/70 transition-colors"
                  >
                    {filteredAssigned.length - displayedAssigned.length}명 더보기
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        )}

        {/* 화면 글자 크기 — 설정 접근 권한이 없는 worker/coach도 도달 가능한 위치 */}
        <div className="glass-card p-4 max-w-md">
          <h2 className="text-base font-semibold text-foreground mb-3">화면 글자 크기</h2>
          <FontSizeControl />
        </div>
      </div>
    </div>
  );
}
