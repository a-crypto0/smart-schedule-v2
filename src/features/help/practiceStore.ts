// src/features/help/practiceStore.ts
// 지금 따라 하는 연습과 체크한 단계 — 설명서 화면과 화면 구석의 따라 하기 창이 같은 값을 본다.
//
// 이 기기·이 브라우저에서만 이어지면 되는 편의 기능이라 localStorage에 둔다(서버에 남기지 않는다).
// 저장소를 못 쓰는 환경(사생활 보호 창 등)에서도 화면 안에서는 그대로 동작한다.
"use client";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "smart-schedule:practice";

export interface PracticeState {
  lessonId: string | null;
  /** 연습별로 체크한 단계 번호. 다른 연습으로 갔다 와도 남는다. */
  done: Record<string, number[]>;
  /** 따라 하기 창을 작게 접었는지. */
  collapsed: boolean;
  /** 창을 붙일 쪽 — 오른쪽에 열리는 창(시나리오·현황)을 가릴 때 왼쪽으로 옮긴다. */
  side: "right" | "left";
}

const EMPTY: PracticeState = { lessonId: null, done: {}, collapsed: false, side: "right" };

let state: PracticeState = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function parse(raw: string | null): PracticeState {
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as Partial<PracticeState>;
    const done: Record<string, number[]> = {};
    if (value.done && typeof value.done === "object") {
      for (const [id, steps] of Object.entries(value.done)) {
        if (Array.isArray(steps)) done[id] = steps.filter((step): step is number => Number.isInteger(step));
      }
    }
    return {
      lessonId: typeof value.lessonId === "string" ? value.lessonId : null,
      done,
      collapsed: value.collapsed === true,
      side: value.side === "left" ? "left" : "right",
    };
  } catch {
    return EMPTY;
  }
}

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    state = parse(window.localStorage.getItem(STORAGE_KEY));
  } catch { /* storage 불가 환경 무시 */ }
}

function update(next: PracticeState) {
  state = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch { /* storage 불가 환경 무시 */ }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot(): PracticeState {
  load();
  return state;
}

// 서버 렌더와 첫 하이드레이션은 늘 "연습 없음" — 저장값은 하이드레이션 뒤에 반영된다.
const getServerSnapshot = (): PracticeState => EMPTY;

export function usePracticeState(): PracticeState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function startPractice(lessonId: string) {
  load();
  update({ ...state, lessonId, collapsed: false });
}

export function stopPractice() {
  load();
  update({ ...state, lessonId: null });
}

export function setPracticeCollapsed(collapsed: boolean) {
  load();
  update({ ...state, collapsed });
}

export function togglePracticeSide() {
  load();
  update({ ...state, side: state.side === "left" ? "right" : "left" });
}

export function toggleStep(lessonId: string, step: number) {
  load();
  const current = state.done[lessonId] ?? [];
  const steps = current.includes(step) ? current.filter((value) => value !== step) : [...current, step].sort((a, b) => a - b);
  update({ ...state, done: { ...state.done, [lessonId]: steps } });
}

export function resetLesson(lessonId: string) {
  load();
  const done = { ...state.done };
  delete done[lessonId];
  update({ ...state, done });
}

/** 테스트 전용 — 모듈 상태를 비운다. */
export function resetPracticeStoreForTest() {
  state = EMPTY;
  loaded = false;
  listeners.clear();
}
