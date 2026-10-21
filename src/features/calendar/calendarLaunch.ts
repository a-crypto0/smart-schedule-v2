// src/features/calendar/calendarLaunch.ts
// 근무표를 "무엇이 열린 채로" 시작할지 — 주소로 주고받는 약속.
//
// 홈 바로 가기가 근무표로 보낼 때 입력 창·현황·다른 팀 근무표가 이미 열려 있으면 한 번 덜 누른다.
// 만드는 쪽(홈)과 읽는 쪽(근무표 페이지)이 이 파일 하나를 같이 쓴다.

export type CalendarLaunchAction = "add" | "summary" | "worker-schedule";

const LAUNCH_ACTIONS: CalendarLaunchAction[] = ["add", "summary", "worker-schedule"];

export interface CalendarLaunch {
  clients: string[];
  date?: string;
  scenarioId?: string;
  action?: CalendarLaunchAction;
}

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseCalendarLaunch(params: SearchParams): CalendarLaunch {
  const clients = first(params.clients)?.split(",").filter(Boolean) ?? [];
  const rawDate = first(params.date);
  // "YYYY-MM-DD" 형식만 통과시켜 잘못된 입력으로 달력이 깨지지 않게 한다.
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
  const rawAction = first(params.open);
  const action = LAUNCH_ACTIONS.find((candidate) => candidate === rawAction);
  return { clients, date, scenarioId: first(params.scenario), action };
}

export function calendarHref({ clients = [], date, action }: { clients?: string[]; date?: string; action?: CalendarLaunchAction } = {}): string {
  const query = new URLSearchParams();
  if (clients.length > 0) query.set("clients", clients.join(","));
  if (date) query.set("date", date);
  if (action) query.set("open", action);
  const text = query.toString().replace(/%2C/g, ",");
  return text ? `/calendar?${text}` : "/calendar";
}
