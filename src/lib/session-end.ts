// src/lib/session-end.ts
// 끝난 세션(로그인 만료·폐기, 계정 사용 중지)을 화면으로 올리는 통로(사용자 결정 2026-11-18, A4-012).
//
// 올리는 곳은 둘이다 — 서버 API 응답을 보는 `services/api-client`와, 웹 SDK가 스스로 로그아웃한 것을 보는
// `lib/auth-context`. 그래서 services와 lib이 함께 읽을 수 있는 lib에 둔다(lib은 utils를 import하지 못한다).
// 사용자에게 어떻게 보일지(알림 → 로그아웃 → 로그인 화면)는 화면 쪽이 `onSessionEnded`로 정한다 — 등록은 모든 화면이
// 늘 읽는 `features/app-shell/AppProviders`가 한다(구독 실패 안내 `onSubscriptionError`와 같은 틀).
import { sessionEndReasonFromAuthError, type SessionEndReason } from "@/domain/access/sessionEnd";

type SessionEndListener = (reason: SessionEndReason) => void;

let listener: SessionEndListener | null = null;

/** 끝난 세션을 알릴 방법을 정한다(하나만 — 다시 부르면 바꾼다). 해지 함수를 돌려준다. */
export function onSessionEnded(next: SessionEndListener): () => void {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

/** 세션이 끝났다고 올린다. 여러 요청이 한꺼번에 실패하면 여러 번 올 수 있다 — 한 번만 보이는 것은 받는 쪽이 맡는다. */
export function notifySessionEnded(reason: SessionEndReason): void {
  listener?.(reason);
}

/** 토큰을 새로 받을 수 있는 로그인 사용자(Firebase `User`의 일부). */
interface TokenOwner {
  getIdToken(forceRefresh?: boolean): Promise<string>;
}

/**
 * 세션이 정말 끝났는지 이 사용자의 토큰을 새로 받아 본다 — Auth 토큰 요청 1회(Firestore 읽기 아님).
 * 받아지면 세션은 살아 있다(null). 웹 SDK가 폐기·만료·사용 중지로 거부하면 그 이유 — SDK는 이때 스스로 로그아웃도 한다.
 * 망 오류 등 다른 실패도 null이다 — 끝났다고 볼 수 없다.
 *
 * 서버의 401 `invalid-token`은 세션이 끝난 것만 뜻하지 않는다(서버가 공개키·사용자 조회에 실패해도, 기기 시계가 틀려 낡은 토큰을
 * 보내도 같은 코드다). 그래서 api-client는 401을 받으면 이것으로 확인한 뒤에만 올린다. auth-context는 웹 SDK가 로그아웃했을 때
 * 다른 탭의 로그아웃과 가르는 데 쓴다.
 */
export async function probeSessionEnd(user: TokenOwner): Promise<SessionEndReason | null> {
  try {
    await user.getIdToken(true);
    return null;
  } catch (error) {
    return sessionEndReasonFromAuthError(error);
  }
}
