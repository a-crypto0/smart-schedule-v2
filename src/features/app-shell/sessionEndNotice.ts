// src/features/app-shell/sessionEndNotice.ts
// 끝난 세션(로그인 만료·폐기, 계정 사용 중지) 안내 — 서비스·로그인 상태가 `notifySessionEnded`로 올린 것을
// 한 번 알리고, 로그아웃한 뒤 이유를 실은 로그인 화면으로 보낸다(사용자 결정 2026-11-18, A4-012).
//
// 예전에는 서버가 401 `invalid-token`·403 `active-user-required`로 거부해도 화면마다 "저장하지 못했습니다 (invalid-token)"
// 같은 토스트만 떴고, 웹 SDK가 스스로 로그아웃하면 말없이 로그인 화면으로 넘어갔다.
import toast from "react-hot-toast";
import { endSession } from "@/lib/auth-context";
import { SESSION_END_MESSAGES, type SessionEndReason } from "@/domain/access/sessionEnd";

// 고정 id — 같은 안내가 쌓이지 않는다.
const SESSION_END_TOAST_ID = "session-ended";

/**
 * 첫 안내 뒤 이 시간 동안 오는 알림은 버린다. 한꺼번에 실패한 요청들(달력은 여러 요청을 함께 보낸다)이 각자 알려도
 * 안내·로그아웃은 한 번이다. 로그아웃은 화면을 새로 띄우므로 보통은 그 전에 끝난다 — 영원히 막지 않는 것은, 이미 같은
 * 안내를 띄운 로그인 화면이라 옮기지 않은 채 다시 로그인한 뒤에도 다음 만료를 알리기 위해서다.
 */
export const SESSION_END_QUIET_MS = 10_000;

interface SessionEndDeps {
  /** 사용자에게 알린다. */
  notice: (message: string) => void;
  /** 로그아웃 → 브라우저 데이터 정리 → 로그인 화면(`lib/auth-context`의 `endSession`). */
  end: (reason: SessionEndReason) => Promise<void>;
  now: () => number;
}

const defaultDeps: SessionEndDeps = {
  notice: (message) => { toast.error(message, { id: SESSION_END_TOAST_ID }); },
  end: endSession,
  now: () => Date.now(),
};

/** `onSessionEnded`에 등록할 안내. 처음 온 이유를 쓴다. */
export function createSessionEndHandler(overrides: Partial<SessionEndDeps> = {}): (reason: SessionEndReason) => void {
  const deps = { ...defaultDeps, ...overrides };
  let handledAt: number | null = null;
  return (reason) => {
    const now = deps.now();
    if (handledAt !== null && now - handledAt < SESSION_END_QUIET_MS) return;
    handledAt = now;
    deps.notice(SESSION_END_MESSAGES[reason]);
    void deps.end(reason).catch((error: unknown) => {
      // 로그아웃이 실패해도 안내는 이미 보였다 — 사용자가 직접 로그아웃할 수 있다.
      console.error("끝난 세션 정리 실패:", error);
    });
  };
}
