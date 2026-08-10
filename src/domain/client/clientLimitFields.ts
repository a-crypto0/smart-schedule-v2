// src/domain/client/clientLimitFields.ts
// 대상자 한도 편집이 다루는 서비스 묶음.
//
// 요양급여(LTC)는 등급·금액 축이 따로 있어 화면에서도 계산에서도 별도 묶음이고,
// 나머지는 시간(시니어만 회차) 한도 하나로 다룬다. 편집 화면과 저장 규칙
// (clientEditorForm)이 같은 목록을 봐야 하므로 domain에 둔다.
import { SERVICES } from "@/constants";

export const LTC_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;
export const LTC_GRADES = ["1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;
export const OTHER_SERVICES = SERVICES.filter(
  (service) => service !== "활동지원" && service !== "주간활동" && !LTC_SERVICES.includes(service as (typeof LTC_SERVICES)[number]),
);
