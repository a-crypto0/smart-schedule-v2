// 실시간 구독(onSnapshot) 실패를 사용자에게 알린다.
// 기존에는 console.error만 남겨 권한/네트워크 오류 시 달력·목록이 조용히 비거나
// 오래된 데이터를 보여줘 "앱이 고장난 줄" 오해하기 쉬웠다. 고령 사용자 배려로 안내를 표면화한다.
import toast from "react-hot-toast";

// 여러 구독이 동시에 실패해도 토스트가 쌓이지 않도록 고정 id로 하나만 유지한다.
const SUBSCRIPTION_ERROR_TOAST_ID = "subscription-error";

/** 구독 에러 콜백에서 호출: 콘솔에 원인을 남기고 사용자에게 한 줄 안내를 띄운다. */
export function notifySubscriptionError(context: string, err: unknown): void {
  console.error(`구독 오류(${context}):`, err);
  toast.error("데이터를 실시간으로 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.", {
    id: SUBSCRIPTION_ERROR_TOAST_ID,
  });
}
