// src/features/calendar/components/AiRosterRequestBox.tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { buildAiRosterAdjustmentPlan, type AiRosterAdjustmentPlan } from "@/domain/roster/aiRosterAdjustment";
import { MAX_ROSTER_CLIENTS, ROSTER_CLIENT_NAME_REQUIRED, rosterClientsToSend } from "@/domain/roster/rosterInstruction";
import type { AutoRosterInput } from "@/domain/roster/autoRosterTypes";
import { describeSoftDailyLimitHits } from "@/domain/schedule/dailyLimitWarning";
import { AI_SEND_PRIVACY_NOTICE, candidatesMentionedIn } from "@/domain/shared/aiCandidates";
import { fetchRosterAiConfigured, parseRosterInstruction } from "@/services/ai-roster.service";
import type { Client, Schedule, Worker } from "@/types";

interface Props {
  year: number;
  month: number;
  clients: Client[];
  workers: Worker[];
  contextKey: string;
  blocked: boolean;
  applying: boolean;
  loadInput: (workerIds?: string[]) => Promise<AutoRosterInput>;
  onCreateScenario: (name: string, snapshot: Schedule[]) => Promise<unknown>;
}

function describeSchedule(s: Schedule | undefined): string {
  return s ? `${s.date} ${s.clientName} · ${s.workerName || "미배정"} · ${s.service} ${s.startTime}–${s.endTime}${s.isOvernightEnd ? " (익일)" : ""}` : "근무 없음";
}

export function AiRosterRequestBox({ year, month, clients, workers, contextKey, blocked, applying, loadInput, onCreateScenario }: Props) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState<AiRosterAdjustmentPlan | null>(null);
  const revision = useRef(0);
  // 지원인력은 요청 글에 이름이 나온 사람만 보낸다(A5-034) — 이름 없이 인력을 고르지 않으므로 다른 이름은 쓸 데가 없다.
  // 대상자는 고른 사람 전부를 우리 서버로 보낸다 — 서버가 몇 명을 골랐는지 보고 Gemini에는 글에 이름이 나온 사람만 보낸다
  // (사용자 결정 2026-11-30 — 한 명만 골랐으면 그 사람). 화면은 같은 함수로 이름이 없는지만 미리 본다.
  // 서버는 지원인력도 같은 함수로 한 번 더 줄이고, 실제 id 대신 가명으로 Gemini에 보낸다.
  const candidates = candidatesMentionedIn(text, workers);
  const tooManyCandidates = candidates.length > 200;
  const tooManyClients = clients.length > MAX_ROSTER_CLIENTS;

  useEffect(() => {
    let active = true;
    fetchRosterAiConfigured().then((value) => { if (active) setConfigured(value); }).catch(() => {
      if (active) { setConfigured(false); setMessage("AI 설정을 확인하지 못했습니다. 잠시 후 화면을 다시 열어주세요."); }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    revision.current += 1;
    setPlan(null);
    setMessage("");
    setRunning(false);
    return () => { revision.current += 1; };
  }, [contextKey]);

  const handleRequest = async () => {
    if (!configured || blocked || running || tooManyCandidates || tooManyClients || !text.trim()) return;
    // 여럿 골랐는데 글에 대상자 이름이 없으면 보내지 않고 이름을 묻는다(서버도 같은 말로 답한다).
    if (rosterClientsToSend(text, clients).length === 0) { setPlan(null); setMessage(ROSTER_CLIENT_NAME_REQUIRED); return; }
    const requestRevision = ++revision.current;
    setRunning(true);
    setPlan(null);
    setMessage("");
    try {
      const result = await parseRosterInstruction({
        text: text.trim(), year, month,
        clients: clients.map(({ id, name }) => ({ id, name })),
        workers: candidates.map(({ id, name }) => ({ id, name })),
      });
      if (requestRevision !== revision.current) return;
      if (result.clarification) { setMessage(result.clarification); return; }
      if (result.instructions.length === 0) { setMessage("조정할 내용을 찾지 못했습니다. 대상자·요일·시간을 구체적으로 적어주세요."); return; }
      const input = await loadInput(result.instructions.flatMap((item) => item.workerId ? [item.workerId] : []));
      if (requestRevision !== revision.current) return;
      setPlan(buildAiRosterAdjustmentPlan(input, result.instructions));
    } catch (error) {
      if (requestRevision === revision.current) setMessage(error instanceof Error ? error.message : "AI 조정안을 만들지 못했습니다.");
    } finally {
      if (requestRevision === revision.current) setRunning(false);
    }
  };

  return (
    <section className="rounded-lg border border-border bg-card p-3 space-y-3" aria-label="AI 근무표 조정">
      <h4 className="text-sm font-semibold text-foreground">말로 요청하는 근무표 조정</h4>
      <p className="text-xs text-muted-foreground">예: “김지원 대상자의 수요일 돌봄코치를 1시간 늘려줘.” 실제 근무는 검토 후 반영합니다.</p>
      <p className="text-xs text-muted-foreground">‘AI 조정안 만들기’를 누르면 요청 글과, 글에 이름이 나온 대상자·지원인력 이름을 구글 AI(Gemini)로 보내 읽게 합니다(대상자를 한 명만 골랐으면 그 대상자 이름). 대상자를 여러 명 골랐으면 글에 대상자 이름을 적어 주세요. {AI_SEND_PRIVACY_NOTICE}</p>
      {configured === false && <p className="text-xs text-muted-foreground">AI 요청 기능이 설정되지 않았습니다. 기본 자동 생성은 사용할 수 있습니다.</p>}
      {tooManyCandidates && <p className="text-xs text-muted-foreground">요청 글에 나온 지원인력이 200명을 넘습니다. 요청을 나눠 적어 주세요.</p>}
      {tooManyClients && <p className="text-xs text-muted-foreground">고른 대상자가 {MAX_ROSTER_CLIENTS}명을 넘습니다. 대상자를 나누어 선택해주세요.</p>}
      <label className="block text-xs text-foreground" htmlFor="ai-roster-request">조정 요청</label>
      <textarea
        id="ai-roster-request" rows={3} maxLength={2000} value={text}
        disabled={!configured || blocked || running || applying}
        onChange={(event) => { setText(event.target.value); setPlan(null); setMessage(""); }}
        placeholder="대상자와 요일, 바꿀 시간을 적어주세요."
        className="w-full rounded border border-input bg-background p-2 text-sm text-foreground disabled:opacity-50"
      />
      <Button size="sm" className="w-full" disabled={!configured || blocked || running || applying || tooManyCandidates || tooManyClients || !text.trim()} onClick={handleRequest}>
        {running ? "요청을 해석하고 근무를 검사하는 중…" : configured === null ? "AI 설정 확인 중…" : "AI 조정안 만들기"}
      </Button>
      {message && <p role="alert" className="text-xs rounded border border-warning/40 bg-warning/10 p-2 text-foreground">{message}</p>}
      {plan && (
        <AiRosterPlanReview
          plan={plan} clients={clients} disabled={applying || blocked} applying={applying}
          onCreateScenario={() => void onCreateScenario(`AI 조정 ${month}월`, plan.snapshot)}
        />
      )}
    </section>
  );
}

/** 해석 결과 검토 — 변경 전후·제외 이유·일일 한도 경고, 그리고 시나리오로 넘기는 단추. */
function AiRosterPlanReview({ plan, clients, disabled, applying, onCreateScenario }: {
  plan: AiRosterAdjustmentPlan; clients: Client[]; disabled: boolean; applying: boolean; onCreateScenario: () => void;
}) {
  return (
    <div className="space-y-2 text-xs" aria-live="polite">
      <p className="font-semibold text-foreground">변경 {plan.changes.length}건 · 제외 {plan.skipped.length}건</p>
      {plan.changes.length === 0 && <p className="text-muted-foreground">검사를 통과한 변경이 없습니다. 제외 이유를 확인하고 요청을 수정해주세요.</p>}
      <ul className="space-y-2 max-h-64 overflow-y-auto">
        {plan.changes.map((change, index) => (
          <li key={index} className="rounded border border-border p-2 text-foreground">
            <strong>{change.kind === "add" ? "추가" : change.kind === "remove" ? "삭제" : "변경"}</strong>
            <p>전: {describeSchedule(change.before)}</p>
            <p>후: {describeSchedule(change.after)}</p>
            <p className="text-muted-foreground">요청: {change.sourceText}</p>
          </li>
        ))}
      </ul>
      {plan.skipped.length > 0 && <ul className="space-y-1 max-h-40 overflow-y-auto text-muted-foreground" aria-label="제외 이유">
        {plan.skipped.map((item, index) => <li key={index}>{item.date} {clients.find((client) => client.id === item.clientId)?.name} · {item.reason}</li>)}
      </ul>}
      {plan.softLimitHits.length > 0 && <p className="rounded border border-warning/40 bg-warning/10 p-2 text-foreground">{describeSoftDailyLimitHits(plan.softLimitHits)} — 반영 전에 확인해주세요.</p>}
      <Button size="sm" className="w-full" disabled={disabled || plan.changes.length === 0} onClick={onCreateScenario}>
        {applying ? "시나리오를 만드는 중…" : "시나리오 새 창에서 검토"}
      </Button>
    </div>
  );
}
