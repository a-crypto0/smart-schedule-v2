// src/features/settings/components/client/TeamConfigEditor.tsx
"use client";
import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { subscribeTeamConfig, saveTeamConfig } from "@/services/team-config.service";
import { DEFAULT_TEAMS, MAX_TEAM_NAME_LENGTH, MAX_TEAMS } from "@/domain/team/teamConfig";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";

/** 관리자 전용 — 대상자 팀 목록(1팀/2팀/3팀 …) 편집. 설정 없으면 기본 팀으로 시작. */
export function TeamConfigEditor() {
  const [teams, setTeams] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const inited = useRef(false);

  useEffect(() => subscribeTeamConfig((cfg) => {
    // 최초 스냅샷으로 1회 초기화(이후 로컬 편집 보존). 설정 없으면 기본 팀.
    if (inited.current) return;
    setTeams(cfg?.teams?.length ? cfg.teams : [...DEFAULT_TEAMS]);
    inited.current = true;
  }), []);

  const addTeam = () => {
    const value = input.trim().slice(0, MAX_TEAM_NAME_LENGTH);
    if (!value) return;
    if (teams.includes(value)) { setInput(""); return; }
    if (teams.length >= MAX_TEAMS) { toast.error(`팀은 최대 ${MAX_TEAMS}개까지 가능합니다.`); return; }
    setTeams((prev) => [...prev, value]);
    setInput("");
  };
  const removeTeam = (value: string) => setTeams((prev) => prev.filter((t) => t !== value));

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveTeamConfig(teams);
      toast.success("팀 목록을 저장했습니다.");
    } catch (err) {
      toast.error(apiErrorText(err, "저장하지 못했습니다."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-1.5 text-sm font-medium text-foreground"
      >
        <svg className={`w-4 h-4 transition-transform ${open ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        팀 관리 ({teams.length}개)
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">
            대상자를 나누는 팀 목록입니다. 대상자 편집에서 각 대상자의 팀을, 계정 관리에서 사회복지사의 팀을 지정하세요.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {teams.map((team) => (
              <span key={team} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-secondary text-foreground border border-border">
                {team}
                <button type="button" onClick={() => removeTeam(team)} aria-label={`${team} 삭제`} className="text-muted-foreground hover:text-red-600 leading-none">×</button>
              </span>
            ))}
            {teams.length === 0 && <span className="text-xs text-muted-foreground">등록된 팀이 없습니다.</span>}
          </div>
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTeam(); } }}
              placeholder="팀 이름 입력 후 Enter (예: 4팀)"
              aria-label="팀 추가"
              className="settings-input flex-1"
            />
            <Button type="button" size="sm" variant="secondary" onClick={addTeam}>추가</Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
