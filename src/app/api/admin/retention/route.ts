export const runtime = "nodejs";
// 버킷을 최대 1,000건 읽고 450건씩 배치로 지운다 — 시간 제한을 기본값에 맡기지 않는다.
export const maxDuration = 60;

export { POST } from "@/server/routes/admin/retention";
