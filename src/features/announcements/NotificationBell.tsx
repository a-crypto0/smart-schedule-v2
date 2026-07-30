"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { subscribeMyAnnouncements, markAnnouncementsRead } from "@/services/announcement.service";
import { AnnouncementComposeModal } from "@/features/announcements/AnnouncementComposeModal";
import { hasAnyRole } from "@/domain/access/roles";
import type { Announcement } from "@/types";

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

export function NotificationBell({ className = "" }: { className?: string }) {
  const { user, refreshUser } = useAuth();
  const [items, setItems] = useState<Announcement[]>([]);
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const canCompose = hasAnyRole(user, ["admin", "staff"]);

  useEffect(() => {
    if (!user) return;
    return subscribeMyAnnouncements(user.uid, setItems);
  }, [user]);

  const unreadCount = useMemo(() => {
    const readAt = user?.announcementsReadAt ? new Date(user.announcementsReadAt).getTime() : 0;
    return items.filter((a) => new Date(a.createdAt).getTime() > readAt).length;
  }, [items, user?.announcementsReadAt]);

  // 바깥 클릭 시 닫기.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  async function handleOpen() {
    const next = !open;
    setOpen(next);
    if (next && unreadCount > 0) {
      try {
        await markAnnouncementsRead();
        await refreshUser();
      } catch {
        /* 확인 시각 갱신 실패는 조용히 무시(다음 열람 시 재시도) */
      }
    }
  }

  if (!user) return null;

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <button
        type="button"
        onClick={handleOpen}
        aria-label={unreadCount > 0 ? `공지 ${unreadCount}건 안 읽음` : "공지"}
        className="relative grid size-11 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-9"
      >
        <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-destructive px-1 text-xs font-bold text-destructive-foreground">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[92vw] overflow-hidden rounded-xl border border-border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="text-sm font-semibold text-foreground">공지</span>
            {canCompose && (
              <button
                type="button"
                onClick={() => { setComposing(true); setOpen(false); }}
                className="text-sm font-medium text-primary hover:underline"
              >
                새 공지
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">받은 공지가 없습니다.</p>
            ) : (
              items.map((a) => (
                <article key={a.id} className="border-b border-border/60 px-4 py-3 last:border-b-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-sm font-semibold text-foreground">{a.title}</h4>
                    <time className="shrink-0 text-xs text-muted-foreground">{formatWhen(a.createdAt)}</time>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{a.body}</p>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {a.targetType === "center" ? "센터 전체" : a.clientName ?? "대상자"} · {a.createdByName}
                  </p>
                </article>
              ))
            )}
          </div>
        </div>
      )}

      <AnnouncementComposeModal isOpen={composing} onClose={() => setComposing(false)} />
    </div>
  );
}
