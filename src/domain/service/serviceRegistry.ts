// src/domain/service/serviceRegistry.ts
// 서비스 능력표 — "이 서비스는 무엇을 하는가"와 "화면에 어떻게 보이는가"를 한 곳에 선언한다.
// 새 서비스는 이 표 한 줄만 더하면 된다(설계 D5-02) — 서비스 이름을 글자로 비교하지 말고 아래 술어를 쓴다.
//
// 왜 필요한가: 같은 질문("휴게를 빼는가", "가산이 있는가", "장기요양인가")의 답이
// 11개 상수 집합에 흩어져 있었고, 장기요양 3종은 네 벌로 따로 적혀 있었다
// (constants/services · clientLimitFields · overlap · workCalculation). 서비스를 하나
// 늘리려면 그 집합들을 전부 찾아 어디에 넣을지 판단해야 했고, 빠뜨려도 아무도 몰랐다.
//
// ⚠️ 실제로 그 일이 일어났다. 데이케어가 "가산 없음"과 "일요일 0.3배" 양쪽에 들어가
// 있었는데, 가산 없음 검사가 먼저라 0.3배는 **도달하지 않는 죽은 규칙**이었다. 두 집합을
// 나란히 볼 방법이 없으니 모순인 줄도 몰랐다. 아래 `BonusRule` 유니온은 그 조합을
// **컴파일 단계에서 막는다** — `bonus: "none"`인 서비스는 `sundayFactor`를 쓸 수 없다.
//
// 이 파일은 아무것도 import하지 않는다. 계산·겹침·바우처·급여가 전부 여기를 보므로
// 무엇이든 들이면 순환 참조가 된다.

/** 근무 1건의 가산 계산 방식. 서비스마다 셋 중 하나다. */
type BonusRule =
  /** 가산 없음 — 야간·공휴일·일요일 어느 것도 붙지 않는다. */
  | { bonus: "none" }
  /**
   * 바우처형(활동지원·자부담) — 야간 가산과 휴일(공휴일·일요일) 가산을 **겹쳐 인정하지
   * 않고**, 인정 가산에 근무자·하루 4시간 공유 캡이 걸린다.
   */
  | {
      bonus: "typeA";
      /**
       * 같은 근무자·같은 날 4시간 캡을 나눌 때의 순서 — 작은 수가 먼저 받는다(활동지원 0 → 자부담 1).
       * 같은 순위끼리는 시작 시각순이다(`domain/schedule/typeABonusAllocation.ts`).
       */
      bonusPriority: 0 | 1;
    }
  /**
   * 근로기준법 임금 가산 — 야간 0.5배와 휴일 가산을 **합산**한다.
   * 일요일 배수만 서비스별로 다르다(장기요양 방문 0.3 / 그 외 0.5).
   */
  | { bonus: "statutory"; sundayFactor: 0.3 | 0.5 };

/** 하루 한도. `hard`면 저장이 막히고, 아니면 경고만 띄운다. */
interface DailyLimitRule {
  hours: number;
  /** true = 저장 차단(시니어), false = 경고만(활동지원·장기요양 방문) */
  hard: boolean;
}

type VoucherKindName = "activity" | "ltc" | "careCoach";

/**
 * 화면 표시 — 계산에 쓰지 않는다.
 *
 * 색 기준: 가장 많이 쓰는 활동지원(연한 파랑 blue-400)·방문요양(쨍한 초록 green-500)·돌봄코치(노랑 yellow-400)·
 * 자부담(빨강)이 색과 밝기로 확실히 갈리게 한다. 돌봄코치가 노랑인 것은 주황이 자부담 빨강과 비슷하다는
 * 피드백 때문이다(2026-07-28). 데이케어는 주간활동과 같은 보라색이고(요청, 2026-07-29), 시니어·일용근로는
 * 중립 회색이다. 나머지(방문목욕 등)는 구분만 되면 되므로 채도를 10~15% 낮춰 범례 점·강조 바·인력색과
 * 한 시스템으로 읽히게 했다(2026-07-13).
 */
interface ServiceDisplay {
  /** 근무 카드·범례 배지의 한 글자 */
  abbr: string;
  /** 범례 점·강조 바 hex */
  color: string;
  /**
   * 배지 — Tailwind 리터럴 클래스(JIT가 이 파일을 읽는다 — 글자를 조립하지 않는다).
   * ⚠️ 전경/배경 대비는 전 서비스 WCAG AA(≥4.5:1) — 노랑·청록 배지에 흰 글자를 쓰지 않는다.
   */
  badge: string;
  /** 근무 카드 — 연한 틴트 + 테두리(Tailwind 리터럴) */
  card: string;
  /** 도움말의 한 줄 설명 */
  description: string;
}

/** 서비스 하나가 가진 능력 전부. */
type ServiceRule = BonusRule & {
  /** 근로기준법 4시간마다 30분 휴게를 실근무에서 공제하는가. */
  breakDeduction: boolean;
  /** 실근무·가산 기준시간을 30분 격자로 반올림하는가(저장값 산출에 쓰인다). */
  halfHourRounding: boolean;
  /** 하루 한도(없으면 제한 없음). */
  dailyLimit?: DailyLimitRule;
  /**
   * 한 인력이 여러 대상자를 **동시에** 담당하는 기관 서비스인가.
   * 겹침 예외와 일일 한도 합산 축(대상자 기준)이 여기서 갈린다.
   */
  allowsConcurrentClients: boolean;
  /**
   * 같은 대상자에게 같은 시간 지원인력 2명을 **예외로** 함께 배정할 수 있는가(2인 동시 지원).
   * 근무마다 사람이 체크해야 열린다(`Schedule.pairSupport`). 이 능력이 있는 서비스끼리는
   * 서로 섞어 짝을 지을 수 있다(예: 활동지원 + 돌봄코치).
   */
  pairSupport: boolean;
  /** 장기요양 방문 3종인가 — 단가표·등급 축이 따로 있고 서로 중복 이용이 불가하다. */
  ltcVisit: boolean;
  /** 요양급여 **금액** 가산(공휴일 1.5 / 일요일 1.3) 대상인가. 시간 가산과 별개다. */
  ltcAmountSurcharge: boolean;
  /** 소비하는 바우처(없으면 배정 축이 없다). */
  voucher: VoucherKindName | null;
  /** 급여(payroll) 계산 대상 근무인가. */
  payroll: boolean;
  /**
   * 한도·사용량을 세는 단위. `sessions`(시니어)면 근무 1건 = 1회이고 공휴일 근무는 세지 않으며
   * 한도는 정수 회차다(`getSeniorSessionLimit` — `domain/client/clientLimits.ts`).
   */
  unit: "hours" | "sessions";
  /** 대상자별 연간 시간 한도가 있는가(정본 `domain/schedule/careCoachLimit.ts`, 대상자 필드 `careCoachAnnualLimit`). */
  annualLimit: boolean;
  /**
   * 같은 대상자의 다른 서비스와 시간이 겹쳐도 되는가 — 상대가 기관 서비스(`allowsConcurrentClients`)면
   * 여전히 막는다. 시니어만 true(방문형 서비스와 함께 받을 수 있다).
   */
  overlapsVisitServices: boolean;
  /**
   * 대상자 한도 편집에서 확장형을 고를 수 있는가 — 고르면 그 해 고정 시간을 활동지원 복지부 배정에서 뺀다
   * (정본 `domain/client/dayActivityExtendedDeduction.ts`).
   */
  extendedOption: boolean;
  /** 대상자가 본인 비용으로 내는 근무인가 — 자부담 명세서, 바우처 초과분 전환 대상. */
  selfPay: boolean;
  display: ServiceDisplay;
};

/**
 * 서비스 능력표. 서비스를 늘릴 때 고칠 곳은 **여기 한 줄**이다.
 *
 * ⚠️ 값을 바꾸면 저장값이 바뀐다. 이 표는 표시가 아니라 계산의 정본이다.
 */
export const SERVICE_RULES = {
  활동지원: {
    bonus: "typeA",
    bonusPriority: 0,
    breakDeduction: false,
    halfHourRounding: true,
    dailyLimit: { hours: 12, hard: false },
    allowsConcurrentClients: false,
    pairSupport: true,
    ltcVisit: false,
    ltcAmountSurcharge: false,
    voucher: "activity",
    payroll: false,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "활",
      color: "#60A5FA",
      // 방문요양(쨍한 초록)과 색상·밝기로 함께 구분된다. 대비 5.8:1.
      badge: "bg-blue-400 text-blue-950",
      card: "bg-blue-50 border-blue-200",
      description: "장애인 활동지원 바우처 근무(복지부·서울시·지역구 재원).",
    },
  },
  방문요양: {
    bonus: "statutory",
    sundayFactor: 0.3,
    breakDeduction: false,
    halfHourRounding: false,
    dailyLimit: { hours: 8, hard: false },
    allowsConcurrentClients: false,
    pairSupport: false,
    ltcVisit: true,
    // 장기요양 3종 중 **방문요양만** 금액 가산을 받는다.
    ltcAmountSurcharge: true,
    voucher: "ltc",
    payroll: false,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "요",
      color: "#22C55E",
      // 연한 파랑(활동지원)과 확실히 구분된다. 대비 6.5:1.
      badge: "bg-green-500 text-green-950",
      card: "bg-green-50 border-green-200",
      description: "요양보호사가 가정을 방문해 제공하는 장기요양 서비스.",
    },
  },
  주간활동: {
    bonus: "none",
    breakDeduction: false,
    halfHourRounding: false,
    allowsConcurrentClients: true,
    pairSupport: false,
    ltcVisit: false,
    ltcAmountSurcharge: false,
    voucher: null,
    payroll: false,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: true,
    selfPay: false,
    display: {
      abbr: "주",
      color: "#8968D6",
      badge: "bg-violet-600 text-white",
      card: "bg-violet-50 border-violet-200",
      description: "낮 시간 주간활동 서비스. 확장형은 그 해 정해진 시간을 활동지원 복지부 배정에서 뺍니다.",
    },
  },
  데이케어: {
    // ⚠️ 예전에는 "가산 없음"과 "일요일 0.3배" 양쪽에 들어가 있었다. 가산 없음이 먼저라
    // 0.3배는 한 번도 적용되지 않았다(값 변화 0 — 애초에 도달하지 않던 분기).
    // 이 유니온에서는 `bonus: "none"`에 `sundayFactor`를 붙일 수 없어 재발하지 않는다.
    bonus: "none",
    breakDeduction: false,
    halfHourRounding: false,
    dailyLimit: { hours: 8, hard: false },
    allowsConcurrentClients: true,
    pairSupport: false,
    ltcVisit: true,
    ltcAmountSurcharge: false,
    voucher: "ltc",
    payroll: false,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "데",
      color: "#8968D6",
      // 주간활동과 같은 보라색(요청).
      badge: "bg-violet-600 text-white",
      card: "bg-violet-50 border-violet-200",
      description: "주야간보호(데이케어센터) 서비스.",
    },
  },
  방문목욕: {
    bonus: "statutory",
    sundayFactor: 0.3,
    breakDeduction: false,
    halfHourRounding: false,
    dailyLimit: { hours: 8, hard: false },
    allowsConcurrentClients: false,
    pairSupport: false,
    ltcVisit: true,
    ltcAmountSurcharge: false,
    voucher: "ltc",
    payroll: false,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "목",
      color: "#2AA3B8",
      badge: "bg-cyan-700 text-white",
      card: "bg-cyan-50 border-cyan-200",
      description: "장비를 갖추고 가정을 방문해 목욕을 돕는 서비스.",
    },
  },
  시니어: {
    bonus: "none",
    breakDeduction: false,
    halfHourRounding: false,
    // 유일한 하드 한도 — 넘기면 저장이 거부된다.
    dailyLimit: { hours: 3, hard: true },
    allowsConcurrentClients: false,
    pairSupport: false,
    ltcVisit: false,
    ltcAmountSurcharge: false,
    voucher: null,
    payroll: false,
    unit: "sessions",
    annualLimit: false,
    overlapsVisitServices: true,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "시",
      color: "#9CA3AF",
      // 자부담 빨강과 헷갈리지 않게 회색.
      badge: "bg-gray-500 text-white",
      card: "bg-gray-50 border-gray-200",
      description: "시니어 대상 서비스. 시간이 아니라 회차(회)로 관리합니다.",
    },
  },
  돌봄코치: {
    bonus: "statutory",
    sundayFactor: 0.5,
    breakDeduction: true,
    halfHourRounding: false,
    allowsConcurrentClients: false,
    pairSupport: true,
    ltcVisit: false,
    ltcAmountSurcharge: false,
    voucher: "careCoach",
    payroll: true,
    unit: "hours",
    annualLimit: true,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "코",
      color: "#FACC15",
      // 노랑 + 진한 글자 — 빨강(자부담)과 확실히 갈린다.
      badge: "bg-yellow-400 text-yellow-950",
      card: "bg-yellow-50 border-yellow-200",
      description: "주거코치 등 돌봄코치 근무. 대상자별 연간 풀(시간) 한도가 있습니다.",
    },
  },
  일용근로: {
    bonus: "statutory",
    sundayFactor: 0.5,
    breakDeduction: true,
    halfHourRounding: false,
    allowsConcurrentClients: false,
    pairSupport: true,
    ltcVisit: false,
    ltcAmountSurcharge: false,
    voucher: null,
    payroll: true,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: false,
    display: {
      abbr: "일",
      color: "#6B7280",
      badge: "bg-gray-700 text-white",
      card: "bg-gray-50 border-gray-300",
      description: "일용 형태로 기록하는 근무.",
    },
  },
  자부담: {
    // 활동지원과 계산식이 같다 — 휴게 공제 없음, 가산 일 4h 캡 공유, 30분 격자.
    // 다른 점은 배정(바우처)이 없다는 것뿐이다.
    bonus: "typeA",
    bonusPriority: 1,
    breakDeduction: false,
    halfHourRounding: true,
    allowsConcurrentClients: false,
    pairSupport: true,
    ltcVisit: false,
    ltcAmountSurcharge: false,
    voucher: null,
    payroll: false,
    unit: "hours",
    annualLimit: false,
    overlapsVisitServices: false,
    extendedOption: false,
    selfPay: true,
    display: {
      abbr: "자",
      color: "#DC4B4B",
      badge: "bg-red-600 text-white",
      card: "bg-red-50 border-red-200",
      description: "대상자가 본인 비용으로 이용하는 근무(계산은 활동지원과 동일).",
    },
  },
} as const satisfies Record<string, ServiceRule>;

/** 서비스 코드(= 한글 이름 = 저장값, 설계 D5-03). */
export type ServiceName = keyof typeof SERVICE_RULES;

/** 표에 실린 서비스 이름 전부(표 선언 순서 = 화면 표시 순서·선택 상자 순서). */
export const SERVICE_NAMES = Object.keys(SERVICE_RULES) as ServiceName[];

/** 표에 있는 서비스인가 — 쓸 때 검사(근무·패턴·시나리오·CSV·대상자 한도 키)가 쓴다. */
export function isServiceName(value: unknown): value is ServiceName {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SERVICE_RULES, value);
}

/**
 * 서비스 규칙을 찾는다. 표에 없는 이름이면 `undefined`.
 *
 * ⚠️ 호출부가 받는 `service`는 Firestore 문서의 문자열이라 표에 없는 값일 수 있다
 * (옛 문서·수기 입력). 그래서 예외를 던지지 않는다 — 없는 서비스는 "능력 없음"으로
 * 취급하는 것이 종전 `Set.has()` 동작과 같다.
 */
export function serviceRule(service: string): ServiceRule | undefined {
  return (SERVICE_RULES as Record<string, ServiceRule>)[service];
}

/**
 * 능력이 참인 서비스 이름 목록 — 상수 집합이 필요한 곳(화면 묶음·검증)이 쓴다.
 * 표 선언 순서를 지키므로 옮기기 전 상수 배열과 순서까지 같다(화면 정렬이 안 바뀐다).
 */
function servicesWhere(predicate: (rule: ServiceRule) => boolean): ServiceName[] {
  return SERVICE_NAMES.filter((name) => predicate(SERVICE_RULES[name]));
}

/**
 * 능력이 `true`인 서비스만 고른 **타입**. 표에서 뽑아내므로 이름을 다시 적지 않는다.
 *
 * 왜 필요한가: 종전 `LTC_RATE_SERVICES`는 3개짜리 `as const` 튜플이라
 * `(typeof LTC_RATE_SERVICES)[number]`가 곧 "장기요양 3종" 타입이었고, 단가 검증
 * (`server/routes/unit-prices`·`rateTableImport`)이 그 좁히기에 기대고 있었다.
 * 목록만 파생하면 타입이 전체 서비스로 넓어져 그 검증이 헐거워진다.
 */
export type ServiceNameWhere<Flag extends keyof ServiceRule> = {
  [K in ServiceName]: (typeof SERVICE_RULES)[K][Flag & keyof (typeof SERVICE_RULES)[K]] extends true
    ? K
    : never;
}[ServiceName];

/** 장기요양 방문 3종 타입(방문요양·데이케어·방문목욕). */
export type LtcVisitService = ServiceNameWhere<"ltcVisit">;

/** 급여 계산 대상 서비스 타입(돌봄코치·일용근로). */
type PayrollService = ServiceNameWhere<"payroll">;

/**
 * 능력이 참인 서비스가 **하나뿐**일 때 그 이름 — 조회 조건(`service == …`)·전환 대상처럼 값 하나가 필요한 곳이 쓴다.
 * 표가 바뀌어 둘이 되면 모듈을 읽을 때 멈춘다(조용히 하나만 고르지 않는다).
 */
function onlyServiceWhere(predicate: (rule: ServiceRule) => boolean): ServiceName {
  const names = servicesWhere(predicate);
  if (names.length !== 1) throw new Error(`service-registry-expected-one:${names.join(",")}`);
  return names[0];
}

// ── 능력별 조회 (종전 Set.has() 자리를 그대로 대체한다) ────────────────────

/** 근로기준법 휴게 공제 대상인가(돌봄코치·일용근로). */
export function hasBreakDeduction(service: string): boolean {
  return serviceRule(service)?.breakDeduction ?? false;
}

/** 가산 일 4h 캡을 공유하는 바우처형 서비스인가(활동지원·자부담). */
export function isTypeABonusService(service: string): boolean {
  return serviceRule(service)?.bonus === "typeA";
}

/**
 * 가산이 아예 없는 서비스인가(시니어·주간활동·데이케어).
 *
 * ⚠️ 표에 없는 서비스는 **false**다 — 종전 `NO_BONUS_SERVICES.has()`와 같은 답이다.
 * 옛 문서에 표 밖의 서비스명이 남아 있을 수 있어, 여기서 true를 돌려주면 그 근무의
 * 가산이 조용히 0이 된다(저장값이 달라진다). 이 파일은 정리이지 규칙 변경이 아니다.
 */
export function hasNoBonus(service: string): boolean {
  return serviceRule(service)?.bonus === "none";
}

/** 실근무·가산 기준시간을 30분 격자로 반올림하는가(활동지원·자부담). */
export function usesHalfHourRounding(service: string): boolean {
  return serviceRule(service)?.halfHourRounding ?? false;
}

/**
 * 표 밖(옛 문서) 서비스의 일요일 가산 배수 — 종전 동작 그대로 0.5. 유지한다(B2 §4): 바꾸면 그 근무를 다시 저장할 때
 * 가산이 달라진다. 운영 근무에 표 밖 서비스명이 남았는지는 `npm run check:legacy`가 센다.
 */
export const UNLISTED_SERVICE_SUNDAY_FACTOR = 0.5;

/**
 * 일요일 가산 배수. 가산이 없거나 바우처형이거나 표에 없으면 `undefined`
 * (바우처형의 일요일은 `bonus: "typeA"` 규칙이 따로 다룬다).
 *
 * ⚠️ 호출부는 `?? UNLISTED_SERVICE_SUNDAY_FACTOR`(0.5)로 받는다 — 표 밖 서비스의 종전 동작이다.
 */
export function statutorySundayFactor(service: string): number | undefined {
  const rule = serviceRule(service);
  return rule?.bonus === "statutory" ? rule.sundayFactor : undefined;
}

/** 서비스별 하루 한도(h). `undefined`면 제한 없음. */
export function getDailyLimitHours(service: string): number | undefined {
  return serviceRule(service)?.dailyLimit?.hours;
}

/** 하드 한도(저장 차단)인가. 시니어만 true이고 나머지는 경고다. */
export function isDailyLimitHard(service: string): boolean {
  return serviceRule(service)?.dailyLimit?.hard ?? false;
}

/** 한 인력이 여러 대상자를 동시에 담당하는 기관 서비스인가(주간활동·데이케어). */
export function allowsConcurrentClients(service: string): boolean {
  return serviceRule(service)?.allowsConcurrentClients ?? false;
}

/** 2인 동시 지원(예외)을 체크할 수 있는 서비스인가(활동지원·자부담·돌봄코치·일용근로). */
export function allowsPairSupport(service: string): boolean {
  return serviceRule(service)?.pairSupport ?? false;
}

/** 장기요양 방문 3종인가(방문요양·데이케어·방문목욕). */
export function isLtcVisitService(service: string): boolean {
  return serviceRule(service)?.ltcVisit ?? false;
}

/** 요양급여 금액 가산 대상인가(방문요양만). */
export function hasLtcAmountSurcharge(service: string): boolean {
  return serviceRule(service)?.ltcAmountSurcharge ?? false;
}

/** 소비하는 바우처 종류(없으면 null). */
export function voucherKindOfService(service: string): VoucherKindName | null {
  return serviceRule(service)?.voucher ?? null;
}

/** 급여 계산 대상 근무인가(돌봄코치·일용근로). */
export function isPayrollService(service: string): boolean {
  return serviceRule(service)?.payroll ?? false;
}

/** 활동지원 바우처(복지부·서울시·지역구 — 이월·확장형 차감·명절 추가)를 쓰는 서비스인가(활동지원). */
export function isActivityVoucherService(service: string): boolean {
  return voucherKindOfService(service) === "activity";
}

/** 회차(회)로 세는 서비스인가(시니어). 표 밖은 시간. */
export function countsSessions(service: string): boolean {
  return serviceRule(service)?.unit === "sessions";
}

/** 한도·사용량 단위 글자 — 회차는 "회", 나머지는 "h". */
export function serviceUnitLabel(service: string): "회" | "h" {
  return countsSessions(service) ? "회" : "h";
}

/** 대상자별 연간 시간 한도가 있는 서비스인가(돌봄코치). */
export function hasAnnualLimit(service: string): boolean {
  return serviceRule(service)?.annualLimit ?? false;
}

/** 같은 대상자의 방문형 서비스와 겹쳐도 되는 서비스인가(시니어). */
export function overlapsVisitServices(service: string): boolean {
  return serviceRule(service)?.overlapsVisitServices ?? false;
}

/** 확장형을 고를 수 있는 서비스인가(주간활동). */
export function hasExtendedOption(service: string): boolean {
  return serviceRule(service)?.extendedOption ?? false;
}

/** 대상자 본인 부담 근무인가(자부담). */
export function isSelfPayService(service: string): boolean {
  return serviceRule(service)?.selfPay ?? false;
}

/** 4시간 캡을 나눌 때의 순위(작을수록 먼저). 바우처형이 아니거나 표 밖이면 0. */
export function typeABonusPriority(service: string): number {
  const rule = serviceRule(service);
  return rule?.bonus === "typeA" ? rule.bonusPriority : 0;
}

/**
 * 표 밖(옛 문서) 서비스의 표시 — 약어는 이름 그대로, 회색. ⚠️ 표 밖 근무도 화면에 그려야 한다
 * (운영 근무에 남았는지는 `npm run check:legacy`가 센다).
 */
const UNLISTED_SERVICE_DISPLAY = {
  color: "#6B7280",
  badge: "bg-gray-600 text-white",
  card: "bg-gray-50 border-gray-200",
  description: "",
} as const;

/** 서비스 표시(약어·색·배지·카드·설명). 표 밖 이름도 그린다 — 위 기본값. */
export function serviceDisplay(service: string): ServiceDisplay {
  return serviceRule(service)?.display ?? { abbr: service, ...UNLISTED_SERVICE_DISPLAY };
}

// ── 파생 목록 ──────────────────────────────────────────────────────────────

/**
 * 장기요양 방문 3종 — 단가표·등급·대상자 한도 편집·현황 집계가 함께 쓴다.
 * 종전에는 같은 세 이름이 **네 파일에 따로** 적혀 있었다.
 */
export const LTC_VISIT_SERVICES = servicesWhere((rule) => rule.ltcVisit) as LtcVisitService[];

/** 급여 계산에 들어가는 근무 서비스. */
export const PAYROLL_SERVICES = servicesWhere((rule) => rule.payroll) as PayrollService[];

/** 연간 한도 서비스(돌봄코치) — 근무 조회 조건(`service == …`)이 쓴다. */
export const ANNUAL_LIMIT_SERVICE = onlyServiceWhere((rule) => rule.annualLimit);

/** 자부담 — 명세서 조회 조건과 바우처 초과분의 전환 대상이 쓴다. */
export const SELF_PAY_SERVICE = onlyServiceWhere((rule) => rule.selfPay);
