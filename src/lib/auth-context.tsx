// src/lib/auth-context.tsx
"use client";
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, clearFirestoreCache, db } from "./firebase";
import { hasRole } from "@/domain/access/roles";
import { clearClientMonthCache } from "@/services/client-month-cache";
import type { AppUser } from "@/types";

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  login: (loginId: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  isAdmin: () => boolean;
  isStaff: () => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      // getDoc 실패(네트워크/권한) 시에도 반드시 loading을 풀어야 앱이 스피너에 갇히지 않는다.
      try {
        if (firebaseUser) {
          const snap = await getDoc(doc(db, "users", firebaseUser.uid));
          if (snap.exists()) {
            const data = snap.data() as AppUser;
            if (data.isActive) {
              setUser({ ...data, uid: firebaseUser.uid });
            } else {
              await signOut(auth);
              setUser(null);
            }
          }
        } else {
          setUser(null);
        }
      } catch (error) {
        console.error("auth-context: 사용자 문서 로드 실패", error);
        setUser(null);
      } finally {
        setLoading(false);
      }
    });
    return unsub;
  }, []);

  const login = async (loginId: string, password: string) => {
    const email = `${loginId}@center.local`;
    await signInWithEmailAndPassword(auth, email, password);
  };

  const logout = async () => {
    await signOut(auth);
    setUser(null);
    // 캐시 비우기는 공유 PC 배포(NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1)에서만 동작한다 —
    // 기본은 캐시를 유지해 재로그인 시 전량 재읽기(=재과금)를 피한다.
    // terminate된 Firestore 인스턴스는 재사용할 수 없고, 로그아웃 후에도 리스너가 남으면
    // 권한 오류가 나므로 어느 쪽이든 하드 내비게이션으로 앱을 새로 띄운다.
    // 달력 대상자-월 브라우저 캐시도 같은 정책을 따른다(메모리는 늘 비운다).
    await Promise.all([clearFirestoreCache(), clearClientMonthCache()]);
    if (typeof window !== "undefined") window.location.replace("/login");
  };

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
      await signOut(auth);
      setUser(null);
    }
  }, []);

  const isAdmin = useCallback(() => hasRole(user, "admin"), [user]);
  const isStaff = useCallback(() => hasRole(user, "staff"), [user]);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser, isAdmin, isStaff }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be inside AuthProvider");
  return ctx;
}
