// tests/integration/closedTransactionRetry.emulator.test.ts
// 에뮬레이터가 경합으로 닫은 트랜잭션(`3 INVALID_ARGUMENT: Transaction is invalid or closed.`)을 **실제 SDK 재시도 루프**가 어떻게 다루는지 본다.
//
// 같은 근무를 동시에 두 번 지우는 통합 테스트(`scheduleSaveBranches.route.test.ts`)가 CI에서 가끔 500으로 진 원인이다 — SDK
// (`@google-cloud/firestore`의 `isRetryableTransactionError`)는 INVALID_ARGUMENT 중 운영 문구 `transaction has expired`만 다시 돌고 에뮬레이터 문구는
// 돌지 않는다. 경합을 정해진 순서로 일으킬 수 없어, 그 오류를 트랜잭션 함수가 던지게 해 SDK 루프만 실제로 돌린다.
//
// 실행: npm run test:integration (firebase emulators:exec가 FIRESTORE_EMULATOR_HOST를 세팅).
import { describe, expect, it } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { retryClosedTransaction } from "@/server/schedules/scheduleTransaction";
import { normalizeScheduleMutationError } from "@/server/http/scheduleMutationErrorStatus";

const APP_NAME = "closed-transaction-retry";
const app = getApps().find((candidate) => candidate.name === APP_NAME)
  ?? initializeApp({ projectId: "closed-transaction-retry-integration" }, APP_NAME);
const db: Firestore = getFirestore(app);

const closedTransaction = () => Object.assign(new Error("3 INVALID_ARGUMENT: Transaction is invalid or closed."), {
  code: 3,
  details: "Transaction is invalid or closed.",
});

describe("에뮬레이터가 닫은 트랜잭션 — 실제 SDK 재시도", () => {
  it("감싸지 않으면 SDK가 다시 돌지 않는다(원인 — 그대로 500이 됐다)", async () => {
    let attempts = 0;
    const run = db.runTransaction(async (transaction) => {
      attempts += 1;
      await transaction.get(db.collection("probe").doc("a"));
      throw closedTransaction();
    });
    await expect(run).rejects.toMatchObject({ code: 3 });
    expect(attempts).toBe(1);
  });

  it("감싸면 SDK가 다시 돌고, 다음 시도가 성공하면 그 결과를 돌려준다", async () => {
    let attempts = 0;
    const result = await db.runTransaction(retryClosedTransaction(async (transaction) => {
      attempts += 1;
      await transaction.get(db.collection("probe").doc("b"));
      if (attempts === 1) throw closedTransaction();
      return "ok";
    }));
    expect(result).toBe("ok");
    expect(attempts).toBe(2);
  });

  it("재시도를 다 쓰면 ABORTED로 끝나고 라우트는 schedule-busy(409)로 바꾼다", async () => {
    let attempts = 0;
    const run = db.runTransaction(retryClosedTransaction(async (transaction) => {
      attempts += 1;
      await transaction.get(db.collection("probe").doc("c"));
      throw closedTransaction();
    }), { maxAttempts: 2 });
    const error = await run.catch((caught: unknown) => caught);
    expect(attempts).toBe(2);
    expect(error).toMatchObject({ code: 10 });
    expect((normalizeScheduleMutationError(error) as Error).message).toBe("schedule-busy");
  });
});
