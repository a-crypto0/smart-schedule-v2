// @vitest-environment jsdom
// src/features/calendar/components/helpers/colorHash.test.tsx
// 맵에 없는 id에 주는 "안정 색"(id 해시) — 할 일 카드(대상자 12색)와 근무 카드 인력색(20색)이 각자 해시를 들고 있었다(A5-060).
// 두 해시는 31배 누적으로 같지만 부호 처리(>>> 0 · |0 후 절댓값)가 달라 같은 id에 다른 칸을 고른다 — 그 차이까지 그대로 고정한다.
// 아래 참조 구현은 묶기 전 두 파일의 코드를 그대로 옮긴 것이다. 시드 난수로 만든 id(한글·긴 문자열 포함)로 비교한다.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TodoCard } from "@/features/calendar/components/cards/TodoCard";
import { CLIENT_COLORS } from "@/features/calendar/components/helpers/clientColors";
import { getWorkerColor, WORKER_COLOR_PALETTE } from "@/features/calendar/components/helpers/workerColors";
import type { Todo } from "@/types";

function referenceTodoIndex(clientId: string): number {
  let hash = 0;
  for (let i = 0; i < clientId.length; i++) hash = (hash * 31 + clientId.charCodeAt(i)) >>> 0;
  return hash % CLIENT_COLORS.length;
}
function referenceWorkerIndex(workerId: string): number {
  let hash = 0;
  for (let i = 0; i < workerId.length; i += 1) hash = (hash * 31 + workerId.charCodeAt(i)) | 0;
  return Math.abs(hash) % WORKER_COLOR_PALETTE.length;
}

/** mulberry32 — 시드가 같으면 같은 id 목록을 낸다. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-가나다라마바사아자차카타파하";
function randomIds(count: number, seed: number): string[] {
  const next = seeded(seed);
  return Array.from({ length: count }, () => {
    const length = 1 + Math.floor(next() * 40);
    return Array.from({ length }, () => ALPHABET[Math.floor(next() * ALPHABET.length)]).join("");
  });
}
const IDS = ["", "a", "client-1", "ZZZZZZZZZZZZZZZZZZZZ", ...randomIds(300, 20261117)];

describe("맵에 없는 id의 안정 색", () => {
  it("근무 카드 인력색은 |0 누적 + 절댓값 해시로 20색 중 하나를 고른다", () => {
    for (const id of IDS) {
      expect(getWorkerColor(id)).toBe(WORKER_COLOR_PALETTE[referenceWorkerIndex(id)]);
    }
  });

  it("할 일 카드 대상자색은 >>> 0 누적 해시로 12색 중 하나를 고른다", () => {
    for (const clientId of IDS.filter(Boolean).slice(0, 120)) {
      const todo = { id: "t", clientId, content: "할 일", date: "2026-11-17", isDone: false } as Todo;
      const { container, unmount } = render(<TodoCard todo={todo} onClick={vi.fn()} onToggle={vi.fn()} />);
      expect(container.firstElementChild!.className).toContain(CLIENT_COLORS[referenceTodoIndex(clientId)].bg);
      unmount();
    }
  });

  it("두 해시는 부호 처리만 다르다 — 부호 있는 누적값이 음수인 id에서 서로 다른 값을 낸다(그대로 둔다)", () => {
    const unsignedOf = (id: string) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; return h; };
    const signedAbsOf = (id: string) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return Math.abs(h); };
    expect(IDS.some((id) => unsignedOf(id) !== signedAbsOf(id))).toBe(true);
    for (const id of IDS) expect(signedAbsOf(id)).toBe(Math.abs(unsignedOf(id) | 0));
  });
});
