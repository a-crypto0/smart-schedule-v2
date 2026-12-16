// src/features/settings/components/account/AccountChangeConfirm.tsx
// 계정 사용 중지·다시 켜기·역할 변경 확인(설계 D4-02 ①③④ · E18) — 바뀌는 것의 건수를 세어 보이고, 사용 중지면 남는 키(상시 근무 불가
// 시간·연차 부여일수)를 함께 비울지 고른다(기본: 비움). 문장과 셀 것은 `accountChange.ts`. 건수를 못 받아도 막지 않는다.
// 창 안에 넣는 본문(`AccountChangeConfirmBody` — 계정 수정 창처럼 이미 창이 열린 곳)과 따로 띄우는 창(`useAccountChangeConfirm`)이 있다 —
// 창 위에 창을 겹치면 Esc가 둘 다 닫는다.
"use client";
import { useCallback, useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import toast from "react-hot-toast";
import { apiErrorText } from "@/domain/shared/apiErrorCodes";
import {
  clearAccountLeftovers,
  countAccountFollowUps,
  loadAccountLeftovers,
  type AccountFollowUps,
  type AccountLeftovers,
} from "@/services/account-followups.service";
import {
  describeAccountChange,
  followUpWantsFor,
  leftoverWantsFor,
  type AccountChange,
} from "./accountChange";
import type { AppUser } from "@/types";

/** 확인한 답 — 사용 중지와 함께 비울 키(없으면 null). */
export interface AccountChangeAnswer {
  clearLeftovers: { availability: boolean; entitlement: boolean } | null;
}

function leftoverLabel(leftovers: AccountLeftovers): string {
  return [
    leftovers.weeklyAvailability ? "상시 근무 불가 시간" : "",
    leftovers.leaveEntitlementDays !== null ? `연차 부여일수(${leftovers.leaveEntitlementDays}일)` : "",
  ].filter(Boolean).join("·");
}

export function AccountChangeConfirmBody({
  account,
  change,
  onCancel,
  onConfirm,
  busy = false,
  now = () => new Date(),
}: {
  account: AppUser;
  change: AccountChange;
  onCancel: () => void;
  onConfirm: (answer: AccountChangeAnswer) => void;
  busy?: boolean;
  /** 시험용 — '내일'의 기준 */
  now?: () => Date;
}) {
  const [fromDate] = useState(() => format(addDays(now(), 1), "yyyy-MM-dd"));
  // 창을 연 때의 계정으로 한 번만 센다 — 계정 목록이 실시간으로 바뀌어도 다시 세지 않는다.
  const [wants] = useState(() => ({
    followUps: followUpWantsFor(account, change),
    leftovers: change.kind === "deactivate" ? leftoverWantsFor(account) : null,
  }));
  const [counts, setCounts] = useState<AccountFollowUps | null>(null);
  const [leftovers, setLeftovers] = useState<AccountLeftovers | null>(null);
  const [failed, setFailed] = useState(false);
  const [clearLeftovers, setClearLeftovers] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      countAccountFollowUps(account.uid, fromDate, wants.followUps),
      wants.leftovers ? loadAccountLeftovers(account.uid, wants.leftovers) : null,
    ])
      .then(([followUps, keys]) => {
        if (cancelled) return;
        setCounts(followUps);
        setLeftovers(keys);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [account.uid, fromDate, wants]);

  const tomorrow = `${Number(fromDate.slice(5, 7))}월 ${Number(fromDate.slice(8, 10))}일`;
  const text = describeAccountChange(account, change, counts, tomorrow);
  const leftoverText = leftovers ? leftoverLabel(leftovers) : "";

  const confirm = () => onConfirm({
    clearLeftovers: leftovers && leftoverText && clearLeftovers
      ? { availability: leftovers.weeklyAvailability, entitlement: leftovers.leaveEntitlementDays !== null }
      : null,
  });

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">{text.intro}</p>
      {counts ? (
        text.lines.length > 0 && (
          <ul className="rounded-lg border border-border px-3 py-2 space-y-1 list-disc pl-6" aria-label="바뀌는 것">
            {text.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
        )
      ) : failed ? (
        <p role="alert" className="text-destructive">건수를 불러오지 못했습니다. 그래도 계속할 수 있습니다.</p>
      ) : (
        <p className="text-muted-foreground">건수를 세는 중…</p>
      )}
      {leftoverText && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={clearLeftovers}
            onChange={(event) => setClearLeftovers(event.target.checked)}
            disabled={busy}
            className="mt-0.5"
          />
          <span>
            남아 있는 {leftoverText}도 비웁니다(추천)
            <span className="block text-xs text-muted-foreground">다시 켜면 새로 입력해야 합니다. 지난 달의 근무 불가는 기록이라 남깁니다.</span>
          </span>
        </label>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={busy}>취소</Button>
        <Button size="sm" onClick={confirm} disabled={busy}>{busy ? "바꾸는 중..." : text.confirmLabel}</Button>
      </div>
    </div>
  );
}

/** 따로 띄우는 확인 창 — `confirmChange`가 답(취소면 null)을 돌려주고, 부르는 쪽이 `dialog`를 그린다. */
export function useAccountChangeConfirm() {
  const [pending, setPending] = useState<{
    account: AppUser;
    change: AccountChange;
    resolve: (answer: AccountChangeAnswer | null) => void;
  } | null>(null);

  const confirmChange = useCallback(
    (account: AppUser, change: AccountChange) =>
      new Promise<AccountChangeAnswer | null>((resolve) => setPending({ account, change, resolve })),
    [],
  );

  const finish = (answer: AccountChangeAnswer | null) => {
    pending?.resolve(answer);
    setPending(null);
  };
  const title = pending ? describeAccountChange(pending.account, pending.change, null, "").title : "";
  const dialog = pending ? (
    <Modal isOpen onClose={() => finish(null)} title={title} dirty={false}>
      <AccountChangeConfirmBody
        account={pending.account}
        change={pending.change}
        onCancel={() => finish(null)}
        onConfirm={finish}
      />
    </Modal>
  ) : null;

  return { confirmChange, dialog };
}

/**
 * 사용 중지된 계정의 남은 키 비우기(설계 D4-02 ③) — 계정 수정 창에 둔다. 사용 중지할 때 비우지 않았거나 비우기가 실패한 계정, 이 기능 전에
 * 끈 계정을 위한 길이다. 근무 불가 응답은 사용 중지 인력을 빼서 있는지 알 수 없다 — 역할에 맞는 키를 비운다(키 삭제라 없어도 같다).
 */
export function ClearLeftoversButton({ account }: { account: AppUser }) {
  const [busy, setBusy] = useState(false);
  const want = leftoverWantsFor(account);
  const label = [want.availability ? "상시 근무 불가 시간" : "", want.entitlement ? "연차 부여일수" : ""].filter(Boolean).join("·");
  const clear = async () => {
    if (!confirm(`"${account.name}"에게 남아 있는 ${label}을(를) 비울까요? 다시 켜면 새로 입력해야 합니다.`)) return;
    setBusy(true);
    try {
      await clearAccountLeftovers(account.uid, want);
      toast.success(`남아 있던 ${label}을(를) 비웠습니다.`);
    } catch (error) {
      toast.error(apiErrorText(error, "비우지 못했습니다. 다시 시도해 주세요."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" onClick={clear} disabled={busy} className="text-xs text-muted-foreground hover:text-foreground font-medium disabled:opacity-50">
      {busy ? "비우는 중..." : `🧹 남은 ${label} 비우기`}
    </button>
  );
}
