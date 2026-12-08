export const runtime = "nodejs";
// 재계산이 요청 예산(전체 2달분)까지 한 달씩 순서대로 읽는다 — 시간 제한을 기본값에 맡기지 않는다(A3-004).
export const maxDuration = 60;

export { GET } from "@/server/routes/reports/monthly-usage";
