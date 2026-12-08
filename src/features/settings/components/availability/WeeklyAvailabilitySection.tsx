// src/features/settings/components/availability/WeeklyAvailabilitySection.tsx
// 한 인력의 상시 근무 가능 시간대 — 초안을 들고 있다가 바뀐 것이 있을 때만 저장한다.
// 인력을 바꾸면 부르는 쪽이 `key`로 새로 그려 초안을 버린다(다른 사람의 값이므로).
"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { WeeklyWindowsEditor } from "@/features/settings/components/WeeklyWindowsEditor";
import { findWeeklyWindowIssues, type WeeklyWindowIssue } from "@/domain/availability/availability";
import type { WeeklyWindows } from "@/types";
import { WEEKDAY_LABELS } from "@/constants";

const ISSUE_TEXT: Record<WeeklyWindowIssue["kind"], string> = {
  reversed: "시작이 종료보다 늦습니다",
  overlap: "구간이 서로 겹칩니다",
  "too-many": "구간이 너무 많습니다",
};

/**
 * 저장값과 초안이 같은가 — 바뀐 것이 없으면 저장하지 않는다. 아무것도 바꾸지 않고 눌러도 미설정이
 * `{}`(모든 요일 불가)로 저장되던 길을 막는다(A6-003). 미설정과 `{}`는 다른 값이다.
 */
function sameWeeklyWindows(a: WeeklyWindows | undefined, b: WeeklyWindows | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return WEEKDAY_LABELS.every((_, dow) => {
    const left = a[dow];
    const right = b[dow];
    if (left === undefined || right === undefined) return left === right;
    return left.length === right.length && left.every((w, i) =>
      w.startTime === right[i].startTime && w.endTime === right[i].endTime);
  });
}

interface Props {
  workerName: string;
  /** 서버 저장값 — 키가 없으면 미설정(제약 없음). */
  saved: WeeklyWindows | undefined;
  loaded: boolean;
  loading: boolean;
  saving: boolean;
  /** 저장했으면 true — `undefined`는 미설정으로 되돌리기. */
  onSave: (draft: WeeklyWindows | undefined) => Promise<boolean>;
}

export function WeeklyAvailabilitySection({ workerName, saved, loaded, loading, saving, onSave }: Props) {
  const [draft, setDraft] = useState<WeeklyWindows | undefined>(saved);
  /** 초안을 사람이 손댔는가. 재조회가 편집 중인 값을 덮지 않게 한다. */
  const dirty = useRef(false);

  // 서버 값이 도착하면 초안을 맞춘다. ⚠️ 편집 중이면 건너뛴다 — 상시 가용성은 월과 무관한데
  // 달을 넘길 때마다 재조회가 돌아, 입력하던 초안이 말없이 사라지면 안 된다.
  useEffect(() => {
    if (!dirty.current) setDraft(saved);
  }, [saved]);

  const issues = findWeeklyWindowIssues(draft);
  const changed = !sameWeeklyWindows(draft, saved);

  const handleSave = async () => {
    if (!loaded || issues.length > 0 || !changed) return;
    // 시간대 지정을 켠 채 요일을 전부 끄면 '언제든 가능'(해제)과 정반대인 '모든 요일 불가'다.
    // 자동 생성이 그 사람을 배정에서 통째로 빼므로 한 번 묻는다.
    if (draft !== undefined && Object.keys(draft).length === 0 && !confirm(
      `${workerName}님을 모든 요일 근무 불가로 저장할까요?\n`
      + "언제든 근무 가능으로 두려면 '시간대 지정'을 끄고 저장하세요.",
    )) return;
    if (await onSave(draft)) dirty.current = false;
  };

  return (
    <section>
      <h4 className="text-sm font-semibold mb-2">상시 근무 가능 시간대</h4>
      {/* 저장값을 모르는 동안에는 편집기를 그리지 않는다 — 그리면 미설정으로 보인다. */}
      {!loaded ? (
        <p className="text-xs text-muted-foreground">
          {loading ? "저장된 시간대를 불러오는 중입니다…" : "저장된 시간대를 불러오지 못했습니다. 위의 '다시 불러오기'를 눌러 주세요."}
        </p>
      ) : (
        <>
          <WeeklyWindowsEditor
            value={draft}
            onChange={(next) => { dirty.current = true; setDraft(next); }}
            disabled={saving}
            unsetLabel="언제든 근무 가능한 것으로 봅니다"
          />
          {issues.length > 0 && (
            <ul className="mt-2 text-xs text-red-600 space-y-0.5">
              {issues.map((issue) => (
                <li key={`${issue.dayOfWeek}-${issue.kind}`}>
                  {WEEKDAY_LABELS[issue.dayOfWeek]}요일 — {ISSUE_TEXT[issue.kind]}
                </li>
              ))}
            </ul>
          )}
          <Button
            size="sm"
            className="mt-2"
            disabled={saving || issues.length > 0 || !changed}
            onClick={handleSave}
          >
            {saving ? "저장 중..." : "상시 가용성 저장"}
          </Button>
        </>
      )}
    </section>
  );
}
