// src/features/calendar/components/ScenarioPanel.tsx
// 시나리오(복사본) 관리 드로어 — 이달 시나리오 목록 + 만들기/열기/이름변경/삭제.
// "새 시나리오"는 현재 화면(필터)의 실제 근무를 복제해 만든다. 실제 근무표는 건드리지 않는다.
// 반영한 시나리오는 '반영됨'·'반영 중단'과 시각·사람을 보인다(설계 D4-05).
"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { describePromotion } from "@/features/calendar/components/scenarioPromotionText";
import type { ScenarioPromotion, ScheduleScenario } from "@/types";

interface Props {
  year: number;
  month: number;
  scenarios: ScheduleScenario[];
  activeId: string | null;
  sourceCount: number;          // 복제 대상(현재 필터의 실제 근무) 건수
  canCreate: boolean;           // 대상자 선택 등 복제 가능 여부
  onCreate: (name: string) => void | Promise<void>;
  onOpen: (id: string) => void;
  onExit: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

function formatUpdatedAt(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" }).format(d);
}

function PromotionLine({ promotion }: { promotion: ScenarioPromotion }) {
  const { label, detail } = describePromotion(promotion);
  const interrupted = promotion.status === "interrupted";
  return (
    <p className={`mt-1 text-xs ${interrupted ? "text-red-700" : "text-green-700"}`}>
      <span className={`mr-1 rounded-full px-2 py-0.5 font-medium ${interrupted ? "bg-red-100" : "bg-green-100"}`}>{label}</span>
      {detail}
    </p>
  );
}

function ScenarioListItem({ scenario: s, isActive, onOpen, onExit, onRename, onRemove }: {
  scenario: ScheduleScenario;
  isActive: boolean;
} & Pick<Props, "onOpen" | "onExit" | "onRename" | "onRemove">) {
  return (
    <li className={`rounded-lg border p-3 ${isActive ? "border-amber-400 bg-amber-50" : "border-gray-200"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium text-gray-800">{s.name}</span>
        {isActive && <span className="shrink-0 rounded-full bg-amber-200 px-2 py-0.5 text-xs text-amber-900">편집 중</span>}
      </div>
      <p className="mt-0.5 text-xs text-gray-500">
        근무 {s.snapshot.length}건 · {formatUpdatedAt(s.updatedAt)}
      </p>
      {s.promotion && <PromotionLine promotion={s.promotion} />}
      <div className="mt-2 flex flex-wrap gap-2">
        {isActive ? (
          <Button variant="secondary" size="sm" onClick={onExit}>편집 종료</Button>
        ) : (
          <Button size="sm" onClick={() => onOpen(s.id)}>열기</Button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const name = window.prompt("시나리오 이름", s.name)?.trim();
            if (name && name !== s.name) onRename(s.id, name);
          }}
        >
          이름변경
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (window.confirm(`시나리오 "${s.name}"을(를) 삭제할까요? 실제 근무표에는 영향이 없습니다.`)) {
              onRemove(s.id);
            }
          }}
        >
          삭제
        </Button>
      </div>
    </li>
  );
}

export function ScenarioPanel({
  year, month, scenarios, activeId, sourceCount, canCreate,
  onCreate, onOpen, onExit, onRename, onRemove, onClose,
}: Props) {
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  // onCreate는 서버 왕복이라 await 없이 두면 Enter를 두 번 눌러 시나리오가 2개 만들어진다.
  const handleCreate = async () => {
    if (creating) return;
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    try {
      await onCreate(name);
      setNewName("");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-96 max-w-[92vw] flex-col border-l bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-800">
          시나리오 비교 — {year}년 {month}월
        </h3>
        <button onClick={onClose} aria-label="닫기" className="-mr-2 flex h-11 w-11 items-center justify-center text-lg leading-none text-gray-400 hover:text-gray-600">×</button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <p className="text-xs leading-relaxed text-gray-500">
          엑셀에서 시트를 하나 복사하듯, 이번 달 근무표를 <strong>복사본(시나리오)</strong>으로 만들어
          자유롭게 고쳐 보고 원본과 비교할 수 있어요. 시나리오를 고쳐도 <strong>실제 근무표는 바뀌지 않습니다.</strong>
        </p>

        <div className="space-y-2 rounded-lg border border-gray-200 p-3">
          <label htmlFor="scenario-new-name" className="block text-sm font-medium text-gray-700">
            새 시나리오 만들기
          </label>
          <input
            id="scenario-new-name"
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void handleCreate(); }}
            placeholder="예: 직원A 휴가안"
            maxLength={60}
            className="form-input"
          />
          <p className="text-xs text-gray-500">
            {canCreate
              ? `선택한 대상자의 이번 달 실제 근무 ${sourceCount}건을 모두 복사합니다.`
              : "먼저 위 ‘대상자’ 필터에서 대상자를 선택하세요."}
          </p>
          <Button size="sm" onClick={handleCreate} disabled={creating || !canCreate || newName.trim().length === 0} className="w-full">
            {creating ? "만드는 중…" : "시나리오 만들기"}
          </Button>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-600">이달 시나리오 ({scenarios.length})</p>
          {scenarios.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-400">아직 만든 시나리오가 없습니다.</p>
          ) : (
            <ul className="space-y-2">
              {scenarios.map((s) => (
                <ScenarioListItem
                  key={s.id}
                  scenario={s}
                  isActive={s.id === activeId}
                  onOpen={onOpen}
                  onExit={onExit}
                  onRename={onRename}
                  onRemove={onRemove}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
