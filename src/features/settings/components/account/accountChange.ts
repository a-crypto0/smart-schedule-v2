// src/features/settings/components/account/accountChange.ts
// 계정 사용 중지·다시 켜기·역할 변경의 확인 창 내용(설계 D4-02 ①④ · E18) — 무엇을 셀지와 보일 문장. 창은 `AccountChangeConfirm.tsx`.
// 사용 중지·역할 변경은 근무·담당을 손대지 않는다 — 남은 근무는 다시 저장할 수 없고(지우기는 된다), 담당은 대상자 화면에서 뺀다.
// ⚠️ 담당 배열(`assignedStaffIds`)은 사회복지사와 지원인력이 함께 쓴다 — 사회복지사에 지원인력을 더하면(staff → worker) 예전에
// 관리하던 대상자 전부에 지원인력으로 배정할 수 있게 되고, 반대면 지원인력으로 맡던 대상자를 고칠 수 있게 된다. 그래서 알린다.
import { formatRoleLabels, getUserRoles } from "@/domain/access/roles";
import type { AccountFollowUpWants, AccountFollowUps } from "@/services/account-followups.service";
import type { AppUser, UserRole } from "@/types";

export type AccountChange =
  | { kind: "deactivate" }
  | { kind: "reactivate" }
  | { kind: "roles"; roles: UserRole[] };

/** 담당 목록을 쓰는 역할 — 이 역할을 빼거나 더하면 담당 대상자가 뜻을 바꾼다. */
const ASSIGNING_ROLES: readonly UserRole[] = ["staff", "worker"];

export function diffRoles(before: readonly UserRole[], after: readonly UserRole[]) {
  return {
    added: after.filter((role) => !before.includes(role)),
    removed: before.filter((role) => !after.includes(role)),
  };
}

/** 확인 창이 필요한 역할 변경 — 역할을 빼거나, 담당 목록을 함께 쓰는 사회복지사·지원인력을 새로 넣을 때. 더하기만(주거코치·관리자)은 묻지 않는다. */
export function roleChangeNeedsConfirm(account: AppUser, roles: readonly UserRole[]): boolean {
  const { added, removed } = diffRoles(getUserRoles(account), roles);
  return removed.length > 0 || added.some((role) => ASSIGNING_ROLES.includes(role));
}

/** 확인 창이 셀 것 — 그 변경으로 뜻이 바뀌는 것만(count()마다 읽기 1). */
export function followUpWantsFor(account: AppUser, change: AccountChange): AccountFollowUpWants {
  const before = getUserRoles(account);
  const had = (role: UserRole) => before.includes(role);
  if (change.kind !== "roles") {
    return { schedules: had("worker"), coachShifts: had("coach"), assignedClients: had("staff") || had("worker") };
  }
  const { added, removed } = diffRoles(before, change.roles);
  return {
    schedules: removed.includes("worker"),
    coachShifts: removed.includes("coach"),
    assignedClients: (had("staff") || had("worker"))
      && [...added, ...removed].some((role) => ASSIGNING_ROLES.includes(role)),
  };
}

/** 사용 중지 때 비울 수 있는 키를 가진 역할 — 근무 불가(지원인력·주거코치), 연차 부여일수(관리자·사회복지사). */
export function leftoverWantsFor(account: AppUser) {
  const roles = getUserRoles(account);
  return {
    availability: roles.includes("worker") || roles.includes("coach"),
    entitlement: roles.includes("admin") || roles.includes("staff"),
  };
}

export interface AccountChangeText {
  title: string;
  intro: string;
  lines: string[];
  confirmLabel: string;
}

const KEEP_SCHEDULES = "다시 저장할 수 없습니다(지우기는 됩니다). 근무표에서 다른 사람으로 바꾸세요.";

function assignedClientsLine(account: AppUser, change: AccountChange, count: number): string | null {
  if (count === 0) return null;
  const head = `담당 대상자 ${count}명 — `;
  if (change.kind === "deactivate") return `${head}대상자 화면의 담당자 칸에 '사용 중지'로 보이고, 거기서 뺄 수 있습니다.`;
  if (change.kind === "reactivate") return `${head}담당이 그대로 돌아옵니다. 맡지 않을 대상자는 대상자 화면에서 빼세요.`;
  const { added } = diffRoles(getUserRoles(account), change.roles);
  if (!change.roles.some((role) => ASSIGNING_ROLES.includes(role))) {
    return `${head}담당 목록에는 남지만 이 계정은 더는 맡을 수 없습니다. 대상자 화면에서 빼세요.`;
  }
  if (added.includes("worker")) {
    return `${head}담당 목록은 사회복지사와 지원인력이 함께 씁니다. 이 대상자들의 근무에 이 사람을 지원인력으로 배정할 수 있게 됩니다. `
      + "지원인력으로 맡지 않을 대상자는 계정 수정 창에서 빼세요.";
  }
  if (added.includes("staff")) {
    return `${head}사회복지사로서 이 대상자들의 근무표와 설정을 고칠 수 있게 됩니다. 맡지 않을 대상자는 계정 수정 창에서 빼세요.`;
  }
  return `${head}담당은 그대로 남습니다. 맡는 방식이 바뀌니 대상자 화면에서 확인하세요.`;
}

/** 확인 창 문장 — 셀 것을 아직 못 받았으면(`counts` null) 건수 줄 없이 머리말만. */
export function describeAccountChange(
  account: AppUser,
  change: AccountChange,
  counts: AccountFollowUps | null,
  tomorrow: string,
): AccountChangeText {
  const lines: string[] = [];
  const removed = change.kind === "roles" ? diffRoles(getUserRoles(account), change.roles).removed : [];
  if (counts?.schedules !== undefined && counts.schedules > 0) {
    lines.push(change.kind === "reactivate"
      ? `${tomorrow}부터의 근무 ${counts.schedules}건 — 다시 이 사람의 근무로 고칠 수 있습니다.`
      : `${tomorrow}부터의 근무 ${counts.schedules}건 — ${KEEP_SCHEDULES}`);
  }
  if (counts?.coachShifts !== undefined && counts.coachShifts > 0) {
    lines.push(change.kind === "reactivate"
      ? `${tomorrow}부터의 주거코치 근무 ${counts.coachShifts}건 — 다시 고칠 수 있습니다.`
      : `${tomorrow}부터의 주거코치 근무 ${counts.coachShifts}건 — ${KEEP_SCHEDULES}`);
  }
  const clientsLine = counts?.assignedClients !== undefined ? assignedClientsLine(account, change, counts.assignedClients) : null;
  if (clientsLine) lines.push(clientsLine);
  if (removed.includes("admin")) lines.push("관리자 권한이 빠집니다 — 관리 화면 대부분에 들어갈 수 없게 됩니다.");

  if (change.kind === "deactivate") {
    return {
      title: `"${account.name}" 사용 중지`,
      intro: "사용 중지하면 로그인할 수 없고 배정 목록에서 빠집니다. 근무와 담당은 지우지 않고 그대로 남습니다.",
      lines,
      confirmLabel: "사용 중지",
    };
  }
  if (change.kind === "reactivate") {
    return {
      title: `"${account.name}" 다시 켜기`,
      intro: "다시 켜면 로그인할 수 있고 배정 목록에 돌아옵니다.",
      lines,
      confirmLabel: "다시 켜기",
    };
  }
  return {
    title: `"${account.name}" 역할 바꾸기`,
    intro: `${formatRoleLabels(getUserRoles(account))} → ${formatRoleLabels(change.roles)}`,
    lines,
    confirmLabel: "역할 바꾸기",
  };
}
