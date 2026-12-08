// src/features/settings/components/availability/PersonAvailabilityView.tsx
// '한 사람씩' — 왼쪽에서 지원인력을 고르고, 그 달 근무 불가(날짜 칸·목록·사유)와 상시 근무 가능 시간대를 적는다.
//
// 이 정보는 예전에 users.memo에 "수요일은 17시까지만 근무 가능" 같은 문장으로만 있었고 배정 로직이 읽지 못했다.
// memo는 그대로 옆에 보여준다 — 구조화되지 않는 맥락("무거운 이동은 어려움")은 여전히 사람이 읽어야 한다.
"use client";
import type { AvailabilityMonth } from "./useAvailabilityMonth";
import { unavailableDateCount } from "@/domain/availability/unavailableBlocks";
import { UnavailableDaysEditor } from "./UnavailableDaysEditor";
import { WeeklyAvailabilitySection } from "./WeeklyAvailabilitySection";

interface Props {
  data: AvailabilityMonth;
  selectedId: string;
  onSelect: (workerId: string) => void;
}

export function PersonAvailabilityView({ data, selectedId, onSelect }: Props) {
  const { workers, blocksByWorker, weeklyByWorker } = data;
  const selectedWorker = workers.find((worker) => worker.id === selectedId);
  const editable = data.fresh && !data.loading && !data.saving;

  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <div className="rounded-lg border border-gray-200 overflow-hidden max-h-[28rem] overflow-y-auto">
        {workers.length === 0 && (
          <p className="text-sm text-muted-foreground p-3">지원인력이 없습니다.</p>
        )}
        {workers.map((worker) => {
          const count = unavailableDateCount(blocksByWorker[worker.id] ?? []);
          // `{}`(키 없는 객체) = 모든 요일 불가. 예전 버그(A6-003)로 해제가 이 값으로 저장된
          // 사람이 있고, 자동 생성은 이들을 말없이 뺀다 — 하나씩 열어 보지 않고도 찾게 표시한다.
          const weekly = weeklyByWorker[worker.id];
          const allDaysOff = weekly !== undefined && Object.keys(weekly).length === 0;
          return (
            <button
              key={worker.id}
              type="button"
              onClick={() => onSelect(worker.id)}
              className={`w-full text-left px-3 py-2 text-sm border-b last:border-b-0 ${
                worker.id === selectedId ? "bg-blue-50 font-medium" : "hover:bg-gray-50"
              }`}
            >
              <span>{worker.name}</span>
              {count > 0 && <span className="ml-2 text-xs text-red-500">불가 {count}일</span>}
              {allDaysOff && <span className="ml-2 text-xs text-red-500">전 요일 불가</span>}
            </button>
          );
        })}
      </div>

      <div className="space-y-4">
        {!selectedWorker ? (
          <p className="text-sm text-muted-foreground py-12 text-center">
            왼쪽에서 지원인력을 선택하세요.
          </p>
        ) : (
          <>
            {selectedWorker.memo && (
              <p className="text-xs bg-amber-50 border border-amber-200 rounded px-3 py-2">
                <span className="font-medium">메모</span> · {selectedWorker.memo}
              </p>
            )}
            {/* 인력·달이 바뀌면 고치던 사유 글자를 버린다 — 다른 사람·다른 달의 줄이다. */}
            <UnavailableDaysEditor
              key={`${selectedWorker.id}|${data.monthKey}`}
              year={data.year}
              month={data.month}
              blocks={blocksByWorker[selectedWorker.id] ?? []}
              editable={editable}
              onSave={(next) => data.persistBlocks(selectedWorker.id, next)}
              onClear={() => { void data.clearMonth(selectedWorker.id); }}
            />
            {/* 인력을 바꾸면 편집 중이던 초안은 버린다(다른 사람의 값이므로). */}
            <WeeklyAvailabilitySection
              key={selectedWorker.id}
              workerName={selectedWorker.name}
              saved={weeklyByWorker[selectedWorker.id]}
              loaded={data.weeklyLoaded}
              loading={data.loading}
              saving={data.saving}
              onSave={(draft) => data.saveWeekly(selectedWorker.id, draft)}
            />
          </>
        )}
      </div>
    </div>
  );
}
