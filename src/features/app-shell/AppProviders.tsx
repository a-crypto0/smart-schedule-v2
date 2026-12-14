// src/features/app-shell/AppProviders.tsx
// 루트 레이아웃이 **모든 화면**(로그인·가입·비밀번호 변경 포함)을 감싸는 클라이언트 틀 — 로그인 상태와 앱 전역 연결.
//
// 아래 등록은 이 모듈을 읽을 때 한 번 일어난다. 루트 레이아웃이 늘 이 파일을 읽으므로, 어느 화면에서
// 로그아웃·비활성 계정 끊기가 일어나도, 어느 화면의 구독이 실패해도, 어느 화면에서 로그인이 끝나도 등록돼 있다.
// 필요할 때만 읽히는 서비스 모듈이 스스로 등록하게 두면 그 모듈을 아직 안 읽은 화면에서 빠진다(A4-024·A4-006).
"use client";
import type { ReactNode } from "react";
import { AuthProvider, registerLogoutCleanup } from "@/lib/auth-context";
import { onSessionEnded } from "@/lib/session-end";
import { clearClientMonthCache } from "@/services/client-month-cache";
import { startReadMeterReporting } from "@/services/read-meter-report";
import { closeSharedSubscriptions } from "@/services/shared-subscription";
import { clearHistoricalScheduleCacheOnLogout } from "@/utils/scheduleHistoryCache";
import { onSubscriptionError } from "@/utils/subscriptionError";
import { createSessionEndHandler } from "./sessionEndNotice";
import { showSubscriptionErrorToast } from "./subscriptionErrorToast";

// 로그아웃한 사람(uid)의 달력 대상자-월 캐시는 정책과 무관하게 늘 지운다 — 근무 문서·메모가 들어 있다(A4-006).
registerLogoutCleanup(({ uid }) => clearClientMonthCache({ uid }));
// 화면을 오가며 나눠 쓰던 리스너(그 해 단가표)는 로그아웃하면 닫는다 — 다음 사람에게 앞사람 리스너가 남지 않게.
registerLogoutCleanup(() => closeSharedSubscriptions());
// 이 탭의 이월 요약(sessionStorage)도 지운다 — 탭을 닫기 전까지 앞사람의 근무 요약이 남았다(설계 D8-06).
registerLogoutCleanup(() => clearHistoricalScheduleCacheOnLogout());
onSubscriptionError(showSubscriptionErrorToast);
// 로그인 만료·계정 사용 중지는 한 번 알리고 로그아웃해 로그인 화면으로(사용자 결정 2026-11-18, A4-012).
onSessionEnded(createSessionEndHandler());
// 브라우저 리스너 읽기 계측 보내기(설계 D7-03) — 에뮬레이터·`NEXT_PUBLIC_READ_METER=0` 빌드는 보내지 않는다.
startReadMeterReporting();

export function AppProviders({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
