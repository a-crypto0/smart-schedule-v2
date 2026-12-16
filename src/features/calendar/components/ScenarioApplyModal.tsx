// src/features/calendar/components/ScenarioApplyModal.tsx
// 시나리오를 실제 근무표로 반영(적용)하기 전 확인 모달. 복제 당시 대상자의 실제 근무를 시나리오 내용으로
// 교체함을 명시하고 추가/삭제/유지 건수를 미리 보여준다. 실제 교체는 부모가 서버 경로로 수행(재검증).
// 시나리오를 만든 뒤 추가·수정된 근무가 삭제 대상이면 목록을 보여주고 명시적 확인을 받는다.
// 배정할 수 없는 지원인력의 근무(시나리오 편집이 경고만 하고 넣은 것)가 있으면 인력별로 보여 주고 반영을 막는다(사용자 결정 2026-11-18).
// 이미 반영한 시나리오는 언제·누가 반영했는지 보이고 체크해야 다시 반영한다(설계 D4-05).
"use client";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { describePromotion } from "@/features/calendar/components/scenarioPromotionText";
import type { ScenarioPromotion } from "@/types";
import type { PromoteAssignmentIssue, UnconfirmedDeletion, UnconfirmedDeletionReason } from "@/domain/scenario/scenarioPromote";
import type { InvalidAssignmentReason } from "@/domain/schedule/scheduleWriteCheck";

export interface ScenarioDeletionReview {
  items: UnconfirmedDeletion[];
  confirmed: boolean;
  setConfirmed: (checked: boolean) => void;
}

const REASON_LABEL: Record<UnconfirmedDeletionReason, string> = {
  added: "작성 후 추가",
  modified: "작성 후 수정",
  unverifiable: "원본 기록 없음",
};

function DeletionReviewBox({ review, disabled }: { review: ScenarioDeletionReview; disabled: boolean }) {
  const items = [...review.items].sort((a, b) =>
    `${a.schedule.date} ${a.schedule.startTime}`.localeCompare(`${b.schedule.date} ${b.schedule.startTime}`));
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs">
      <p className="font-medium text-amber-900">확인이 필요한 삭제 {items.length}건</p>
      <p className="text-amber-800">
        시나리오를 만든 뒤 실제 근무표에서 생기거나 바뀐 근무입니다. 반영하면 지워지고,
        수정된 내용은 시나리오 내용으로 되돌아갑니다.
      </p>
      <ul className="max-h-40 space-y-1 overflow-y-auto">
        {items.map(({ schedule, reason }) => (
          <li key={schedule.id} className="flex flex-wrap items-center gap-x-2 text-gray-800">
            <span className="tabular-nums">{schedule.date.slice(5).replace("-", "/")} {schedule.startTime}–{schedule.endTime}</span>
            <span>{schedule.clientName}</span>
            <span>{schedule.workerName}</span>
            <span className="text-gray-500">{schedule.service}</span>
            <span className="rounded bg-amber-200 px-1 text-amber-900">{REASON_LABEL[reason]}</span>
          </li>
        ))}
      </ul>
      <label className="flex items-start gap-2 font-medium text-amber-900">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={review.confirmed}
          disabled={disabled}
          onChange={(event) => review.setConfirmed(event.target.checked)}
        />
        위 근무도 지우고 시나리오대로 맞춥니다.
      </label>
    </div>
  );
}

export interface ScenarioRepromoteReview {
  promotion: ScenarioPromotion;
  confirmed: boolean;
  setConfirmed: (checked: boolean) => void;
}

function RepromoteBox({ review, disabled }: { review: ScenarioRepromoteReview; disabled: boolean }) {
  const { detail } = describePromotion(review.promotion);
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs">
      <p className="font-medium text-amber-900">이미 반영한 시나리오입니다 — {detail}</p>
      <p className="text-amber-800">
        그 뒤 실제 근무표에서 바뀐 근무가 있으면 다시 반영할 때 시나리오 내용으로 되돌아갑니다. 실제 근무표를 먼저 확인하세요.
      </p>
      <label className="flex items-start gap-2 font-medium text-amber-900">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={review.confirmed}
          disabled={disabled}
          onChange={(event) => review.setConfirmed(event.target.checked)}
        />
        확인했습니다. 다시 반영합니다.
      </label>
    </div>
  );
}

const ASSIGNMENT_REASON_LABEL: Record<InvalidAssignmentReason, string> = {
  "not-assigned": "이 대상자의 담당 아님",
  "not-worker": "지원인력 역할 없음",
  "worker-inactive": "사용 중지된 계정",
  "worker-missing": "사용 중지됐거나 목록에 없음",
};

/** 반영하면 서버가 막을 근무 — 인력·이유별 건수. 보내기 전에 보여 주어 놀라지 않게 한다. */
function AssignmentIssueBox({ issues }: { issues: PromoteAssignmentIssue[] }) {
  const total = issues.reduce((sum, issue) => sum + issue.count, 0);
  return (
    <div className="space-y-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs">
      <p className="font-medium text-red-900">배정할 수 없는 지원인력의 근무 {total}건</p>
      <p className="text-red-800">
        시나리오에서는 경고만 하고 넣었지만 실제 근무표에는 저장할 수 없습니다. 담당을 먼저 추가하거나(관리 › 대상자)
        시나리오에서 다른 지원인력으로 바꾼 뒤 반영하세요.
      </p>
      <ul className="space-y-1">
        {issues.map((issue) => (
          <li key={`${issue.workerId}:${issue.reason}`} className="flex flex-wrap items-center gap-x-2 text-gray-800">
            <span className="font-medium">{issue.workerName || "이름 없는 인력"}</span>
            <span className="text-gray-600">{ASSIGNMENT_REASON_LABEL[issue.reason]}</span>
            <span className="tabular-nums">{issue.count}건</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ScenarioApplyModal({
  isOpen,
  name,
  year,
  month,
  addedCount,
  removedCount,
  keptCount,
  scopeLabel,
  applying,
  promoteBlockedReason,
  deletionReview,
  assignmentIssues = [],
  repromoteReview = null,
  onConfirm,
  onClose,
}: {
  isOpen: boolean;
  name: string;
  year: number;
  month: number;
  addedCount: number;
  removedCount: number;
  keptCount: number;
  scopeLabel: string;
  applying: boolean;
  promoteBlockedReason: string | null;
  deletionReview: ScenarioDeletionReview;
  /** 반영하면 서버가 배정 불가로 막을 근무(인력·이유별) — 있으면 반영이 막힌다(`promoteBlockedReason`) */
  assignmentIssues?: PromoteAssignmentIssue[];
  /** 지난 반영 결과가 '반영됨'이면 다시 반영 확인 — 체크 전에는 `promoteBlockedReason`이 막는다 */
  repromoteReview?: ScenarioRepromoteReview | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="시나리오를 실제 근무표로 반영" dirty={false}>
      <div className="space-y-4 text-sm">
        <p className="leading-relaxed text-gray-700">
          <strong>{year}년 {month}월</strong>의 실제 근무표({scopeLabel})를 시나리오
          <strong> “{name}” </strong>에 맞춥니다. <strong>바뀐 것만</strong> 쓰고 그대로인
          근무는 건드리지 않습니다. 서버가 겹침·한도·가산을 다시 검증합니다.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-xs">
          <span>새로 추가 <strong className="text-green-600">{addedCount}건</strong></span>
          <span>삭제 <strong className="text-red-600">{removedCount}건</strong></span>
          <span>유지 <strong className="text-gray-700">{keptCount}건</strong> (건드리지 않음)</span>
        </div>
        {repromoteReview && <RepromoteBox review={repromoteReview} disabled={applying} />}
        {assignmentIssues.length > 0 && <AssignmentIssueBox issues={assignmentIssues} />}
        {deletionReview.items.length > 0 && <DeletionReviewBox review={deletionReview} disabled={applying} />}
        {promoteBlockedReason && <p role="alert" className="text-xs text-red-600">{promoteBlockedReason}</p>}
        <p className="text-xs text-gray-500">
          되돌리려면 반영 전 상태를 다른 시나리오로 먼저 저장해 두는 것을 권장합니다.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={applying}>취소</Button>
          <Button variant="primary" size="sm" onClick={onConfirm} disabled={applying || !!promoteBlockedReason}>
            {applying ? "반영 중…" : "실제로 반영"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
