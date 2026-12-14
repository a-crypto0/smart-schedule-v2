// src/services/shared-subscription.ts
// 탭 안에서 여러 화면이 나눠 쓰는 리스너 — 근무표 현황과 사회복지사 홈(오늘 기준 잔액, 설계 D6-11)의 그 해 단가표.
// 마지막 구독자가 떠나도 `lingerMs` 동안 리스너를 남겨, 화면을 오갈 때 같은 문서를 다시 읽지 않는다(새로 열면 문서 수만큼
// 다시 과금된다 — 설계 08 E40 '단가표를 나눠 쓰지 않으면 홈마다 +46').
// 로그아웃하면 `closeSharedSubscriptions`로 모두 닫는다(등록은 `features/app-shell/AppProviders`) — 남겨 두면 다음 사람의
// 화면이 앞사람 권한으로 받은 값을 받는다. ⚠️ 이 파일은 Firestore를 import하지 않는다 — 루트 레이아웃이 읽는다(첫 로드, U01).

interface SharedEntry<T> {
  value: T | undefined;
  listeners: Set<{ cb: (value: T) => void }>;
  linger: ReturnType<typeof setTimeout> | undefined;
  close: () => void;
}

const openEntries = new Set<SharedEntry<unknown>>();

/**
 * 키(예: 연도)마다 리스너 하나를 나눠 쓰는 구독 함수를 만든다.
 * `start`는 리스너를 열고 닫는 함수를 돌려준다. `fail`을 부르면 그 리스너를 버린다 — 다음 구독이 새로 연다.
 */
export function createSharedSubscription<K, T>(
  start: (key: K, emit: (value: T) => void, fail: () => void) => () => void,
  lingerMs: number,
): (key: K, cb: (value: T) => void) => () => void {
  const entries = new Map<K, SharedEntry<T>>();

  const open = (key: K): SharedEntry<T> => {
    let stop: (() => void) | undefined;
    const entry: SharedEntry<T> = {
      value: undefined,
      listeners: new Set(),
      linger: undefined,
      close: () => {
        clearTimeout(entry.linger);
        if (entries.get(key) === entry) entries.delete(key);
        openEntries.delete(entry as SharedEntry<unknown>);
        stop?.();
        stop = undefined;
      },
    };
    entries.set(key, entry);
    openEntries.add(entry as SharedEntry<unknown>);
    stop = start(key, (value) => {
      entry.value = value;
      entry.listeners.forEach((listener) => listener.cb(value));
    }, () => entry.close());
    return entry;
  };

  return (key, cb) => {
    const entry = entries.get(key) ?? open(key);
    clearTimeout(entry.linger);
    entry.linger = undefined;
    const listener = { cb };
    entry.listeners.add(listener);
    if (entry.value !== undefined) cb(entry.value);
    return () => {
      entry.listeners.delete(listener);
      if (entry.listeners.size > 0 || entries.get(key) !== entry) return;
      entry.linger = setTimeout(entry.close, lingerMs);
    };
  };
}

/** 남아 있는 나눠 쓰는 리스너를 모두 닫는다 — 로그아웃 정리. */
export function closeSharedSubscriptions(): void {
  for (const entry of [...openEntries]) entry.close();
}
