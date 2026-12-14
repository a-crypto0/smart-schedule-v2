// src/features/settings/components/account/useAccountChanges.ts
// 계정 목록의 사용 중지·다시 켜기(스위치)와 역할 바꾸기(배지) — 확인 창을 거친다(설계 D4-02 ①③④ · E18, 창은 `AccountChangeConfirm.tsx`).
// 사용 중지가 먼저고 남은 키 비우기는 그 뒤다 — 서버가 사용 중지를 막으면(본인·마지막 관리자) 키는 그대로 남는다.
// 비우기가 실패하면 계정 수정 창의 '남은 기록 비우기'로 다시 한다.
"use client";
import toast from "react-hot-toast";
import { toggleUserActive, updateAccount } from "@/services/account.service";
import { clearAccountLeftovers } from "@/services/account-followups.service";
import type { AppUser, UserRole } from "@/types";
import { accountErrorMessage } from "./accountParts";
import { useAccountChangeConfirm } from "./AccountChangeConfirm";
import { roleChangeNeedsConfirm } from "./accountChange";

export function useAccountChanges() {
  const { confirmChange, dialog } = useAccountChangeConfirm();

  const toggleActive = async (account: AppUser) => {
    const activating = !account.isActive;
    const answer = await confirmChange(account, { kind: activating ? "reactivate" : "deactivate" });
    if (!answer) return;
    try {
      await toggleUserActive(account.uid, activating);
    } catch (error) {
      toast.error(accountErrorMessage(error, "변경 중 오류가 발생했습니다."));
      return;
    }
    if (answer.clearLeftovers) {
      try {
        await clearAccountLeftovers(account.uid, answer.clearLeftovers);
      } catch {
        toast.error("사용 중지했습니다. 다만 상시 근무 불가·연차 부여일수를 비우지 못했습니다 — 계정 수정 창에서 다시 비우세요.");
        return;
      }
    }
    toast.success(activating ? "다시 켰습니다." : "사용 중지했습니다.");
  };

  const saveRoles = async (account: AppUser, roles: UserRole[]): Promise<boolean> => {
    if (roles.length === 0) {
      toast.error("역할을 1개 이상 선택해주세요.");
      return false;
    }
    if (roleChangeNeedsConfirm(account, roles) && !(await confirmChange(account, { kind: "roles", roles }))) return false;
    try {
      await updateAccount(account.uid, { roles });
      toast.success("역할이 수정됐습니다.");
      return true;
    } catch (error) {
      toast.error(accountErrorMessage(error, "역할을 수정하지 못했습니다."));
      return false;
    }
  };

  return { toggleActive, saveRoles, dialog };
}
