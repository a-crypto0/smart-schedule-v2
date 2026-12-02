// src/server/schedules/scheduleTransaction.test.ts
import { describe, expect, it } from "vitest";
import {
  asRetryableClosedTransaction,
  collectScheduleLockIds,
  readConcurrently,
  retryClosedTransaction,
} from "@/server/schedules/scheduleTransaction";

describe("collectScheduleLockIds — 근무 변경을 직렬화하는 락 id", () => {
  it("근무가 차지하는 날짜마다 날짜 락을 건다(자정 넘김이면 익일까지, 중복 제거)", () => {
    expect(collectScheduleLockIds([
      { date: "2026-06-10", service: "활동지원", clientId: "c1" },
      { date: "2026-06-10", isOvernightEnd: true, service: "자부담", clientId: "c2" },
    ])).toEqual(["date-2026-06-10", "date-2026-06-11"]);
  });

  it("돌봄코치는 (귀속 연도·대상자) 연간 락을 더한다 — 연말 자정 넘김은 두 해 모두", () => {
    expect(collectScheduleLockIds([
      { date: "2026-12-31", isOvernightEnd: true, service: "돌봄코치", clientId: "c1" },
    ])).toEqual(["date-2026-12-31", "date-2027-01-01", "annual-2026-c1", "annual-2027-c1"]);
  });

  it("돌봄코치가 아니면 연간 락이 없다", () => {
    expect(collectScheduleLockIds([
      { date: "2026-12-31", isOvernightEnd: true, service: "활동지원", clientId: "c1" },
    ])).toEqual(["date-2026-12-31", "date-2027-01-01"]);
    expect(collectScheduleLockIds([])).toEqual([]);
  });
});

/** ms 뒤에 값으로(또는 오류로) 끝나는 읽기 — 끝난 순서를 `log`에 남긴다. */
function settleAfter<T>(ms: number, log: string[], name: string, outcome: { value: T } | { error: Error }): Promise<T> {
  return new Promise<T>((resolve, reject) => setTimeout(() => {
    log.push(name);
    if ("error" in outcome) reject(outcome.error);
    else resolve(outcome.value);
  }, ms));
}

// 3-4 3-c(P14) — 트랜잭션의 서로 기대지 않는 읽기를 함께 보내는 도우미. SDK는 트랜잭션 함수가 던진 오류로 재시도를 정하고,
// 함수가 끝나면(던지면) 롤백하므로 (1) 던지는 오류가 도착 순서에 달리면 안 되고 (2) 읽기가 남은 채로 끝나면 안 된다.
describe("readConcurrently — 함께 보낸 트랜잭션 읽기", () => {
  it("결과는 넘긴 순서 그대로다(끝난 순서와 무관)", async () => {
    const log: string[] = [];
    const result = await readConcurrently([
      settleAfter(20, log, "느린 앞", { value: "a" }),
      settleAfter(1, log, "빠른 뒤", { value: 2 }),
    ] as const);

    expect(result).toEqual(["a", 2]);
    expect(log).toEqual(["빠른 뒤", "느린 앞"]);
  });

  it("뒤의 읽기가 먼저 실패해도 넘긴 순서의 첫 실패를 — 모든 읽기가 끝난 뒤에 던진다", async () => {
    const log: string[] = [];
    const first = new Error("앞 읽기 실패");

    await expect(readConcurrently([
      settleAfter(20, log, "늦게 실패하는 앞", { error: first }),
      settleAfter(1, log, "바로 실패하는 뒤", { error: new Error("10 ABORTED") }),
      settleAfter(40, log, "가장 늦게 끝나는 성공", { value: 1 }),
    ])).rejects.toBe(first);
    expect(log).toEqual(["바로 실패하는 뒤", "늦게 실패하는 앞", "가장 늦게 끝나는 성공"]);
  });

  it("앞이 성공하면 뒤의 실패를 던진다 · 빈 목록은 빈 결과", async () => {
    const later = new Error("뒤 읽기 실패");
    await expect(readConcurrently([Promise.resolve(1), Promise.reject(later)])).rejects.toBe(later);
    await expect(readConcurrently([])).resolves.toEqual([]);
  });
});

describe("retryClosedTransaction — 에뮬레이터가 닫은 트랜잭션은 SDK가 다시 돌게", () => {
  const closed = () => Object.assign(new Error("3 INVALID_ARGUMENT: Transaction is invalid or closed."), {
    code: 3,
    details: "Transaction is invalid or closed.",
  });

  it("닫힌 트랜잭션 오류만 ABORTED(10)로 바꾸고 원래 오류를 cause에 둔다", () => {
    const original = closed();
    const converted = asRetryableClosedTransaction(original) as Error & { code: number };
    expect(converted).not.toBe(original);
    expect(converted.code).toBe(10);
    expect(converted.message).toBe("10 ABORTED: 3 INVALID_ARGUMENT: Transaction is invalid or closed.");
    expect(converted.cause).toBe(original);
  });

  it("다른 INVALID_ARGUMENT·다른 코드·코드 없는 오류·오류 아닌 값은 그대로 둔다", () => {
    const otherInvalid = Object.assign(new Error("3 INVALID_ARGUMENT: Cannot have inequality filters on multiple properties"), { code: 3 });
    const notFound = Object.assign(new Error("5 NOT_FOUND: no entity"), { code: 5 });
    const plain = new Error("schedule-not-found");
    for (const error of [otherInvalid, notFound, plain, "Transaction is invalid or closed", undefined]) {
      expect(asRetryableClosedTransaction(error)).toBe(error);
    }
  });

  it("감싼 함수의 결과는 그대로, 실패는 바꾼 오류로 던진다", async () => {
    await expect(retryClosedTransaction(async (n: number) => n + 1)(1)).resolves.toBe(2);
    await expect(retryClosedTransaction(async () => { throw closed(); })(undefined)).rejects.toMatchObject({ code: 10 });
    const business = new Error("schedule-not-found");
    await expect(retryClosedTransaction(async () => { throw business; })(undefined)).rejects.toBe(business);
  });
});
