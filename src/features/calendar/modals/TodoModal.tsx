// src/features/calendar/modals/TodoModal.tsx
"use client";
import { useEffect, useId, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { saveTodo, deleteTodo } from "@/services/todo.service";
import { useAuth } from "@/lib/auth-context";
import { getAssignableClients, isAssignedToClient } from "@/domain/access/permissions";
import { canEditScheduling, hasRole } from "@/domain/access/roles";
import toast from "react-hot-toast";
import type { TodoWrite } from "@/domain/schedule/undoPrecondition";
import type { TodoModalState, Client, Todo } from "@/types";
import { TimeInput } from "@/components/ui/TimeInput";

interface Props {
  state: TodoModalState;
  clients: Client[];
  onClose: () => void;
  // 수정 성공 시 편집 직전 문서를 부모에 전달 — 세션 실행취소 스택에 쌓기 위함
  onEdited?: (before: Todo, written: TodoWrite) => void;
}

export function TodoModal({ state, clients, onClose, onEdited }: Props) {
  const { user } = useAuth();
  const fieldId = useId();
  const [isSaving, setIsSaving] = useState(false);
  const [content, setContent] = useState("");
  const [clientId, setClientId] = useState("");
  const [hasTime, setHasTime] = useState(false);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("12:00");
  // 공개 범위(B5-013) — 기본은 사회복지사만. 할 일 내용에 상담·내부 메모가 적히므로 지원인력에게는
  // 체크한 것만 보인다(필드가 없는 기존 할 일도 사회복지사만).
  const [visibleToWorkers, setVisibleToWorkers] = useState(false);
  // 검증 오류: 필드 인라인 + form 배너(토스트는 놓치기 쉬워 저장 차단 오류는 화면에 남긴다)
  const [errors, setErrors] = useState<{ content?: string; client?: string; time?: string; form?: string }>({});

  useEffect(() => {
    setErrors({});
    setContent(state.data?.content ?? "");
    // 수정이면 기존 대상자, 추가면 달력에서 선택한 대상자(1명)를 미리 채운다.
    setClientId(state.data ? (state.data.clientId ?? "") : (state.presetClientId ?? ""));
    setHasTime(!!(state.data?.startTime));
    setStartTime(state.data?.startTime ?? "09:00");
    setEndTime(state.data?.endTime ?? "12:00");
    setVisibleToWorkers(state.data?.visibleToWorkers === true);
  }, [state]);

  // 사회복지사(관리자 권한 없음)는 담당 대상자만 선택 가능 — 근무 모달과 동일 규칙
  const availableClients = getAssignableClients(user, clients);

  if (!state.isOpen || !state.date) return null;

  const handleSave = async () => {
    if (isSaving) return;
    if (!user) { setErrors({ form: "로그인이 필요합니다." }); return; }

    if (!canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }

    // 필드별 검증을 모아 한 번에 표시
    const next: { content?: string; client?: string; time?: string; form?: string } = {};
    if (!content.trim()) next.content = "내용을 입력해주세요.";
    // 센터 공통(대상자 없음) 할일은 관리자만 생성 가능
    if (!hasRole(user, "admin") && !clientId) next.client = "대상자를 선택해주세요.";
    if (hasTime && startTime >= endTime) next.time = "종료 시간은 시작 시간보다 이후여야 합니다.";
    if (next.content || next.client || next.time) {
      setErrors(next);
      return;
    }

    if (clientId && !isAssignedToClient(user, clientId, clients)) {
      setErrors({ form: "담당하지 않는 대상자의 할 일을 수정할 수 없습니다." });
      return;
    }
    setErrors({});

    const client = clients.find((c) => c.id === clientId);
    setIsSaving(true);
    try {
      const todoData = {
        date: state.date!,
        clientId: clientId || null,
        clientName: client?.name ?? "",
        content: content.trim(),
        isDone: state.data?.isDone ?? false,
        ...(hasTime && { startTime, endTime }),
        // 센터 공통(대상자 없음)은 지원인력이 볼 길이 없어 늘 false다(서버도 같게 저장한다).
        visibleToWorkers: clientId ? visibleToWorkers : false,
        createdBy: user.uid,
        updatedBy: user.uid,
      };
      await saveTodo(todoData, state.data?.id);

      // 수정이면 편집 직전 스냅샷을 부모에 넘겨 실행취소 스택에 쌓는다(추가·삭제는 제외)
      if (state.mode === "edit" && state.data) onEdited?.(state.data, todoData);
      toast.success(state.mode === "create" ? "할 일이 추가됐습니다." : "수정됐습니다.");
      onClose();
    } catch {
      setErrors({ form: "저장 중 오류가 발생했습니다." });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!state.data?.id || !user || isSaving) return;

    if (!canEditScheduling(user)) {
      setErrors({ form: "권한이 없습니다." });
      return;
    }

    if (state.data.clientId && !isAssignedToClient(user, state.data.clientId, clients)) {
      setErrors({ form: "담당하지 않는 대상자의 할 일을 삭제할 수 없습니다." });
      return;
    }

    if (!confirm("이 할 일을 삭제하시겠습니까?")) return;
    setIsSaving(true);
    try {
      await deleteTodo(state.data.id);

      toast.success("삭제됐습니다.");
      onClose();
    } catch {
      setErrors({ form: "삭제 중 오류가 발생했습니다." });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen={state.isOpen} onClose={onClose} title={state.mode === "create" ? "할 일 추가" : "할 일 수정"}>
      <div className="space-y-3">
        {errors.form && (
          <p className="rounded-lg bg-destructive/10 text-destructive text-sm px-3 py-2.5" role="alert">
            {errors.form}
          </p>
        )}
        <div>
          <span className="form-label">날짜</span>
          <p className="text-base text-foreground">{state.date}</p>
        </div>
        <div>
          <label htmlFor={`${fieldId}-client`} className="form-label">대상자 (선택)</label>
          <select id={`${fieldId}-client`} value={clientId} onChange={(e) => { setClientId(e.target.value); setErrors({}); }} className="form-select" aria-invalid={errors.client ? "true" : undefined}>
            {hasRole(user, "admin") && <option value="">센터 공통</option>}
            {availableClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {errors.client && <p className="form-error">{errors.client}</p>}
          {/* 대상자를 고른 할 일만 담당 지원인력에게 열 수 있다 — 센터 공통 할 일은 지원인력이 보지 않는다. */}
          {clientId && (
            <label className="mt-2 flex items-start gap-2 text-base cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={visibleToWorkers}
                onChange={(e) => setVisibleToWorkers(e.target.checked)}
                className="mt-0.5 w-5 h-5 shrink-0 accent-amber-500"
                aria-describedby={`${fieldId}-visibility-help`}
              />
              <span>
                담당 지원인력에게도 보이기
                <span id={`${fieldId}-visibility-help`} className="block text-sm text-muted-foreground">
                  체크하지 않으면 사회복지사만 봅니다.
                </span>
              </span>
            </label>
          )}
        </div>
        <div>
          <label htmlFor={`${fieldId}-content`} className="form-label">내용</label>
          <textarea
            id={`${fieldId}-content`}
            value={content}
            onChange={(e) => { setContent(e.target.value); setErrors({}); }}
            className="form-input h-20 py-2 resize-none"
            placeholder="할 일 내용 입력"
            aria-invalid={errors.content ? "true" : undefined}
            autoFocus
          />
          {errors.content && <p className="form-error">{errors.content}</p>}
        </div>
        <div>
          <label className="flex items-center gap-2 text-base cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={hasTime}
              onChange={(e) => setHasTime(e.target.checked)}
              className="w-5 h-5 accent-amber-500"
            />
            시간 지정
          </label>
          {hasTime && (
            <>
              <div className="flex gap-2 mt-2">
                <div className="flex-1">
                  <label htmlFor={`${fieldId}-start`} className="form-label">시작</label>
                  <TimeInput id={`${fieldId}-start`} value={startTime} onChange={(value) => { setStartTime(value); setErrors({}); }} className="form-input" aria-invalid={errors.time ? "true" : undefined} />
                </div>
                <div className="flex-1">
                  <label htmlFor={`${fieldId}-end`} className="form-label">종료</label>
                  <TimeInput id={`${fieldId}-end`} value={endTime} onChange={(value) => { setEndTime(value); setErrors({}); }} className="form-input" aria-invalid={errors.time ? "true" : undefined} />
                </div>
              </div>
              {errors.time && <p className="form-error">{errors.time}</p>}
            </>
          )}
        </div>
        <div className="flex items-center justify-between pt-2">
          {state.mode === "edit" && (
            <Button variant="danger" size="sm" onClick={handleDelete} disabled={isSaving}>삭제</Button>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>취소</Button>
            <Button size="sm" onClick={handleSave} disabled={isSaving}>{isSaving ? "저장 중..." : "저장"}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
