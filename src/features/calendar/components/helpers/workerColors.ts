// src/features/calendar/components/helpers/workerColors.ts
// 지원인력별 색상 — 근무 카드를 서비스 대신 지원인력(근무자) 기준으로 색칠할 때 사용.
// 서비스 색은 Tailwind 리터럴 클래스(JIT 안전)지만 인력 색은 런타임 배정이라 inline hex를 쓴다.
import type { CSSProperties } from "react";
import { DEFAULT_SERVICE_COLOR_STYLE, SERVICE_COLOR_STYLES } from "@/constants";
import { stringHash31 } from "@/features/calendar/components/helpers/stringHash";

export interface WorkerColor {
  solid: string;   // 배지 배경 + 왼쪽 강조선 (흰 글자 대비 확보)
  tint: string;    // 카드 배경 (연한 틴트, 어두운 글자)
  border: string;  // 카드 테두리
}

// 서로 구분되는 20색 팔레트. solid는 강조 바 전용(텍스트 대비 무관).
// 리뉴얼(2026-07-13): 서비스·할일 팔레트와 lockstep으로 solid 채도를 ~8~10% 낮춰 차분하게.
// hue·lightness는 유지해 20색 구별력을 보존한다(과도 하향 금지). tint/border는 이미 옅어 유지.
export const WORKER_COLOR_PALETTE: WorkerColor[] = [
  { solid: "#3A6FCF", tint: "#EFF6FF", border: "#BFDBFE" }, // blue
  { solid: "#2A9270", tint: "#ECFDF5", border: "#A7F3D0" }, // emerald
  { solid: "#8459D6", tint: "#F5F3FF", border: "#DDD6FE" }, // violet
  { solid: "#AC6321", tint: "#FFFBEB", border: "#FDE68A" }, // amber
  { solid: "#D24063", tint: "#FFF1F2", border: "#FECDD3" }, // rose
  { solid: "#2C93AC", tint: "#ECFEFF", border: "#A5F3FC" }, // cyan
  { solid: "#DB6832", tint: "#FFF7ED", border: "#FED7AA" }, // orange
  { solid: "#2C9086", tint: "#F0FDFA", border: "#99F6E4" }, // teal
  { solid: "#5A53D6", tint: "#EEF2FF", border: "#C7D2FE" }, // indigo
  { solid: "#CF4088", tint: "#FDF2F8", border: "#FBCFE8" }, // pink
  { solid: "#5C7C2C", tint: "#F7FEE7", border: "#D9F99D" }, // lime
  { solid: "#B843C6", tint: "#FDF4FF", border: "#F5D0FE" }, // fuchsia
  { solid: "#2C82BE", tint: "#F0F9FF", border: "#BAE6FD" }, // sky
  { solid: "#CF3B3B", tint: "#FEF2F2", border: "#FECACA" }, // red
  { solid: "#2E9E56", tint: "#F0FDF4", border: "#BBF7D0" }, // green
  { solid: "#9346D6", tint: "#FAF5FF", border: "#E9D5FF" }, // purple
  { solid: "#525E70", tint: "#F8FAFC", border: "#CBD5E1" }, // slate
  { solid: "#9A6A22", tint: "#FEFCE8", border: "#FEF08A" }, // yellow
  { solid: "#2C766E", tint: "#F0FDFA", border: "#5EEAD4" }, // teal-dark
  { solid: "#B23A68", tint: "#FDF2F8", border: "#FBCFE8" }, // pink-dark
];

/** 부호 있는 32비트로 본 해시의 절댓값 — 예전 `| 0` 누적과 같은 값이다(색이 바뀌지 않게). */
function hashString(value: string): number {
  return Math.abs(stringHash31(value) | 0);
}

/**
 * 근무자 id 목록에 팔레트 색을 배정한다(같은 명단이면 항상 같은 색).
 *
 * clientWorkerGroups(대상자별 담당 인력 id 목록)를 주면 **한 대상자 안의 인력끼리는
 * 서로 다른 팔레트 색**을 받도록 배정한다. 대상자마다 앞쪽 인덱스(0,1,2…)부터 채우므로
 * 서로 다른 대상자끼리는 색이 겹칠 수 있으나(허용), 한 대상자의 4~5명은 확실히 구분된다.
 * 이미 다른 대상자에서 색을 받은 인력(겸임)은 그 색을 유지하고, 같은 그룹의 나머지는 그 색을 피한다.
 * 그룹에 속하지 않은 인력은 기존 방식(정렬 후 순차)으로 채운다.
 *
 * clientWorkerGroups가 없으면 기존 동작(전체 id 정렬 후 순차 배정, 초과 시 순환)과 동일하다.
 */
export function buildWorkerColorMap(
  workerIds: string[],
  clientWorkerGroups?: string[][],
): Map<string, WorkerColor> {
  const validIds = new Set(workerIds);
  const indexById = new Map<string, number>();
  const paletteSize = WORKER_COLOR_PALETTE.length;

  if (clientWorkerGroups && clientWorkerGroups.length > 0) {
    for (const group of clientWorkerGroups) {
      const members = [...new Set(group)].filter((id) => validIds.has(id)).sort();
      // 이 그룹에서 이미 사용 중인 색 인덱스(겸임 인력이 다른 대상자에서 받은 색 포함)
      const takenInGroup = new Set<number>();
      for (const id of members) {
        const existing = indexById.get(id);
        if (existing !== undefined) takenInGroup.add(existing);
      }
      for (const id of members) {
        if (indexById.has(id)) continue;
        let idx = 0;
        while (takenInGroup.has(idx) && takenInGroup.size < paletteSize) idx += 1;
        idx %= paletteSize;
        indexById.set(id, idx);
        takenInGroup.add(idx);
      }
    }
  }

  // 그룹에 없는 나머지 인력은 기존 방식으로 정렬 후 순차 배정한다.
  const remaining = [...validIds].filter((id) => !indexById.has(id)).sort();
  remaining.forEach((id, index) => {
    indexById.set(id, index % paletteSize);
  });

  const map = new Map<string, WorkerColor>();
  for (const [id, idx] of indexById) {
    map.set(id, WORKER_COLOR_PALETTE[idx]);
  }
  return map;
}

/** 배정 맵에 없는 근무자(예: 퇴사자 과거 근무)는 id 해시로 안정 색을 준다. */
export function getWorkerColor(workerId: string, map?: Map<string, WorkerColor>): WorkerColor {
  const found = map?.get(workerId);
  if (found) return found;
  return WORKER_COLOR_PALETTE[hashString(workerId) % WORKER_COLOR_PALETTE.length];
}

interface ScheduleCardColors {
  cardClassName: string;   // 서비스 모드: st.card(Tailwind), 인력 모드: ""(색은 style로)
  badgeClassName: string;  // 서비스 약어 배지 — 양쪽 모드 모두 서비스 색(st.badge) 유지
  cardStyle: CSSProperties;
  badgeStyle: CSSProperties;
  accent: string;          // 왼쪽 강조선 hex (서비스 모드=서비스 색, 인력 모드=근무자 색)
}

/**
 * 근무 카드 색을 해석한다. workerColors가 있으면(=인력색 모드) 근무자 색을,
 * 없으면 서비스 색(기존 동작)을 돌려준다. 카드/배지 렌더 3곳(월·아젠다·매트릭스)이 공유한다.
 * 서비스 약어 배지(활/자/요…)는 인력색 모드에서도 서비스 색을 유지한다 —
 * 카드 바탕·강조선(인력색)으로 "누가", 배지 색으로 "무슨 서비스"를 동시에 구분.
 */
export function resolveScheduleCardColors(
  service: string,
  workerId: string,
  workerColors?: Map<string, WorkerColor>,
): ScheduleCardColors {
  const st = SERVICE_COLOR_STYLES[service] ?? DEFAULT_SERVICE_COLOR_STYLE;
  if (!workerColors) {
    return { cardClassName: st.card, badgeClassName: st.badge, cardStyle: {}, badgeStyle: {}, accent: st.accent };
  }
  const color = getWorkerColor(workerId, workerColors);
  return {
    cardClassName: "",
    badgeClassName: st.badge,
    cardStyle: { backgroundColor: color.tint, borderColor: color.border },
    badgeStyle: {},
    accent: color.solid,
  };
}
