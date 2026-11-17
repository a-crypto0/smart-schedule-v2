// src/features/calendar/components/helpers/clientColors.ts
// 대상자별 색 — 할 일 카드(대상자별 색 모드)와 지원인력 근무표 열람의 대상자 현황이 같은 팔레트를 쓴다.
// 팔레트가 카드 파일(TodoCard)에 있어 훅(useCalendarViewModel)과 다른 화면이 카드 파일을 가져다 쓰던 것을 옮겼다(A5-060).
import { stringHash31 } from "@/features/calendar/components/helpers/stringHash";

interface ClientColor {
  bg: string;
  border: string;
  text: string;
  /** 체크박스 색(accentColor)에만 쓰인다. */
  accent: string;
}

// 리뉴얼(2026-07-13): 서비스 팔레트와 lockstep으로 accent 채도 ~10~15% 낮춤(bg/border/text는 이미 연한 Tailwind 클래스라 유지).
export const CLIENT_COLORS: readonly ClientColor[] = [
  { bg: "bg-blue-50",   border: "border-blue-200/60",   text: "text-blue-600",   accent: "#4A7FD1" },
  { bg: "bg-emerald-50",border: "border-emerald-200/60",text: "text-emerald-600",accent: "#1F9E79" },
  { bg: "bg-violet-50", border: "border-violet-200/60", text: "text-violet-600", accent: "#8968D6" },
  { bg: "bg-pink-50",   border: "border-pink-200/60",   text: "text-pink-600",   accent: "#DB5C9A" },
  { bg: "bg-teal-50",   border: "border-teal-200/60",   text: "text-teal-600",   accent: "#2AA99B" },
  { bg: "bg-orange-50", border: "border-orange-200/60", text: "text-orange-600", accent: "#E07B3A" },
  { bg: "bg-indigo-50", border: "border-indigo-200/60", text: "text-indigo-600", accent: "#6A6CD6" },
  { bg: "bg-rose-50",   border: "border-rose-200/60",   text: "text-rose-600",   accent: "#DB5266" },
  { bg: "bg-sky-50",    border: "border-sky-200/60",    text: "text-sky-600",    accent: "#3E9AD6" },
  { bg: "bg-lime-50",   border: "border-lime-200/60",   text: "text-lime-600",   accent: "#7BA33C" },
  { bg: "bg-fuchsia-50",border: "border-fuchsia-200/60",text: "text-fuchsia-600",accent: "#BF4FC0" },
  { bg: "bg-cyan-50",   border: "border-cyan-200/60",   text: "text-cyan-600",   accent: "#2AA0B8" },
];

/** 대상자 없는 할 일·대상자별 색을 끈 화면의 공통 호박색. */
const NO_CLIENT_COLOR: ClientColor = { bg: "bg-amber-50", border: "border-amber-200/60", text: "text-amber-600", accent: "#DE9526" };

/**
 * 현재 화면의 대상자 집합에 팔레트 색을 "순서대로" 배정한 맵을 만든다.
 * 정렬된 id 순으로 인덱스를 매겨, 팔레트 크기 이내에서는 색이 절대 겹치지 않는다(해시 충돌 없음).
 */
export function buildTodoClientColorMap(clientIds: (string | null | undefined)[]): Map<string, number> {
  const unique = [...new Set(clientIds.filter((id): id is string => !!id))].sort();
  const map = new Map<string, number>();
  unique.forEach((id, index) => map.set(id, index));
  return map;
}

/** n번째 대상자 색 — 지원인력 근무표 열람의 현황 표가 열람 달력의 근무 색과 같은 번호를 쓴다. */
export function clientColorAt(index: number): ClientColor {
  return CLIENT_COLORS[index % CLIENT_COLORS.length];
}

/**
 * 할 일 카드 색. 대상자별 색을 끄거나 대상자가 없으면 호박색, 배정 맵에 있으면 그 순서, 없으면 id 해시(충돌 가능).
 */
export function resolveTodoColor(
  clientId: string | null | undefined,
  colorByClient: boolean,
  clientColorMap?: Map<string, number>,
): ClientColor {
  if (!colorByClient || !clientId) return NO_CLIENT_COLOR;
  const assigned = clientColorMap?.get(clientId);
  if (assigned !== undefined) return clientColorAt(assigned);
  return CLIENT_COLORS[stringHash31(clientId) % CLIENT_COLORS.length];
}
