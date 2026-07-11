// src/constants/services.ts
// 서비스 종류·약어와 장기요양 단가 서비스/등급 상수.

export const SERVICES = [
  "활동지원",
  "방문요양",
  "주간활동",
  "데이케어",
  "방문목욕",
  "시니어",
  "돌봄코치",
  "일용근로",
  "자부담",
] as const;

export type ServiceName = typeof SERVICES[number];

export const SERVICE_ABBR: Record<string, string> = {
  활동지원: "활",
  방문요양: "요",
  주간활동: "주",
  데이케어: "데",
  방문목욕: "목",
  시니어: "시",
  돌봄코치: "코",
  일용근로: "일",
  자부담: "자",
};

export const LTC_RATE_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;

export const LTC_GRADES = ["공통", "1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;
