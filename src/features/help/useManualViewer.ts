// src/features/help/useManualViewer.ts
// 로그인한 사람이 어떤 연습을 볼지 — 역할은 합집합이라 겸직이면 양쪽 연습을 다 본다.
"use client";
import { hasAnyRole, hasRole } from "@/domain/access/roles";
import type { ManualViewer } from "@/features/help/manualLessons";
import { useAuth } from "@/lib/auth-context";

export function useManualViewer(): ManualViewer {
  const { user } = useAuth();
  if (!user) return { manager: false, admin: false, worker: false, coach: false };
  return {
    manager: hasAnyRole(user, ["admin", "staff"]),
    admin: hasRole(user, "admin"),
    worker: hasRole(user, "worker"),
    coach: hasRole(user, "coach"),
  };
}
