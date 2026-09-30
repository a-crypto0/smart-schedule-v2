import { describe, expect, it } from "vitest";
import {
  DATA_RESET_CONFIRM_TEXT,
  DATA_RESET_STALE_AFTER_MS,
  RESET_COLLECTIONS,
  RESET_COLLECTION_LABELS,
  chunkDocumentIds,
  MAX_DATA_RESET_DELETES_PER_BATCH,
  isDataResetLockActive,
} from "@/domain/admin/dataReset";

describe("data reset helpers", () => {
  it("includes operational collections but preserves users and settings", () => {
    expect(RESET_COLLECTIONS).toEqual([
      "schedules",
      "scheduleVersions",
      "todos",
      "houseCoachShifts",
      "clients",
      "patterns",
      "holidays",
      "holidayIndex",
      "unitPrices",
      "staffAttendance",
      "scheduleMutationLocks",
      "scheduleMutationRateLimits",
      "reportCaches",
      "reportSources",
      "directories",
      "scheduleScenarios",
      "workerAvailability",
    ]);
    expect(RESET_COLLECTIONS).not.toContain("users");
    expect(RESET_COLLECTIONS).not.toContain("settings");
  });

  it("clears the derived client directory — otherwise coach search keeps the old roster forever", () => {
    // `directories/clients`에는 센터 전 대상자의 이름·팀이 들어 있다. 초기화가 이걸 남기면
    // `complete: true` 표시도 함께 남고, 자가 치유는 그 표시가 **없을 때만** 발동하므로
    // 재생성이 영원히 일어나지 않는다 → 주거코치 검색에 초기화 전 명단이 계속 나온다.
    // 게다가 증분 갱신이 merge라 새 대상자가 옛 문서에 덧씌워져 유령 항목이 늙지도 않는다.
    //
    // 지워도 안전하다: 읽는 쪽은 표시가 없으면 원본(clients)으로 폴백하고, 첫 검색이
    // 빈 clients에서 재생성해 올바른 빈 결과를 만든다.
    expect(RESET_COLLECTIONS).toContain("directories");
  });

  it("clears 시나리오 스냅샷과 근무 불가 — 지워진 대상자를 가리키는 운영 데이터다", () => {
    // scheduleScenarios: 문서 안에 근무 스냅샷(대상자명·인력명·시각)이 통째로 들어 있어,
    // 남으면 데이터가 없다는 센터에서 옛 대상자 정보가 그대로 보인다.
    // workerAvailability: 인력 계정은 보존되므로 참조가 깨지진 않지만, 옛 근무 불가가
    // 새 근무표 작성을 조용히 막는다. 같은 성격인 staffAttendance는 이미 초기화 대상이다.
    expect(RESET_COLLECTIONS).toContain("scheduleScenarios");
    expect(RESET_COLLECTIONS).toContain("workerAvailability");
  });

  it("labels every reset collection so the UI list cannot drift from reality", () => {
    RESET_COLLECTIONS.forEach((col) => {
      expect(RESET_COLLECTION_LABELS[col]).toBeTruthy();
    });
    expect(RESET_COLLECTION_LABELS.staffAttendance).toContain("근태");
  });

  it("uses a non-empty confirmation phrase", () => {
    expect(DATA_RESET_CONFIRM_TEXT.length).toBeGreaterThan(0);
  });

  it("chunks document ids into Firestore batch-sized pages", () => {
    const size = MAX_DATA_RESET_DELETES_PER_BATCH;
    const ids = Array.from({ length: size + 1 }, (_, index) => `doc-${index}`);

    const chunks = chunkDocumentIds(ids);

    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(size);
    expect(chunks[1]).toEqual([`doc-${size}`]);
  });

  it("최근 실행 잠금만 활성 상태로 판단해 중단 작업을 재개할 수 있게 한다", () => {
    const now = Date.parse("2026-07-15T10:00:00.000Z");
    expect(isDataResetLockActive({ status: "running", updatedAt: "2026-07-15T09:59:00.000Z" }, now)).toBe(true);
    expect(isDataResetLockActive({
      status: "running",
      updatedAt: new Date(now - DATA_RESET_STALE_AFTER_MS - 1).toISOString(),
    }, now)).toBe(false);
    expect(isDataResetLockActive({ status: "failed", updatedAt: "2026-07-15T09:59:00.000Z" }, now)).toBe(false);
  });
});

describe("chunkDocumentIds — Firestore 배치 상한", () => {
  it("한 청크가 499건을 넘지 않는다 (카운터 update 1건 자리 확보)", () => {
    // 호출부가 청크마다 batch.update로 진행상황을 1건 더 쓴다. 500이면 커밋이 항상 실패해
    // 문서 500건 이상인 컬렉션의 초기화가 부분 삭제 후 failed로 끝났다.
    const ids = Array.from({ length: 1200 }, (_, index) => `doc-${index}`);
    const chunks = chunkDocumentIds(ids);
    expect(Math.max(...chunks.map((chunk) => chunk.length + 1))).toBeLessThanOrEqual(500);
    expect(chunks.flat()).toHaveLength(1200);
  });
});
