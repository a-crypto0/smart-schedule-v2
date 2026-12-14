// src/features/calendar/components/helpers/chunkedSave.ts
// 150건을 넘는 일괄 저장(지난달 복사·패턴 적용·CSV 가져오기)의 안내 문구(A5-002).
// `saveSchedulesBatch`는 150건(MAX_SCHEDULE_BATCH_SIZE)마다 **독립 요청 = 독립 트랜잭션**이라, 중간 청크가
// 실패하면 앞 청크는 이미 저장돼 있다. 사용자에게 ① 적용 전에 나눠 저장한다는 것과 ② 실패 때 몇 건이
// 들어갔는지를 말해야 한다 — 예전엔 오류 토스트 한 줄뿐이라 다시 누르면 첫 청크가 겹침으로 거부됐다.
// 재시도가 저장된 근무를 다시 보내지 않게 하는 것은 각 패널 몫이다(검증 조회를 다시 돌리거나 저장된 행을 뺀다).
// 150건 넘는 새 근무는 대상자별로 모아 보낼 수 있다(`planChunkedSave`, B4-001) — 서버 읽기가 늘면 날짜순 그대로다. 패널은 서비스와 같은
// 계획(같은 항목·같은 기존 근무)을 넘겨 실제로 어느 순서로 나가는지, 쓰기 상한(480)에 걸릴 묶음이 있는지를 미리 말한다(리뷰 반영).
// 실패 때 저장된 것은 날짜 앞부분이 아닐 수 있어 "앞 N건"이라고 하지 않는다.
import { MAX_SCHEDULE_BATCH_SIZE } from "@/domain/schedule/scheduleMutation";
import type { ChunkedSavePlan } from "@/domain/schedule/bulkSaveOrder";
import {
  FIRESTORE_FREE_READS_PER_DAY,
  bulkReadsMayExceedQuota,
  formatKoreanTime,
  type TodayReadsResponse,
} from "@/domain/shared/firestoreQuota";

type ChunkedSaveOutline = Pick<ChunkedSavePlan<unknown>, "items" | "grouped" | "overWriteCapChunks">;

/** 쓰기 상한(480)에 걸릴 묶음이 있을 때 — 서버가 그 묶음을 통째로 거부한다(409 `schedule-batch-writes-exceeded`). */
function writeCapWarning(plan: ChunkedSaveOutline): string {
  if (plan.overWriteCapChunks.length === 0) return "";
  const where = plan.items.length <= MAX_SCHEDULE_BATCH_SIZE
    ? "저장할 근무에"
    : `${plan.overWriteCapChunks.slice(0, 3).join("·")}번째 묶음${plan.overWriteCapChunks.length > 3 ? " 등" : ""}에`;
  return `⚠️ ${where} 대상자·지원인력이 많아 한 번에 저장할 수 있는 양을 넘어 거부될 수 있습니다 — 대상자를 30명 이하로 나눠 적용하세요.`;
}

/** 적용 전에 보여줄 안내 — 나눠 저장하게 될 때(150건 초과)와 쓰기 상한에 걸릴 묶음이 있을 때만. 아니면 null. */
export function chunkedSaveNotice(plan: ChunkedSaveOutline): string | null {
  const total = plan.items.length;
  const warning = writeCapWarning(plan);
  if (total <= MAX_SCHEDULE_BATCH_SIZE) return warning || null;
  const rounds = Math.ceil(total / MAX_SCHEDULE_BATCH_SIZE);
  const notice = plan.grouped
    ? `${total}건을 ${MAX_SCHEDULE_BATCH_SIZE}건씩 ${rounds}번에 나눠 저장합니다(대상자별로 모아서). ` +
      "중간에 실패하면 먼저 보낸 대상자의 근무만 저장되고, 다시 누르면 저장되지 않은 근무만 이어서 저장합니다."
    : `${total}건을 ${MAX_SCHEDULE_BATCH_SIZE}건씩 ${rounds}번에 나눠 저장합니다(날짜순으로). ` +
      "중간에 실패하면 먼저 보낸 근무만 저장되고, 다시 누르면 저장되지 않은 근무만 이어서 저장합니다.";
  return warning ? `${notice} ${warning}` : notice;
}

/** 일부 청크만 저장된 뒤 실패했을 때의 안내 — 몇 건이 이미 들어갔는지 먼저 말한다. */
export function partialSaveMessage(saved: number, total: number, reason: string): string {
  return `${total}건 중 먼저 보낸 ${saved}건은 저장됐고 나머지 ${total - saved}건은 저장되지 않았습니다: ${reason}. ` +
    "다시 누르면 저장되지 않은 근무만 이어서 저장합니다.";
}

/**
 * 하루 읽기 한도 안내(설계 D7-05) — 오늘 쓴 읽기 + 이 작업의 서버 읽기 예상이 무료 한도를 넘을 것 같을 때만. 막지 않는다: 오늘 숫자는
 * Cloud Monitoring이라 몇 분 늦고 예상도 근사다. 숫자를 못 받았으면(null·unavailable) 알리지 않는다.
 */
export function readQuotaNotice(today: TodayReadsResponse | null, estimatedReads: number): string | null {
  if (today?.status !== "ok" || !bulkReadsMayExceedQuota(today.reads, estimatedReads)) return null;
  const n = (value: number) => Math.round(value).toLocaleString("ko-KR");
  return `⚠️ 이 작업에 읽기가 약 ${n(estimatedReads)}건 듭니다. 오늘 이미 쓴 ${n(today.reads)}건(몇 분 늦은 숫자)과 합치면 ` +
    `하루 무료 한도 ${n(FIRESTORE_FREE_READS_PER_DAY)}건을 넘을 수 있고, 넘으면 ${formatKoreanTime(today.nextReset)}까지 모든 사람의 화면이 ` +
    "근무를 불러오지 못합니다 — 대상자를 나눠 여러 날에 하세요.";
}
