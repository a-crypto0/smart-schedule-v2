import { SERVICES } from "@/constants";

export const LTC_SERVICES = ["방문요양", "데이케어", "방문목욕"] as const;
export const LTC_GRADES = ["1등급", "2등급", "3등급", "4등급", "5등급", "인지지원등급"] as const;
export const OTHER_SERVICES = SERVICES.filter(
  (service) => service !== "활동지원" && service !== "주간활동" && !LTC_SERVICES.includes(service as (typeof LTC_SERVICES)[number]),
);
