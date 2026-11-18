// src/lib/auth-context.tsx
"use client";
import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  type User,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, clearFirestoreCache, db } from "./firebase";
import { notifySessionEnded } from "./session-end";
import { hasRole } from "@/domain/access/roles";
import {
  loginPathForSessionEnd,
  sessionEndReasonFromAuthError,
  type SessionEndReason,
} from "@/domain/access/sessionEnd";
import type { AppUser } from "@/types";

/** 로그아웃 때 지울 브라우저 데이터 — 누구의 세션이 끝났는지(`uid`, 모르면 null)를 받는다. */
type LogoutCleanup = (session: { uid: string | null }) => Promise<void> | void;

const logoutCleanups = new Set<LogoutCleanup>();

/**
 * 세션이 끝날 때(로그아웃·비활성 계정 끊기) 함께 지울 것을 등록한다. 해지 함수를 돌려준다.
 *
 * lib는 services를 import하지 않는다(레이어 허용표) — 예전에는 여기서 달력 대상자-월 캐시를 직접 불러 지웠다(A4-024).
 * ⚠️ 등록은 **모든 화면이 늘 읽는 곳**에서 한다(`features/app-shell/AppProviders` — 루트 레이아웃, 로그인 화면 포함).
 * 필요할 때만 읽히는 서비스 모듈이 스스로 등록하게 두면, 그 모듈을 아직 안 읽은 화면에서 로그아웃할 때 캐시가 남는다(A4-006).
 */
export function registerLogoutCleanup(cleanup: LogoutCleanup): () => void {
  logoutCleanups.add(cleanup);
  return () => { logoutCleanups.delete(cleanup); };
}

function runLogoutCleanups(uid: string | null): Promise<unknown> {
  return Promise.all([...logoutCleanups].map(async (cleanup) => cleanup({ uid })));
}

/** 세션이 끝난 뒤 지울 브라우저 데이터 — Firestore 영속 캐시(공유 PC 정책일 때만)와 등록된 정리(그 사람의 대상자-월 캐시). */
function clearSessionData(uid: string | null): Promise<unknown> {
  return Promise.all([clearFirestoreCache(), runLogoutCleanups(uid)]);
}

/**
 * 세션 끝내기에 쓰는 모듈 상태 — `endSession`은 React 밖(화면 안내 등록)에서 불리므로 모듈에 둔다(AuthProvider는 하나다).
 * AuthProvider가 처음 그려질 때 비운다.
 */
const sessionState = {
  /** 지금 로그인돼 있는 Firebase 사용자 — 바깥에서 세션이 끝나면(웹 SDK 로그아웃) 이 사용자에게 이유를 묻는다. */
  signedIn: null as User | null,
  /** 마지막으로 로그인돼 있던 사람 — 웹 SDK가 이미 로그아웃한 뒤에도 누구의 캐시를 지울지 안다. */
  lastUid: null as string | null,
  /** 이 탭이 스스로 세션을 끝내는 중 — 뒤따르는 '로그아웃됨' 알림을 바깥에서 끝난 세션으로 오인하지 않게. */
  endingHere: false,
};

/**
 * 웹 SDK가 스스로 로그아웃했을 때(토큰 갱신이 `auth/user-token-expired`·`auth/user-disabled`로 거부되면 SDK가 signOut한다)
 * 그 이유를 묻는다 — 끝난 사용자의 토큰을 한 번 새로 받아 본다(Firestore 읽기가 아니라 Auth 토큰 요청 1회).
 * 받아지면 세션은 멀쩡했다(다른 탭에서 로그아웃) — 안내하지 않는다. 망 오류도 안내하지 않는다.
 */
async function reasonForEndedSession(previous: User): Promise<SessionEndReason | null> {
  try {
    await previous.getIdToken(true);
    return null;
  } catch (error) {
    return sessionEndReasonFromAuthError(error);
  }
}

/** 로그인 화면으로 새로 띄운다. 이미 같은 안내를 띄운 로그인 화면이면 다시 옮기지 않는다 — 되풀이 이동을 막는다. */
function goToLogin(path: string): void {
  if (typeof window === "undefined") return;
  const { pathname, search } = window.location;
  if (pathname === "/login" && `${pathname}${search}` === path) return;
  window.location.replace(path);
}

/**
 * 끝난 세션(로그인 만료·계정 사용 중지)을 마무리한다 — 로그아웃 → 브라우저 데이터 정리 → 이유를 실은 로그인 화면.
 * 화면 안내(`features/app-shell/sessionEndNotice`)가 `notifySessionEnded`를 받아 부른다(사용자 결정 2026-11-18).
 * 로그인 화면은 주소의 이유(`?session=expired|inactive`)로 같은 안내를 보인다 — 새로 고침하면 알림 토스트는 사라진다.
 */
export async function endSession(reason: SessionEndReason): Promise<void> {
  const uid = auth.currentUser?.uid ?? sessionState.lastUid;
  sessionState.endingHere = true;
  await signOut(auth);
  await clearSessionData(uid);
  goToLogin(loginPathForSessionEnd(reason));
}

/**
 * Firebase 세션은 있는데 사용자 문서(`users/{uid}`)로 로그인 상태를 확정하지 못한 이유.
 * user는 null이지만 "로그아웃 상태"와 다르다 — 화면이 로그인 화면으로 무조건 보내지 않고
 * 이유와 함께 '다시 시도'·'로그아웃'을 보여야 한다(A4-001).
 */
export type AuthProfileError = "profile-load-failed" | "profile-missing";

/** login()이 사용자 문서 때문에 실패한 이유 — 로그인 화면이 문구를 고른다. */
export class AuthProfileLoadError extends Error {
  constructor(readonly reason: AuthProfileError | "inactive") {
    super(`auth-profile-${reason}`);
    this.name = "AuthProfileLoadError";
  }
}

/** 일시 오류(불안정한 모바일 망·콜드 스타트 오프라인) 재시도 간격 — 첫 시도 + 이 개수만큼 더 읽는다. */
export const PROFILE_RETRY_DELAYS_MS: readonly number[] = [500, 1500];

type ProfileResult =
  | { kind: "active"; user: AppUser }
  | { kind: "inactive" }
  | { kind: "missing" }
  | { kind: "failed"; error: unknown };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 사용자 문서를 읽는다. 없는 문서는 다시 읽어도 같으므로 재시도는 읽기 **오류**에만 한다. */
async function readProfile(uid: string): Promise<ProfileResult> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= PROFILE_RETRY_DELAYS_MS.length; attempt += 1) {
    if (attempt > 0) await wait(PROFILE_RETRY_DELAYS_MS[attempt - 1]);
    try {
      const snap = await getDoc(doc(db, "users", uid));
      if (!snap.exists()) return { kind: "missing" };
      const data = snap.data() as AppUser;
      return data.isActive ? { kind: "active", user: { ...data, uid } } : { kind: "inactive" };
    } catch (error) {
      lastError = error;
    }
  }
  return { kind: "failed", error: lastError };
}

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  /** 세션은 있는데 사용자 문서를 확정하지 못한 이유. 로그아웃 상태면 null. */
  authError: AuthProfileError | null;
  login: (loginId: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** 지금 세션의 사용자 문서를 다시 읽는다 — `authError` 화면의 '다시 시도'. */
  retryProfile: () => Promise<void>;
  refreshUser: () => Promise<void>;
  isAdmin: () => boolean;
  isStaff: () => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<AuthProfileError | null>(null);
  const inflight = useRef<{ uid: string; promise: Promise<ProfileResult> } | null>(null);
  // login()이 도는 중이면 비활성 계정 안내는 로그인 화면의 오류 띠가 맡는다 — 끝난 세션 안내를 겹쳐 띄우지 않는다.
  const loginsInFlight = useRef(0);

  // 리스너와 login()이 같은 uid를 동시에 읽으면 한 번 읽은 결과를 나눠 쓴다 — 새 세션 로그인은
  // 리스너도 함께 불리므로, 나누지 않으면 로그인마다 사용자 문서 읽기가 1건 더 나간다.
  const loadProfile = useCallback((uid: string): Promise<ProfileResult> => {
    if (inflight.current?.uid === uid) return inflight.current.promise;
    const promise = readProfile(uid)
      .then(async (result) => {
        // 비활성 계정은 세션을 끊는다(종전 동작). 공유 결과 안에서 한 번만.
        // 등록된 로그아웃 정리(그 사람의 대상자-월 캐시)도 돌린다 — 사용 중지된 계정의 근무 문서가 디스크에 남지 않게(A4-006).
        if (result.kind === "inactive") {
          sessionState.endingHere = true;
          await Promise.all([signOut(auth), runLogoutCleanups(uid)]);
        }
        if (result.kind === "failed") console.error("auth-context: 사용자 문서 로드 실패", result.error);
        return result;
      })
      .finally(() => {
        if (inflight.current?.promise === promise) inflight.current = null;
      });
    inflight.current = { uid, promise };
    return promise;
  }, []);

  const applyProfile = useCallback((result: ProfileResult) => {
    if (result.kind === "active") {
      setUser(result.user);
      setAuthError(null);
      return;
    }
    setUser(null);
    // 비활성은 세션을 끊었으니 로그아웃 상태다(이유 없음). 나머지는 세션이 살아 있다.
    setAuthError(result.kind === "missing" ? "profile-missing" : result.kind === "failed" ? "profile-load-failed" : null);
  }, []);

  useEffect(() => {
    sessionState.signedIn = null;
    sessionState.lastUid = null;
    sessionState.endingHere = false;
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      // 읽기가 끝내 실패해도 반드시 loading을 풀어야 앱이 스피너에 갇히지 않는다.
      try {
        if (firebaseUser) {
          sessionState.signedIn = firebaseUser;
          sessionState.lastUid = firebaseUser.uid;
          sessionState.endingHere = false;
          const result = await loadProfile(firebaseUser.uid);
          applyProfile(result);
          // 열어 둔 세션(새로 고침·다시 방문)이 사용 중지된 계정이었다 — 말없이 로그인 화면으로 보내지 않고 이유를 알린다.
          if (result.kind === "inactive" && loginsInFlight.current === 0) notifySessionEnded("inactive");
        } else {
          const previous = sessionState.signedIn;
          sessionState.signedIn = null;
          setUser(null);
          setAuthError(null);
          // 이 탭이 끝낸 것이 아닌데 로그아웃됐다 — 웹 SDK가 폐기·사용 중지를 알아채고 스스로 끊었을 수 있다(A4-012).
          if (previous && !sessionState.endingHere) {
            void reasonForEndedSession(previous).then((reason) => {
              if (reason) notifySessionEnded(reason);
            });
          }
        }
      } finally {
        setLoading(false);
      }
    });
    return unsub;
  }, [applyProfile, loadProfile]);

  const login = async (loginId: string, password: string) => {
    const email = `${loginId}@center.local`;
    loginsInFlight.current += 1;
    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      // ⚠️ 리스너에 기대지 않고 여기서 사용자 문서를 직접 읽는다(A4-001). 세션이 살아 있는 **같은 uid**로
      // 다시 로그인하면 Firebase가 onAuthStateChanged를 다시 부르지 않는다 — 문서 로드가 한 번 실패한
      // 뒤에는 user가 null로 남아 /login ↔ /dashboard를 오갔고, 새로 고침 말고는 빠져나갈 길이 없었다.
      const result = await loadProfile(credential.user.uid);
      applyProfile(result);
      if (result.kind === "active") return;
      throw new AuthProfileLoadError(
        result.kind === "inactive" ? "inactive" : result.kind === "missing" ? "profile-missing" : "profile-load-failed",
      );
    } finally {
      loginsInFlight.current -= 1;
    }
  };

  const logout = async () => {
    // signOut 뒤에는 currentUser가 비므로 누구의 캐시를 지울지 먼저 잡아 둔다.
    const uid = auth.currentUser?.uid ?? user?.uid ?? null;
    sessionState.endingHere = true;
    await signOut(auth);
    setUser(null);
    setAuthError(null);
    // Firestore 영속 캐시 비우기는 공유 PC 배포(NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1)에서만 동작한다 —
    // 기본은 캐시를 유지해 재로그인 시 전량 재읽기(=재과금)를 피한다.
    // terminate된 Firestore 인스턴스는 재사용할 수 없고, 로그아웃 후에도 리스너가 남으면
    // 권한 오류가 나므로 어느 쪽이든 하드 내비게이션으로 앱을 새로 띄운다.
    // 등록된 로그아웃 정리(`registerLogoutCleanup`)를 돌린다 — 달력 대상자-월 브라우저 캐시는 **로그아웃한 사람의
    // 항목을 늘 지운다**(A4-006 — 근무 문서·메모가 들어 있다). 그 사람이 다시 로그인하면 보던 달을 서버에서 한 번 더
    // 받는다(대상자당 ≈4 읽기). 공유 PC 정책이면 다른 사람 항목까지 전부 비운다.
    await clearSessionData(uid);
    if (typeof window !== "undefined") window.location.replace("/login");
  };

  const retryProfile = useCallback(async () => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      setUser(null);
      setAuthError(null);
      return;
    }
    const result = await loadProfile(firebaseUser.uid);
    applyProfile(result);
    if (result.kind === "inactive") notifySessionEnded("inactive");
  }, [applyProfile, loadProfile]);

  const refreshUser = useCallback(async () => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      setUser(null);
      return;
    }
    const snap = await getDoc(doc(db, "users", firebaseUser.uid));
    if (!snap.exists()) return;
    const data = snap.data() as AppUser;
    if (data.isActive) {
      setUser({ ...data, uid: firebaseUser.uid });
    } else {
      sessionState.endingHere = true;
      await Promise.all([signOut(auth), runLogoutCleanups(firebaseUser.uid)]);
      setUser(null);
      // 쓰는 도중 사용 중지됐다 — 이유를 알리고 로그인 화면으로(사용자 결정 2026-11-18).
      notifySessionEnded("inactive");
    }
  }, []);

  const isAdmin = useCallback(() => hasRole(user, "admin"), [user]);
  const isStaff = useCallback(() => hasRole(user, "staff"), [user]);

  return (
    <AuthContext.Provider value={{ user, loading, authError, login, logout, retryProfile, refreshUser, isAdmin, isStaff }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
