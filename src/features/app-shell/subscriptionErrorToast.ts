// src/features/app-shell/subscriptionErrorToast.ts
// 실시간 구독 실패 안내 — 서비스가 `notifySubscriptionError`로 올린 실패를 화면에 한 줄로 보인다(A4-024).
import toast from "react-hot-toast";

// 여러 구독이 동시에 실패해도 토스트가 쌓이지 않도록 고정 id로 하나만 유지한다.
const SUBSCRIPTION_ERROR_TOAST_ID = "subscription-error";

export function showSubscriptionErrorToast(): void {
  toast.error("데이터를 실시간으로 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.", {
    id: SUBSCRIPTION_ERROR_TOAST_ID,
  });
}
