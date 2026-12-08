// src/features/dashboard/components/QuickActions.tsx
// 홈 바로 가기 — 역할별로 가장 자주 하는 일 네 가지를 첫 화면에 둔다.
//
// 링크만 바꾼다(새로 읽는 데이터 없음). 근무표로 가는 것은 주소의 `open=`으로 입력 창·
// 다른 팀 근무표가 열린 채 도착하고, 관리 화면은 그 화면 주소로 곧장 간다.
// 모바일에서는 감춘다 — 모바일은 일정을 읽는 화면이고 이 작업들은 데스크톱에서 한다.
import Link from "next/link";
import { calendarHref } from "@/features/calendar/calendarLaunch";
import { settingsHref } from "@/features/settings/navigation";

interface QuickAction {
  /** 갈 주소. `null`이면 아직 만들 수 없다(담당 대상자를 받는 중) — 누를 수 없게 그린다. */
  href: string | null;
  label: string;
  description: string;
  icon: string;
}

const ICONS = {
  plus: "M12 4v16m8-8H4",
  calendar: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  unavailable: "M18.364 5.636L5.636 18.364M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  external: "M14 4h6v6m0-6L10 14M19 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1h5",
  person: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
  people: "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75",
  money: "M12 2v20M17 5H9.5a3.5 3.5 0 000 7H14a3.5 3.5 0 010 7H6",
  moon: "M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z",
};

/** 역할별 바로 가기. 지원인력·주거코치는 없다(그들의 홈은 다음 근무 카드가 맡는다). */
export function quickActionsFor({
  isAdmin,
  isStaffViewer,
  assignedClientIds,
}: {
  isAdmin: boolean;
  isStaffViewer: boolean;
  /** 담당 대상자 id. `null`은 아직 받는 중 — 빈 배열(담당 없음)과 다르다. */
  assignedClientIds: string[] | null;
}): QuickAction[] {
  if (isAdmin) {
    return [
      { href: settingsHref("accounts"), label: "가입 승인", description: "승인 대기 명단과 계정", icon: ICONS.person },
      { href: settingsHref("clients"), label: "대상자", description: "대상자 추가·담당 지정", icon: ICONS.people },
      { href: settingsHref("payroll"), label: "급여", description: "이번 달 급여 정산", icon: ICONS.money },
      { href: settingsHref("coach-roster"), label: "주거코치 근무표", description: "이번 달 코치 근무 편성", icon: ICONS.moon },
    ];
  }
  if (isStaffViewer) {
    // 담당 대상자를 받기 전에 만든 주소에는 대상자가 빠진다. 그 주소로 가면 근무표가 입력 창 대신 '대상자를 고르세요'만
    // 띄우고 끝난다(홈이 뜨자마자 누르거나 연결이 느릴 때 — CI e2e에서 재현). 받을 때까지 이 둘은 누를 수 없게 둔다.
    const withClients = (action?: "add") =>
      assignedClientIds === null ? null : calendarHref({ clients: assignedClientIds, action });
    return [
      { href: withClients("add"), label: "근무 추가", description: "근무표가 입력 창이 열린 채로 열립니다", icon: ICONS.plus },
      { href: withClients(), label: "담당 대상자 근무표", description: "담당 전원을 고른 채로 이번 달", icon: ICONS.calendar },
      { href: settingsHref("availability"), label: "근무 불가 등록", description: "지원인력이 못 나오는 날 입력", icon: ICONS.unavailable },
      { href: calendarHref({ action: "worker-schedule" }), label: "다른 팀 근무표", description: "인력 1명의 한 달을 읽기 전용으로", icon: ICONS.external },
    ];
  }
  return [];
}

const CARD_CLASS = "group flex min-h-20 items-start gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm";

export function QuickActions(props: { isAdmin: boolean; isStaffViewer: boolean; assignedClientIds: string[] | null }) {
  const actions = quickActionsFor(props);
  if (actions.length === 0) return null;
  return (
    <nav aria-label="바로 가기" className="hidden gap-3 md:grid md:grid-cols-2 xl:grid-cols-4">
      {actions.map((action) => {
        const body = (
          <>
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary">
              <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={action.icon} />
              </svg>
            </span>
            <span className="min-w-0">
              <span className="block text-base font-bold text-foreground group-hover:text-primary">{action.label}</span>
              <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{action.description}</span>
            </span>
          </>
        );
        // 주소를 아직 만들 수 없으면 링크가 아니다 — 자리는 그대로 두고(화면이 밀리지 않게) 누를 수만 없게 한다.
        if (action.href === null) {
          return <div key={action.label} aria-disabled="true" className={`${CARD_CLASS} cursor-wait opacity-60`}>{body}</div>;
        }
        return (
          <Link
            key={action.label}
            href={action.href}
            className={`${CARD_CLASS} transition-colors hover:border-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
          >
            {body}
          </Link>
        );
      })}
    </nav>
  );
}
