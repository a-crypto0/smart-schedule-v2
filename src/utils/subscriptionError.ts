// src/utils/subscriptionError.ts
// 실시간 구독(onSnapshot) 실패를 화면으로 올리는 통로.
// 기존에는 console.error만 남겨 권한/네트워크 오류 시 달력·목록이 조용히 비거나
// 오래된 데이터를 보여줘 "앱이 고장난 줄" 오해하기 쉬웠다. 고령 사용자 배려로 안내를 표면화한다.
//
// 서비스는 여기로 실패를 **올리기만** 한다. 사용자에게 어떻게 보일지(한 줄 토스트)는 화면 쪽이 `onSubscriptionError`로
// 정한다 — utils·services가 UI 라이브러리(react-hot-toast)를 모르게(A4-024). 등록은 모든 화면이 늘 읽는
// `features/app-shell/AppProviders`가 한다.

type SubscriptionErrorListener = (context: string, error: unknown) => void;

let listener: SubscriptionErrorListener | null = null;

/** 구독 실패를 사용자에게 알릴 방법을 정한다(하나만 — 다시 부르면 바꾼다). 해지 함수를 돌려준다. */
export function onSubscriptionError(next: SubscriptionErrorListener): () => void {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

/** 구독 에러 콜백에서 호출: 콘솔에 원인을 남기고, 등록된 화면 안내로 넘긴다. */
export function notifySubscriptionError(context: string, err: unknown): void {
  console.error(`구독 오류(${context}):`, err);
  listener?.(context, err);
}
