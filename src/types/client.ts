// src/types/client.ts
// 대상자(서비스 이용자)와 서비스 한도·바우처 설정 타입.

import type { ISOTimestamp } from "./common";
import type { WeeklyWindows } from "./availability";

/** 활동지원 재원별 월 배정(시간) — 키는 재원 코드(국비 `national`·시비 `metro`·구비 `district`, 코드표 `domain/client/activitySupportFunds.ts`). */
export interface ActivitySupportVoucher {
  national?: number;
  metro?: number;
  district?: number;
}

export interface Client {
  id: string;
  name: string;
  assigneeIds: string[];  // 담당 인력 uid 목록 (사회복지사 staff + 지원인력 worker 모두 포함)
  isActive: boolean;
  createdAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;       // `/api/clients`가 수정·비활성 때 쓴다(만들 때는 없다)
  serviceLimits?: Record<string, number>;  // { "활동지원": 40, "방문요양": 20 }
  activitySupportVoucher?: ActivitySupportVoucher; // 국비(national)만 이월, 합계 = serviceLimits["활동지원"]
  // 주간활동 확장형 이용 시간(표시용). 키가 있으면 확장형 체크(미설정 = 확장형 미사용).
  // ⚠️ 차감 시간이 아니다 — 차감은 그 해 정해진 시간을 복지부에서 뺀다(clientLimits, A2-002).
  dayActivityExtendedHours?: number;
  activitySupportCarryoverStartMonth?: number;    // 1~12 (복지부 이월 시작월, 미설정 시 1월)
  // 초기 이월값을 시드로 적용할 **연도**. 이월은 해마다 독립된 사이클이라(연도 이월 금지),
  // 초기값은 설정한 그 해에만 써야 한다. 이 필드가 없으면 매년 시드되던 종전 동작을
  // 유지한다 — 조용히 0으로 바꾸면 아무도 모르게 이월이 줄기 때문이다(편집 화면이 경고한다).
  activitySupportCarryoverStartYear?: number;     // 예: 2026
  activitySupportInitialCarryover?: number;       // 복지부 초기 이월값 (예: 5.5)
  activitySupportLunarHolidayExtraHours?: number;           // 서울시 바우처 명절(설날·추석) 추가 시간. 명절 달 한도에만 더하고 이월 안 됨 (미설정=미사용)
  longTermCareGrade?: string;          // "1등급"~"5등급" | "인지지원등급"
  // 데이케어 월 15회 이상·하루 8시간 이상 이용 — 월 한도액 가산(1~2등급 10%, 3~5등급 20%). `true`만 저장하고 해제 = 키 삭제.
  // 월 한도액 자체는 대상자에 두지 않고 단가표의 등급별 한도액에서 계산한다(`domain/service/ltcMonthlyLimit.ts`).
  longTermCareDaycareBonus?: true;
  careCoachAnnualLimit?: number;    // 연간 한도 (기본 240h, 매년 변경 가능)
  splitBonusAtMidnight?: boolean;  // 활동지원·자부담 가산 일 4h 캡을 자정 기준 날짜별로 분할 정산 (00시에 근무를 끊어 계산하는 대상자 — 달력 카드는 쪼개지 않음, 미설정=종전 시작일 합산)
  team?: string;                   // 소속 팀(1팀/2팀/3팀 …). 관리자만 지정. 사회복지사는 본인 팀 대상자를 팀 단위로 열람한다.
  // 이용 가능 시간대(요일별 구간). ⚠️ **미설정 = 제약 없음**이지 "이용 불가"가 아니다.
  // 서비스 구분은 없다 — 대상자당 한 집합이다.
  availableWindows?: WeeklyWindows;
  // 1회 이용시간(h). 잔여를 채울 때 근무 한 건의 길이를 정한다.
  // 패턴·과거 이력에서 유추되면 그쪽이 우선이고, 이 값은 유추가 안 될 때만 쓴다
  // (= 패턴도 이력도 없는 신규 대상자).
  defaultSessionHours?: number;
}

// settings/teamConfig — 관리자가 관리하는 팀 목록(확장 가능).
export interface TeamConfig {
  teams: string[];
  updatedAt?: ISOTimestamp;
}
