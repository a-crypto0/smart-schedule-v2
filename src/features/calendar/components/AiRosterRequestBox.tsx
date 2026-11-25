"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { buildAiRosterAdjustmentPlan, type AiRosterAdjustmentPlan } from "@/domain/roster/aiRosterAdjustment";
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
  // 서버도 같은 함수로 한 번 더 줄이고, 실제 id 대신 가명으로 Gemini에 보낸다.
  const candidates = candidatesMentionedIn(text, workers);
  const tooManyCandidates = candidates.length > 200;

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
    if (!configured || blocked || running || tooManyCandidates || !text.trim()) return;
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
      <p className="text-xs text-muted-foreground">‘AI 조정안 만들기’를 누르면 요청 글과 고른 대상자 이름, 글에 이름이 나온 지원인력 이름을 구글 AI(Gemini)로 보내 읽게 합니다. {AI_SEND_PRIVACY_NOTICE}</p>
      {configured === false && <p className="text-xs text-muted-foreground">AI 요청 기능이 설정되지 않았습니다. 기본 자동 생성은 사용할 수 있습니다.</p>}
      {tooManyCandidates && <p className="text-xs text-muted-foreground">요청 글에 나온 지원인력이 200명을 넘습니다. 요청을 나눠 적어 주세요.</p>}
      <label className="block text-xs text-foreground" htmlFor="ai-roster-request">조정 요청</label>
      <textarea
        id="ai-roster-request" rows={3} maxLength={2000} value={text}
        disabled={!configured || blocked || running || applying}
        onChange={(event) => { setText(event.target.value); setPlan(null); setMessage(""); }}
        placeholder="대상자와 요일, 바꿀 시간을 적어주세요."
        className="w-full rounded border border-input bg-background p-2 text-sm text-foreground disabled:opacity-50"
      />
      <Button size="sm" className="w-full" disabled={!configured || blocked || running || applying || tooManyCandidates || !text.trim()} onClick={handleRequest}>
        {running ? "요청을 해석하고 근무를 검사하는 중…" : configured === null ? "AI 설정 확인 중…" : "AI 조정안 만들기"}
      </Button>
      {message && <p role="alert" className="text-xs rounded border border-warning/40 bg-warning/10 p-2 text-foreground">{message}</p>}
      {plan && (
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
          <Button size="sm" className="w-full" disabled={applying || blocked || plan.changes.length === 0} onClick={() => void onCreateScenario(`AI 조정 ${month}월`, plan.snapshot)}>
            {applying ? "시나리오를 만드는 중…" : "시나리오 새 창에서 검토"}
          </Button>
        </div>
      )}
    </section>
  );
}
