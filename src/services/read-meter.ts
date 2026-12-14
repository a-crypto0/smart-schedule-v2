// src/services/read-meter.ts
// 읽기 계측기의 브라우저 쪽(설계 D7-03 · E43) — 서비스의 실시간 구독은 모두 `listenMetered`로 건다(`onSnapshot` 직접 호출은
// 구조 테스트 `src/architecture/read-meter.test.ts`가 막는다). 라벨(`BROWSER_METER_LABELS`)마다 서버에서 받은 몫을 센다.
//
// 모은 몫을 보내는 쪽은 `src/services/read-meter-report.ts`다 — 앱 틀이 첫 로드에 실으므로 Firestore를 import하지 않는다(U01).
//
// 세는 법 — 첫 서버 스냅샷은 결과 수(빈 결과도 1, 문서 리스너는 1), 그 뒤 서버 스냅샷은 바뀐 문서 수. 캐시에서 온 스냅샷
// (`metadata.fromCache`)은 세지 않고, 캐시가 먼저 왔으면 뒤의 서버 스냅샷도 바뀐 문서만 센다.
// ⚠️ 못 세는 몫 — 캐시가 먼저 온 뒤 바뀐 것이 없는 서버 확인은 스냅샷이 오지 않는다(30분 넘게 끊겼다 다시 붙으면 결과 전부가
// 과금되는데 보이지 않는다). rules `get()`과 한 번 읽기(`getDocs`·`getDoc`)도 여기서 세지 않는다 — 셋 다 'Monitoring 총량 − 계측'에 든다.
import {
  onSnapshot,
  type DocumentReference,
  type DocumentSnapshot,
  type FirestoreError,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import type { BrowserMeterLabel } from "@/domain/admin/readMeter";
import { recordListenerReads } from "./read-meter-report";

type MeteredSnapshot = {
  metadata?: { fromCache?: boolean };
  size?: number;
  docChanges?: () => unknown[];
};

/** 스냅샷 하나를 센다 — `state`는 리스너마다 하나(첫 스냅샷이 왔는지·캐시가 먼저 왔는지). */
function countSnapshot(label: BrowserMeterLabel, snapshot: MeteredSnapshot, state: { seen: boolean }): void {
  try {
    if (snapshot.metadata?.fromCache) {
      state.seen = true;
      return;
    }
    const isQuery = typeof snapshot.size === "number";
    if (!state.seen) {
      state.seen = true;
      recordListenerReads(label, "first", isQuery ? Math.max(1, snapshot.size ?? 0) : 1);
      return;
    }
    recordListenerReads(label, "changes", isQuery && typeof snapshot.docChanges === "function" ? snapshot.docChanges().length : 1);
  } catch {
    // 계측 실패는 화면에 가는 스냅샷을 바꾸지 않는다.
  }
}

/** `onSnapshot`과 같고, 받은 몫을 `label`로 센다. */
export function listenMetered<T>(
  label: BrowserMeterLabel,
  target: Query<T>,
  onNext: (snapshot: QuerySnapshot<T>) => void,
  onError?: (error: FirestoreError) => void,
): Unsubscribe;
export function listenMetered<T>(
  label: BrowserMeterLabel,
  target: DocumentReference<T>,
  onNext: (snapshot: DocumentSnapshot<T>) => void,
  onError?: (error: FirestoreError) => void,
): Unsubscribe;
export function listenMetered<T>(
  label: BrowserMeterLabel,
  target: Query<T> | DocumentReference<T>,
  onNext: ((snapshot: QuerySnapshot<T>) => void) | ((snapshot: DocumentSnapshot<T>) => void),
  onError?: (error: FirestoreError) => void,
): Unsubscribe {
  const state = { seen: false };
  const next = (snapshot: QuerySnapshot<T> | DocumentSnapshot<T>) => {
    countSnapshot(label, snapshot as MeteredSnapshot, state);
    (onNext as (value: typeof snapshot) => void)(snapshot);
  };
  // 타입 오버로드를 고르지 못하는 합집합이라 한 번 넓혀 부른다 — 받는 쪽 타입은 위 오버로드가 지킨다.
  const listen = onSnapshot as unknown as (
    ref: typeof target, next: (snapshot: QuerySnapshot<T> | DocumentSnapshot<T>) => void, error?: (error: FirestoreError) => void,
  ) => Unsubscribe;
  return onError ? listen(target, next, onError) : listen(target, next);
}
