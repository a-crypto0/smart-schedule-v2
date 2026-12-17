// src/features/settings/components/client/ClientEditorSections.tsx
// 대상자 편집의 '요약 먼저, 고칠 묶음만 펼치기'(사용자 결정 2026-12-17 — 한 번 정하면 자주 바꾸지 않는다). 이름·팀·담당자·쓰는 서비스·이용 시간대가
// 한 줄씩 요약으로 서고, '수정'을 누른 줄만 그 자리에서 칸이 펼쳐진다. 요약·오류 묶음·고친 묶음은 `editorSectionSummary.ts`, 줄 모양은 `SummaryRow.tsx`.
// 값이 빈 서비스는 줄 없이 '서비스 추가' 단추로 둔다 — 누르면 펼친 줄이 나타난다(`editorServiceGroups.ts`).
"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { InfoTip } from "@/components/ui/InfoTip";
import { AssigneePicker } from "@/features/settings/components/client/AssigneePicker";
import { ClientAvailabilityEditor } from "@/features/settings/components/client/ClientAvailabilityEditor";
import { AddServiceRow, ServiceGroupFields } from "@/features/settings/components/client/ClientLimitsEditor";
import { ClientNameField } from "@/features/settings/components/client/ClientNameField";
import { SummaryRow, SummaryText } from "@/features/settings/components/client/SummaryRow";
import type { StaffListEntry } from "@/features/settings/components/client/clientParts";
import {
  ASSIGNEE_SECTION, AVAILABILITY_SECTION, TEAM_SECTION, changedSections, sectionSummary, sectionsWithErrors,
} from "@/features/settings/components/client/editorSectionSummary";
import { EDITOR_SERVICE_GROUPS, isServiceGroupInUse, serviceGroupDot, usedServiceGroups } from "@/features/settings/components/client/editorServiceGroups";
import { EDITOR_INPUT } from "@/features/settings/components/client/limitInputs";
import type { ClientEditorForm } from "@/features/settings/components/client/useClientEditorForm";
import { DEFAULT_TEAMS } from "@/domain/team/teamConfig";
import type { Client } from "@/types";

/** 요약에 이름을 이만큼만 — 담당이 많으면 '외 N명'. */
const NAMES_IN_SUMMARY = 6;

/** 펼친 줄 — 처음에는 담당자가 없는 대상자(관리자)의 담당자 줄만 펼친다: 지정해야 근무를 넣을 수 있다. */
export function useOpenSections(initial: () => string[]) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(initial()));
  const toggle = useCallback((section: string) => {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(section)) next.add(section);
      return next;
    });
  }, []);
  const openMany = useCallback((sections: string[]) => setOpen((current) => new Set([...current, ...sections])), []);
  return { open, toggle, openMany };
}
export type OpenSections = ReturnType<typeof useOpenSections>;

/**
 * 담당자 요약 — 사용 중지 계정은 표시를 붙인다. 관리자는 인력 목록에 없는 id(지운 계정)를 건수로 보고 총 인원을 본다.
 * 사회복지사의 목록은 지원인력 디렉터리뿐이라(사회복지사·주거코치 담당은 없다) 아는 이름만 보인다 — 건수를 세면 틀린다.
 */
function assigneeSummary(ids: string[], staffList: StaffListEntry[], isAdminUser: boolean): string[] {
  const byUid = new Map(staffList.map((user) => [user.uid, user]));
  const names = ids.flatMap((uid) => {
    const user = byUid.get(uid);
    return user ? [user.isActive === false ? `${user.name}(사용 중지)` : (user.name ?? "")] : [];
  });
  const shown = names.slice(0, NAMES_IN_SUMMARY).join(", ") + (names.length > NAMES_IN_SUMMARY ? ` 외 ${names.length - NAMES_IN_SUMMARY}명` : "");
  if (!isAdminUser) return [shown || "지정 안 됨"];
  const missing = ids.length - names.length;
  return [shown, missing > 0 ? `목록에 없는 ${missing}명` : "", `${ids.length}명`].filter(Boolean);
}

function TeamPicker({ editor, teams, clientId }: { editor: ClientEditorForm; teams: string[]; clientId: string }) {
  const { form, setField } = editor;
  // 설정된 팀 목록에서 고른다. 목록이 없으면 기본 팀, 저장된 값이 목록 밖이면 함께 보인다.
  const options = Array.from(new Set([...(teams.length ? teams : [...DEFAULT_TEAMS]), ...(form.team ? [form.team] : [])]));
  return (
    <select id={`client-team-${clientId}`} aria-label="팀" value={form.team} onChange={(event) => setField("team", event.target.value)} className={`${EDITOR_INPUT} min-w-[10rem] px-2`}>
      <option value="">(미지정)</option>
      {options.map((team) => <option key={team} value={team}>{team}</option>)}
    </select>
  );
}

function AssigneePanel({ editor, staffList }: { editor: ClientEditorForm; staffList: StaffListEntry[] }) {
  const assignedIds = new Set(editor.form.assigneeIds);
  return (
    <>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        이름 일부나 초성으로 찾아 고릅니다.
        <InfoTip label="담당자 도움말" text="담당 지원인력을 지정해야 이 대상자의 근무를 등록할 수 있습니다. 지정하지 않으면 근무 등록 화면에서 인력 목록이 비어 보입니다. 이름 일부나 초성(예: ㄱㄱㅅ)으로 검색해 고를 수 있고, 한 명만 남으면 Enter로 바로 지정됩니다." />
      </p>
      <AssigneePicker staffList={staffList} assignedIds={assignedIds} onToggle={editor.toggleAssigned} />
      {assignedIds.size === 0 && (
        <p className="text-xs text-warning">담당 인력이 없으면 이 대상자의 근무를 등록할 수 없습니다. 위에서 지정 후 저장해주세요.</p>
      )}
    </>
  );
}

export function ClientEditorSections({ client, isAdminUser, staffList, teams, editor, sections }: {
  client: Client;
  isAdminUser: boolean;
  staffList: StaffListEntry[];
  teams: string[];
  editor: ClientEditorForm;
  sections: OpenSections;
}) {
  const { form, setField, errors, welfareChanged, savedFields } = editor;
  const { open, toggle, openMany } = sections;
  const changed = new Set(changedSections(form, savedFields));
  const withErrors = new Set(sectionsWithErrors(errors));
  // 마지막 저장 때 쓰던 서비스 + 지금 값이 든 서비스 + 펼친 서비스. 값을 지운 서비스는 저장할 때까지 '한도 없음'으로 남는다.
  const savedGroups = new Set(usedServiceGroups(savedFields));
  const shown = EDITOR_SERVICE_GROUPS.filter((group) => savedGroups.has(group) || isServiceGroupInUse(group, form) || open.has(group));
  const hidden = EDITOR_SERVICE_GROUPS.filter((group) => !shown.includes(group));

  // '서비스 추가'로 연 줄은 첫 칸으로 포커스를 옮긴다 — 누른 단추가 사라지므로.
  const listRef = useRef<HTMLDivElement>(null);
  const focusSection = useRef<string | null>(null);
  useEffect(() => {
    const section = focusSection.current;
    if (!section) return;
    focusSection.current = null;
    const scope = `[data-section="${section}"] [role="region"]`;
    listRef.current?.querySelector<HTMLElement>(`${scope} input, ${scope} select`)?.focus();
  });
  const addService = (group: string) => {
    focusSection.current = group;
    openMany([group]);
  };

  const rowState = (section: string) => ({
    open: open.has(section), onToggle: () => toggle(section), changed: changed.has(section), hasError: withErrors.has(section),
  });

  return (
    <div ref={listRef}>
      {isAdminUser && <ClientNameField client={client} />}
      {isAdminUser && (
        <SummaryRow label={TEAM_SECTION} summary={<SummaryText parts={[form.team || "미지정"]} tone={form.team ? "normal" : "muted"} />} {...rowState(TEAM_SECTION)}>
          <TeamPicker editor={editor} teams={teams} clientId={client.id} />
        </SummaryRow>
      )}
      {isAdminUser ? (
        <SummaryRow
          label={ASSIGNEE_SECTION}
          summary={form.assigneeIds.length > 0
            ? <SummaryText parts={assigneeSummary(form.assigneeIds, staffList, true)} />
            : <SummaryText parts={["지정 안 됨 — 지정해야 근무를 넣을 수 있습니다"]} tone="warning" />}
          {...rowState(ASSIGNEE_SECTION)}
        >
          <AssigneePanel editor={editor} staffList={staffList} />
        </SummaryRow>
      ) : (
        <SummaryRow
          label={ASSIGNEE_SECTION}
          open={false}
          summary={<>
            <SummaryText parts={assigneeSummary(form.assigneeIds, staffList, false)} />
            <span className="block text-xs text-muted-foreground">담당자 변경은 관리자에게 요청해주세요.</span>
          </>}
        />
      )}
      {shown.map((group) => (
        <SummaryRow
          key={group}
          label={group}
          service={serviceGroupDot(group)}
          summary={<SummaryText parts={sectionSummary(group, form)} tone={isServiceGroupInUse(group, form) ? "normal" : "muted"} emphasize />}
          {...rowState(group)}
        >
          <ServiceGroupFields group={group} form={form} setField={setField} errors={errors} welfareChanged={welfareChanged} />
        </SummaryRow>
      ))}
      <SummaryRow label={AVAILABILITY_SECTION} summary={<SummaryText parts={sectionSummary(AVAILABILITY_SECTION, form)} />} {...rowState(AVAILABILITY_SECTION)}>
        <ClientAvailabilityEditor
          availableWindows={form.availableWindows}
          setAvailableWindows={(next) => setField("availableWindows", next)}
          defaultSessionHours={form.defaultSessionHours}
          setDefaultSessionHours={(next) => setField("defaultSessionHours", next)}
          errors={errors}
        />
      </SummaryRow>
      <AddServiceRow hidden={hidden} onOpen={addService} />
    </div>
  );
}
