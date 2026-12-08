export const runtime = "nodejs";
// 근무를 최대 3,000건 읽고 90건씩 배치로 고친다 — 시간 제한을 기본값에 맡기지 않는다.
export const maxDuration = 60;

export { POST } from "@/server/routes/admin/schedule-recalc";
