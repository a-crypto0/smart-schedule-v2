// src/features/settings/components/WorkerAvailabilityPanel.tsx
// 관리 › 근무 불가 — '이달 한눈에'(누가 언제 못 나오나, 칸을 누르면 사유)와 '한 사람씩'(적고 고치기)을 엮기만 한다(설계 D4-07).
// 데이터·저장 `availability/useAvailabilityMonth.ts`, 보기 `availability/{AvailabilityOverview,PersonAvailabilityView}.tsx`.
// 두 보기가 같은 GET 한 번을 나눠 쓴다 — 보기를 바꿔도 다시 읽지 않는다.
"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { InfoTip } from "@/components/ui/InfoTip";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { AvailabilityPasteBox } from "@/features/settings/components/AvailabilityPasteBox";
import { AvailabilityOverview } from "@/features/settings/components/availability/AvailabilityOverview";
import { PersonAvailabilityView } from "@/features/settings/components/availability/PersonAvailabilityView";
import { useAvailabilityMonth } from "@/features/settings/components/availability/useAvailabilityMonth";
import { isAvailabilityMonthExpired } from "@/domain/availability/availabilityRetention";
import { fetchAiConfigured } from "@/services/ai-parse.service";

type View = "overview" | "person";
const VIEW_LABELS: Record<View, string> = { overview: "이달 한눈에", person: "한 사람씩" };

export function WorkerAvailabilityPanel() {
  const data = useAvailabilityMonth();
  const [view, setView] = useState<View>("overview");
  const [selectedId, setSelectedId] = useState("");
  // 서버에 API 키가 없으면 붙여넣기 입력을 아예 보여주지 않는다 — 눌러도 실패하는
  // 버튼을 두면 사용자는 자기가 뭘 잘못했는지 찾게 된다.
  const [aiConfigured, setAiConfigured] = useState(false);
  useEffect(() => { void fetchAiConfigured().then(setAiConfigured); }, []);

  const expired = isAvailabilityMonthExpired(`${data.year}-${String(data.month).padStart(2, "0")}`, new Date());

  const openWorker = (workerId: string) => {
    setSelectedId(workerId);
    setView("person");
  };

  return (
    <div className="space-y-4">
      <SettingsPanelHeader
        title="근무 불가·가능 시간"
        description={
          <span className="inline-flex items-center gap-1">
            근무표를 짤 때 피해야 할 날과 그 사유, 매달 반복되는 근무 가능 시간대를 기록합니다.
            <InfoTip termKey="근무불가" />
          </span>
        }
        actions={
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" onClick={() => data.shiftMonth(-1)}>이전</Button>
            <span className="text-sm font-medium w-24 text-center">{data.year}년 {data.month}월</span>
            <Button variant="secondary" size="sm" onClick={() => data.shiftMonth(1)}>다음</Button>
          </div>
        }
      />

      <div className="hidden md:flex gap-1" role="group" aria-label="보기">
        {(Object.keys(VIEW_LABELS) as View[]).map((key) => (
          <Button
            key={key}
            size="sm"
            variant={view === key ? "primary" : "outline"}
            aria-pressed={view === key}
            onClick={() => setView(key)}
          >
            {VIEW_LABELS[key]}
          </Button>
        ))}
      </div>
      <p className="md:hidden text-xs text-muted-foreground">근무 불가를 적고 고치는 것은 컴퓨터 화면에서 합니다.</p>

      {/* 불러오지 못한 달은 날짜 칸이 막힌 채 조용하면 안 된다 — 이유와 다시 불러오기를 보인다(A6-032). */}
      {data.loadFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {data.month}월 근무 불가를 불러오지 못했습니다. 불러오기 전에는 적거나 고칠 수 없습니다.
          <Button variant="secondary" size="sm" onClick={() => { void data.reload(); }}>다시 불러오기</Button>
        </div>
      )}
      {/* 그 달 끝 + 1년이 지나면 서버가 월 문서를 지우고(TTL) 새로 적는 것도 막는다 — 빈 달이 '불가 없음'으로 읽히지 않게 알린다(설계 D8-06). */}
      {expired && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {data.year}년 {data.month}월 근무 불가는 보존 기간(1년)이 지나 지웠습니다(남은 기록도 곧 지워집니다). 이 달에는 새로 적을 수 없습니다.
        </p>
      )}
      {!data.fresh && data.loading && (
        <p className="text-sm text-muted-foreground">{data.month}월 근무 불가를 불러오는 중입니다…</p>
      )}

      {aiConfigured && (
        <div className="hidden md:block">
          <AvailabilityPasteBox
            year={data.year}
            month={data.month}
            workers={data.workers}
            onConfirm={data.pasteConfirm}
          />
        </div>
      )}

      {view === "overview" ? (
        <AvailabilityOverview
          year={data.year}
          month={data.month}
          workers={data.workers}
          blocksByWorker={data.blocksByWorker}
          ready={data.fresh}
          onOpenWorker={openWorker}
        />
      ) : (
        <div className="hidden md:block">
          <PersonAvailabilityView data={data} selectedId={selectedId} onSelect={setSelectedId} />
        </div>
      )}
    </div>
  );
}
