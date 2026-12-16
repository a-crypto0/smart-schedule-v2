// src/features/settings/components/client/clientParts.tsx
// ClientList에서 분리한 공용 소품(편집기·상세·목록이 공유). 순수 표시/포맷 위주.
"use client";
import { hasRole, ROLE_TABLE } from "@/domain/access/roles";
import { getClientLimitChips } from "@/features/settings/components/client/clientLimitsView";
import type { Client, AppUser } from "@/types";
import { serviceDisplay } from "@/domain/service/serviceRegistry";
import { ACTIVITY_SUPPORT_FUNDS, type ActivitySupportFund } from "@/domain/client/activitySupportFunds";

/**
 * 시간 수 → "8"·"7.5"(정수는 그대로, 소수는 1자리 — 단위 없음, 부르는 쪽이 h·회를 붙인다).
 * 분을 "Nh"로 바꾸는 계산 라벨(`domain/schedule/workHoursDisplay`의 fmtMinutesAsHours)과 다르다 — 예전에는 둘 다 이름이 fmtH였다(B2-004).
 */
export const fmtHoursNumber = (n: number) => (n % 1 === 0 ? String(n) : n.toFixed(1));

export function activityTotalDisplay(v: Record<ActivitySupportFund, string>): number {
  return ACTIVITY_SUPPORT_FUNDS.reduce((sum, fund) => sum + (Number(v[fund]) || 0), 0);
}

/**
 * 담당자 표시·배정이 읽는 사용자 필드만. staff 화면은 인력 디렉터리(문서 1건)로 채우는데
 * 디렉터리에는 loginId·email이 없다 — 그런 필드를 읽으면 staff에게만 빈 값이 되므로 타입으로 막는다.
 */
export type StaffListEntry = Pick<AppUser, "uid" | "name" | "role" | "roles" | "isActive">;

// 담당자(역할별) 읽기 전용 표시 — 편집기·읽기뷰 공용. 변경은 관리자가 한다(대상자 편집기의 담당자 선택,
// 지원인력·계정 화면의 계정 수정 창).
export function AssigneeView({
  client,
  staffList,
  hint,
}: {
  client: Client;
  staffList: StaffListEntry[];
  hint?: string;
}) {
  const userByUid = new Map(staffList.map((u) => [u.uid, u]));
  const assigned = (client.assigneeIds ?? [])
    .map((uid) => userByUid.get(uid))
    .filter((u): u is StaffListEntry => !!u);
  const groupRole = (u: StaffListEntry) =>
    hasRole(u, "worker") ? "worker" : hasRole(u, "staff") ? "staff" : hasRole(u, "coach") ? "coach" : "admin";
  const roleOrder = ["staff", "worker", "coach", "admin"] as const;
  const groupedStaff = roleOrder
    .map((role) => ({
      role,
      // 배정 순서(assigneeIds)가 아니라 이름 순 — 사람이 눈으로 찾는 목록이다.
      names: assigned
        .filter((u) => groupRole(u) === role)
        .map((u) => (u.isActive === false ? `${u.name}(사용 중지)` : u.name))
        .sort((a, b) => (a ?? "").localeCompare(b ?? "", "ko")),
    }))
    .filter((g) => g.names.length > 0);

  return (
    <div>
      <p className="font-medium text-muted-foreground mb-1">담당자</p>
      {groupedStaff.length === 0 ? (
        <p className="text-muted-foreground/70">담당자 미지정</p>
      ) : (
        <div className="space-y-0.5">
          {groupedStaff.map((g) => (
            <div key={g.role} className="flex gap-2">
              <span className="text-muted-foreground w-16 shrink-0">{ROLE_TABLE[g.role].label}</span>
              <span className="text-foreground">{g.names.join(", ")}</span>
            </div>
          ))}
        </div>
      )}
      {hint && <p className="text-muted-foreground/60 mt-1">{hint}</p>}
    </div>
  );
}

export function Dot({ service }: { service: string }) {
  return (
    <span
      className="w-2 h-2 rounded-full shrink-0"
      style={{ backgroundColor: serviceDisplay(service).color }}
    />
  );
}

/** 행에 항상 표시하는 서비스·한도 칩 줄 */
export function LimitChips({ client }: { client: Client }) {
  const chips = getClientLimitChips(client);
  if (chips.length === 0) {
    return <span className="text-xs text-muted-foreground/70">한도 미설정</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((c) => (
        <span
          key={c.service}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-xs text-foreground"
        >
          <Dot service={c.service} />
          {c.service} {fmtHoursNumber(c.value)}{c.unit}
        </span>
      ))}
    </div>
  );
}
