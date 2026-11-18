// src/server/schedules/scheduleMutationGolden.test.ts
// 근무 저장 입구 검사의 지문(golden) — 시드 고정 무작위 입력에 대한 결과 전체를 해시로 고정한다.
//
// B1 2-D(B1-004)에서 `domain/schedule/scheduleMutation.ts`의 서버 전용 부분(배치·기간·쓰기 상한 검사, 락 id,
// 레이트리밋 창, 오류 코드 → HTTP 상태)을 `server/`로 옮기기 **전에** 이 해시를 쟀다 — 옮긴 뒤에도 같은 값이어야 한다.
// 규칙을 의도해서 바꾸면 읽을 수 있는 단위 테스트로 먼저 고정하고, 실패 메시지에 나온 새 지문으로 바꾼다.
import { describe, expect, it } from "vitest";
import {
  isConsistentTimeRange,
  isValidDateString,
  isValidTimeString,
} from "@/domain/schedule/scheduleMutation";
import { getScheduleMutationErrorStatus } from "@/server/http/scheduleMutationErrorStatus";
import {
  assertScheduleBatchDateSpan,
  assertScheduleBatchSize,
  assertScheduleTransactionWrites,
} from "@/server/schedules/scheduleRequestGuards";
// 대상자 활성 판정은 3-2에서 항목 판정의 정본(scheduleWriteCheck)으로 옮겼다 — 같은 함수라 지문이 그대로다.
import { isSchedulableClient } from "@/domain/schedule/scheduleWriteCheck";
import { collectScheduleLockIds } from "@/server/schedules/scheduleTransaction";
import { consumeScheduleMutationRateLimit } from "@/server/security/rateLimit";
import type { Client } from "@/types";

/** 시드 고정 난수(mulberry32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** JSON 길이 + FNV-1a 32비트. */
function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash.toString(16).padStart(8, "0")}`;
}

/** 던지면 메시지를, 아니면 반환값을 기록한다. */
function outcome<T>(run: () => T): T | { thrown: string } {
  try {
    return run();
  } catch (error) {
    return { thrown: error instanceof Error ? error.message : String(error) };
  }
}

const pick = <T,>(random: () => number, items: readonly T[]): T => items[Math.floor(random() * items.length)];
const DATES = ["2026-01-01", "2026-02-28", "2026-03-01", "2026-06-15", "2026-07-31", "2026-12-31", "2027-01-01", "2027-02-14"];
const SERVICES = ["활동지원", "돌봄코치", "자부담", "데이케어"];

describe("근무 저장 입구 검사 지문 — 서버로 옮기기 전후 같은 결과(B1 2-D)", () => {
  it("오류 코드 → HTTP 상태", () => {
    const codes = [
      "missing-token", "invalid-token", "editor-required", "active-user-required", "must-change-password",
      "unassigned-client", "schedule-rate-limit-exceeded", "rate-limit-exceeded", "invalid-schedule-input",
      "invalid-json", "client-not-found", "worker-not-found", "schedule-batch-writes-exceeded",
      "daily-limit-exceeded", "schedule-overlap", "inactive-client", "pair-support-capacity-exceeded",
      "maintenance", "request-too-large", "admin-required", "Internal server error", "",
    ];
    // 3-1 A3-024에서 의도해 바꿨다(공용 매핑 위임): request-too-large 500 → 413, admin-required 500 → 403,
    // rate-limit-exceeded 409 → 429 — 읽을 수 있는 표는 `server/http/scheduleMutationErrorStatus.test.ts`. 이전 지문 584:2e481ba0.
    expect(fingerprint(codes.map((code) => [code, getScheduleMutationErrorStatus(code)]))).toBe("584:9cd5161b");
  });

  it("배치 크기·기간·쓰기 상한·대상자 활성", () => {
    const random = seeded(31);
    const sizes = Array.from({ length: 160 }, (_, index) => index - 3)
      .map((size) => outcome(() => assertScheduleBatchSize(size) ?? "ok"));
    const writes = [0, 1, 479, 480, 481, 1000].map((count) => outcome(() => assertScheduleTransactionWrites(count) ?? "ok"));
    const spans = Array.from({ length: 200 }, () => {
      const items = Array.from({ length: Math.floor(random() * 5) }, () => ({
        date: `2026-${String(1 + Math.floor(random() * 3)).padStart(2, "0")}-${String(1 + Math.floor(random() * 28)).padStart(2, "0")}`,
        isOvernightEnd: random() < 0.3,
      }));
      return outcome(() => assertScheduleBatchDateSpan(items) ?? "ok");
    });
    const base: Client = { id: "c1", name: "대상자", assignedStaffIds: [], isActive: true, createdAt: "2026-01-01T00:00:00.000Z" };
    const clients = [base, { ...base, isActive: false }, { ...base, isActive: undefined as unknown as boolean }, undefined]
      .map((client) => isSchedulableClient(client));
    expect(fingerprint({ sizes, writes, spans, clients })).toBe("4243:b284dce8");
  });

  it("락 id(날짜·자정 넘김 익일·돌봄코치 연간)", () => {
    const random = seeded(47);
    const rows = Array.from({ length: 150 }, () => {
      const schedules = Array.from({ length: Math.floor(random() * 5) }, () => ({
        date: pick(random, DATES),
        isOvernightEnd: random() < 0.4,
        service: pick(random, SERVICES),
        clientId: pick(random, ["c1", "c2"]),
      }));
      return collectScheduleLockIds(schedules);
    });
    expect(fingerprint(rows)).toBe("8143:dda73076");
  });

  it("레이트리밋 창(기본 60초/30회와 옵션)", () => {
    const random = seeded(59);
    const rows = Array.from({ length: 300 }, () => {
      const startMs = Date.parse("2026-06-05T03:00:00.000Z");
      const state = random() < 0.15 ? undefined : {
        windowStartAt: random() < 0.1 ? 42 : new Date(startMs).toISOString(),
        attempts: random() < 0.1 ? "x" : Math.floor(random() * 35),
      };
      const now = random() < 0.05 ? "not-a-date" : new Date(startMs + Math.floor(random() * 120_000)).toISOString();
      const options = random() < 0.5 ? undefined : { maxAttempts: 1 + Math.floor(random() * 5), windowMs: 1000 * Math.floor(1 + random() * 90) };
      return outcome(() => consumeScheduleMutationRateLimit(state, now, options));
    });
    expect(fingerprint(rows)).toBe("16482:66deb67a");
  });

  it("날짜·시각 형식과 시간 방향(도메인에 남는 공용 검사)", () => {
    const random = seeded(61);
    const rows = Array.from({ length: 300 }, () => {
      const date = `${2025 + Math.floor(random() * 3)}-${String(Math.floor(random() * 14)).padStart(2, "0")}-${String(Math.floor(random() * 33)).padStart(2, "0")}`;
      const start = `${String(Math.floor(random() * 26)).padStart(2, "0")}:${String(Math.floor(random() * 62)).padStart(2, "0")}`;
      const end = `${String(Math.floor(random() * 26)).padStart(2, "0")}:${String(Math.floor(random() * 62)).padStart(2, "0")}`;
      return [isValidDateString(date), isValidTimeString(start), isConsistentTimeRange(start, end, random() < 0.5)];
    });
    expect(fingerprint(rows)).toBe("5323:a64dc19d");
  });
});
