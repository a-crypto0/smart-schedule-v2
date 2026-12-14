// src/features/settings/components/client/ClientSplitRecalcNotice.tsx
// 대상자의 '자정 기준 가산 분할'을 바꾼 뒤의 '영향 받는 근무'(설계 E32 — D6-03). 근무 문서의 가산과 분할 사본은 대상자 설정을 바꿔도
// 그대로라(`src/server/routes/clients.ts`), 이 대상자의 활동지원·자부담 근무를 이번 달 1일부터 다시 계산한다(지난 달은 정산이 끝났을 수 있어 뺀다).
// 같은 인력이 같은 날 지원한 다른 대상자 근무도 일 4h 캡을 나눠 가져 함께 고쳐질 수 있다. 다시 계산은 관리자 경로라 관리자에게만 보인다.
"use client";
import { useState } from "react";
import { format } from "date-fns";
import { SPLIT_RECALC_SERVICES, upcomingRecalcRange } from "@/domain/schedule/scheduleRecalcTargets";
import { ScheduleRecalcNotice } from "@/features/settings/components/ScheduleRecalcNotice";

/** 사회복지사가 바꿨을 때 — 다시 계산은 관리자가 한다(관리 › 데이터 '근무 다시 계산'은 대상자 설정을 읽어 모두 맞춘다). */
export const SPLIT_CHANGED_STAFF_NOTICE =
  "자정 기준 가산 분할을 바꿨습니다. 이미 저장된 근무의 가산은 저절로 바뀌지 않습니다 — 관리자에게 관리 › 데이터 '근무 다시 계산'(활동지원·자부담, 이번 달부터)을 부탁하세요.";

export function ClientSplitRecalcNotice({ clientId, clientName, onClose }: { clientId: string; clientName: string; onClose: () => void }) {
  const [range] = useState(() => upcomingRecalcRange(format(new Date(), "yyyy-MM-dd")));
  return (
    <ScheduleRecalcNotice
      label="자정 기준 가산 분할을 바꿨습니다 — 이미 저장된 근무"
      input={{ ...range, services: [...SPLIT_RECALC_SERVICES], clientId }}
      onClose={onClose}
    >
      <p>
        {clientName} 님의 활동지원·자부담 근무({range.from} ~ {range.to})의 가산은 저절로 바뀌지 않습니다. 세어 보고 다시 계산하세요.
      </p>
      <p>지난 달은 정산이 끝났을 수 있어 뺐습니다. 같은 날 같은 인력이 지원한 다른 대상자 근무도 가산 한도를 나눠 가져 함께 고쳐질 수 있습니다.</p>
    </ScheduleRecalcNotice>
  );
}
