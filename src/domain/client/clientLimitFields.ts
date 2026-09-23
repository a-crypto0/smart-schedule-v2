// src/domain/client/clientLimitFields.ts
// 대상자 한도 편집이 다루는 서비스 묶음.
//
// 요양급여(LTC)는 등급·금액 축이 따로 있어 화면에서도 계산에서도 별도 묶음이고,
// 나머지는 시간(시니어만 회차) 한도 하나로 다룬다. 편집 화면과 저장 규칙
// (clientEditorForm)이 같은 목록을 봐야 하므로 domain에 둔다.
import { SERVICES } from "@/constants";
import { LTC_VISIT_SERVICES, isLtcVisitService } from "@/domain/service/serviceRegistry";

/** 장기요양 방문 3종 — 능력표(`ltcVisit`)가 정한다. 예전에는 여기에 다시 적혀 있었다. */
export const LTC_SERVICES = LTC_VISIT_SERVICES;
export const LTC_GRADES = ["1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;
export const OTHER_SERVICES = SERVICES.filter(
  (service) => service !== "활동지원" && service !== "주간활동" && !isLtcVisitService(service),
);
