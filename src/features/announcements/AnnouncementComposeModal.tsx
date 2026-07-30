"use client";
import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth-context";
import { subscribeClientsForUser } from "@/services/settings.service";
import { sendAnnouncement } from "@/services/announcement.service";
import { hasRole } from "@/domain/access/roles";
import { ANNOUNCEMENT_BODY_MAX, ANNOUNCEMENT_TITLE_MAX, type AnnouncementTarget, type Client } from "@/types";
import toast from "react-hot-toast";

export function AnnouncementComposeModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const isAdmin = hasRole(user, "admin");
  const [clients, setClients] = useState<Client[]>([]);
  const [target, setTarget] = useState<AnnouncementTarget>("client");
  const [clientId, setClientId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isOpen || !user) return;
    return subscribeClientsForUser(user, (list) => {
      // staff(비관리자)는 담당 대상자에게만 공지 가능 — 서버 규칙과 일치.
      const scoped = isAdmin ? list : list.filter((c) => c.assignedStaffIds?.includes(user.uid));
      setClients(scoped.filter((c) => c.isActive));
    });
  }, [isOpen, user, isAdmin]);

  const targetableClients = useMemo(() => clients, [clients]);

  async function handleSend() {
    if (!title.trim() || !body.trim()) {
      toast.error("제목과 내용을 입력해 주세요.");
      return;
    }
    if (target === "client" && !clientId) {
      toast.error("공지할 대상자를 선택해 주세요.");
      return;
    }
    setSending(true);
    try {
      await sendAnnouncement({
        title: title.trim(),
        body: body.trim(),
        targetType: target,
        ...(target === "client" && { clientId }),
      });
      toast.success("공지를 보냈습니다.");
      setTitle("");
      setBody("");
      setClientId("");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "공지 발송에 실패했습니다.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="공지 보내기">
      <div className="space-y-4">
        <div>
          <span className="form-label">받는 대상</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTarget("client")}
              className={`flex-1 rounded-lg border px-3 py-2 text-sm ${target === "client" ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
            >
              대상자별 담당 인력
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setTarget("center")}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm ${target === "center" ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
              >
                센터 전체
              </button>
            )}
          </div>
        </div>

        {target === "client" && (
          <div>
            <label className="form-label" htmlFor="announce-client">대상자</label>
            <select
              id="announce-client"
              className="form-select"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            >
              <option value="">대상자 선택…</option>
              {targetableClients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {targetableClients.length === 0 && (
              <p className="form-error mt-1">담당 대상자가 없습니다. 설정 → 대상자에서 담당 인력을 지정해 주세요.</p>
            )}
          </div>
        )}

        <div>
          <label className="form-label" htmlFor="announce-title">제목</label>
          <input
            id="announce-title"
            className="form-input"
            value={title}
            maxLength={ANNOUNCEMENT_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="예: 이번 주 회의 안내"
          />
        </div>

        <div>
          <label className="form-label" htmlFor="announce-body">내용</label>
          <textarea
            id="announce-body"
            className="form-input min-h-28"
            value={body}
            maxLength={ANNOUNCEMENT_BODY_MAX}
            onChange={(e) => setBody(e.target.value)}
            placeholder="공지 내용을 입력하세요."
          />
        </div>

        <div className="flex gap-2 pt-1">
          <Button variant="secondary" className="flex-1" onClick={onClose} disabled={sending}>취소</Button>
          <Button className="flex-1" onClick={handleSend} disabled={sending}>
            {sending ? "보내는 중…" : "공지 보내기"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
