// src/server/schedules/scheduleCheckReads.test.ts
// 근무 단건 저장 1회(근무 창·끌기)의 **사전 검증 읽기 계측**(3-4 3-b · B4 P03 · 계획 5.3).
//
// 운영 모양의 센터(`bulkSaveFixture.ts` — 150명, 3월은 다 차 있다)에서 사회복지사가 담당 K명(15·25·40)을 보는 채로 근무 1건을 저장한다.
//  - 사회복지사 검증 조회(예전): rules가 근무자 축을 거부하므로 볼 수 있는 대상자 **전원**의 D−1~D+1을 `clientId in`(10명씩)으로 읽었다
//    (`fetchSchedulesForMutationScope` → `fetchSchedulesByDateRangeForUser` — 조회 모양은 `schedule-queries.service.test.ts`가 고정한다).
//    같은 세계에서 그 쿼리가 과금될 읽기를 센다(`queryBilledReads` — 돌려준 문서 수, 0건이어도 1).
//  - 사회복지사(지금): 판정은 서버 사전 판정(실제 라우트 POST /api/schedules/check — 트랜잭션 과금 읽기 + 밖 3)이고 화면은 읽지 않는다(`staffSave` —
//    근무 창·끌기). 근무 창에서 2인 동시 지원 표시를 붙이거나 뗄 때만 저장할 대상자의 D−1~D+1(대상자 축 1건 — `fetchSaveClientSchedules`, 짝 찾기용)을
//    더 읽는다(`staffPairSave`).
//  - 관리자 검증 조회: 대상자 축 + 근무자 축 D−1~D+1(같은 함수의 무스코프 분기). 관리자에게 사전 판정을 쓰면 얼마인지도 잰다(쓰지 않는 근거).
//  - 서버 저장 트랜잭션: 실제 라우트(POST /api/schedules)를 가짜 DB에 대고 과금 읽기 + 트랜잭션 밖 3(편집자 users · 점검 플래그 · 레이트리밋).
//    3-4 3-b ②부터 저장은 마지막에 대상자-월 캐시 문서 1건을 더 읽는다(write-through — 이 세계에는 캐시가 없어 게이트는 읽지 않는다).
// 표본: 담당 대상자마다 평일·토·일 하루씩, 그 대상자의 주 담당이 06:00~08:00 활동지원 1건을 새로 넣는다(판정 결과는 읽기 수와 무관하다).
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({ consumeMutationRateLimit: async () => {}, consumeScopedRateLimit: async () => {} }));

import { POST } from "@/server/routes/schedules";
import { POST as CHECK } from "@/server/routes/schedules/check";
import { queryBilledReads, routeFake } from "@/server/schedules/scheduleRouteFakeDb";
import { bulkClientId, monthShifts, seedBulkWorld, seedShifts, type BulkWorldKind } from "@/server/schedules/bulkSaveFixture";
import { chunkForInQuery } from "@/domain/shared/inQueryChunk";
import { shiftDate } from "@/domain/shared/dateHelpers";

/** 트랜잭션 밖 읽기 — `requireScheduleEditor`의 users 1 · 점검 플래그 1 · 레이트리밋 버킷 1(가짜 DB는 세지 않는다). */
const OUTSIDE_TRANSACTION_READS = 3;
const CENTER = 150;
/** 표본 날짜 — 2027-03-03(수) · 03-06(토) · 03-07(일). */
const SAMPLE_DATES = ["2027-03-03", "2027-03-06", "2027-03-07"];

interface SaveSample {
  clientId: string;
  workerId: string;
  date: string;
}

/** 센터를 심고 3월을 다 채운 뒤 사회복지사 `staff-1`을 대상자 0..K−1의 담당으로 넣는다. 표본(대상자 × 날짜)을 돌려준다. */
function seedStaffWorld(kind: BulkWorldKind, visible: number): { visibleIds: string[]; samples: SaveSample[] } {
  seedBulkWorld(kind, CENTER);
  const everyone = Array.from({ length: CENTER }, (_, index) => index);
  seedShifts(monthShifts(kind, everyone, CENTER, 2027, 3), "mar-");
  const visibleIds = everyone.slice(0, visible).map(bulkClientId);
  for (const id of visibleIds) {
    const client = routeFake.docs.get(`clients/${id}`)!;
    routeFake.docs.set(`clients/${id}`, { ...client, assignedStaffIds: [...(client.assignedStaffIds as string[]), "staff-1"] });
  }
  const samples = visibleIds.flatMap((clientId) => {
    const own = [...routeFake.docs.values()].find((data) => data.clientId === clientId && data.service === "활동지원");
    return SAMPLE_DATES.map((date) => ({ clientId, workerId: String(own?.workerId), date }));
  });
  return { visibleIds, samples };
}

const around = (date: string) => [["date", ">=", shiftDate(date, -1)], ["date", "<=", shiftDate(date, 1)]] as [string, string, unknown][];

/** 사회복지사 검증 조회(예전) — 볼 수 있는 대상자 전원 × D±1, `in` 10명씩. */
function staffWideValidationReads(visibleIds: string[], sample: SaveSample): number {
  return chunkForInQuery(visibleIds)
    .reduce((sum, chunk) => sum + queryBilledReads("schedules", [["clientId", "in", chunk], ...around(sample.date)]), 0);
}

/** 관리자 검증 조회 — 대상자 축 1 + 근무자 축 1(공백이면 없음). */
function adminAxisValidationReads(sample: SaveSample): number {
  return queryBilledReads("schedules", [["clientId", "in", [sample.clientId]], ...around(sample.date)])
    + queryBilledReads("schedules", [["workerId", "in", [sample.workerId]], ...around(sample.date)]);
}

/** 사회복지사 근무 창이 2인 표시를 붙이거나 뗄 때 사전 판정 앞에 읽는 것 — 저장할 대상자의 D±1(대상자 축 1건). */
function staffClientAxisReads(sample: SaveSample): number {
  return queryBilledReads("schedules", [["clientId", "in", [sample.clientId]], ...around(sample.date)]);
}

function shiftOf(sample: SaveSample) {
  return { ...sample, service: "활동지원", startTime: "06:00", endTime: "08:00", note: "" };
}

/** 실제 라우트로 1건 — 트랜잭션 과금 읽기 + 밖 3. 저장은 커밋을 문서에 반영하지 않는다(다음 표본이 같은 세계를 보게). */
async function routeReads(handler: typeof POST, path: string, sample: SaveSample, editor = "staff-1"): Promise<number> {
  routeFake.billedReads = 0;
  routeFake.committed.length = 0;
  routeFake.applyCommits = false;
  const response = await handler(new NextRequest(`https://example.test${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${editor}`, "Content-Type": "application/json" },
    body: JSON.stringify({ items: [shiftOf(sample)] }),
  }));
  await response.json();
  return routeFake.billedReads + OUTSIDE_TRANSACTION_READS;
}

function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { mean: Math.round(mean * 10) / 10, p95: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)], max: sorted.at(-1)! };
}

async function measure(kind: BulkWorldKind, visible: number) {
  const { visibleIds, samples } = seedStaffWorld(kind, visible);
  const staffValidation: number[] = [];
  const staffSave: number[] = [];
  const staffPairSave: number[] = [];
  const adminValidation: number[] = [];
  const adminCheck: number[] = [];
  const server: number[] = [];
  for (const sample of samples) {
    const check = await routeReads(CHECK as typeof POST, "/api/schedules/check", sample);
    staffValidation.push(staffWideValidationReads(visibleIds, sample));
    staffSave.push(check);
    staffPairSave.push(staffClientAxisReads(sample) + check);
    adminValidation.push(adminAxisValidationReads(sample));
    adminCheck.push(await routeReads(CHECK as typeof POST, "/api/schedules/check", sample, "admin-1"));
    server.push(await routeReads(POST, "/api/schedules", sample));
  }
  return {
    samples: samples.length,
    before: { staffValidation: summarize(staffValidation) },
    after: { staffSave: summarize(staffSave), staffPairSave: summarize(staffPairSave) },
    admin: { validation: summarize(adminValidation), ifServerCheck: summarize(adminCheck) },
    serverSave: summarize(server),
  };
}

describe("근무 단건 저장 — 사전 검증 읽기(예전 → 지금)", () => {
  it("전담 인력 센터(sparse) — 사회복지사 담당 15·25·40명", async () => {
    expect({
      v15: await measure("sparse", 15),
      v25: await measure("sparse", 25),
      v40: await measure("sparse", 40),
    }).toMatchInlineSnapshot(`
      {
        "v15": {
          "admin": {
            "ifServerCheck": {
              "max": 26,
              "mean": 17.2,
              "p95": 22,
            },
            "validation": {
              "max": 13,
              "mean": 5.5,
              "p95": 10,
            },
          },
          "after": {
            "staffPairSave": {
              "max": 34,
              "mean": 20.1,
              "p95": 28,
            },
            "staffSave": {
              "max": 26,
              "mean": 17.2,
              "p95": 22,
            },
          },
          "before": {
            "staffValidation": {
              "max": 63,
              "mean": 43,
              "p95": 63,
            },
          },
          "samples": 45,
          "serverSave": {
            "max": 28,
            "mean": 19.2,
            "p95": 24,
          },
        },
        "v25": {
          "admin": {
            "ifServerCheck": {
              "max": 26,
              "mean": 17.4,
              "p95": 22,
            },
            "validation": {
              "max": 13,
              "mean": 5.6,
              "p95": 10,
            },
          },
          "after": {
            "staffPairSave": {
              "max": 34,
              "mean": 20.3,
              "p95": 28,
            },
            "staffSave": {
              "max": 26,
              "mean": 17.4,
              "p95": 22,
            },
          },
          "before": {
            "staffValidation": {
              "max": 108,
              "mean": 73.3,
              "p95": 108,
            },
          },
          "samples": 75,
          "serverSave": {
            "max": 28,
            "mean": 19.4,
            "p95": 24,
          },
        },
        "v40": {
          "admin": {
            "ifServerCheck": {
              "max": 26,
              "mean": 17.4,
              "p95": 22,
            },
            "validation": {
              "max": 13,
              "mean": 5.6,
              "p95": 10,
            },
          },
          "after": {
            "staffPairSave": {
              "max": 34,
              "mean": 20.3,
              "p95": 28,
            },
            "staffSave": {
              "max": 26,
              "mean": 17.4,
              "p95": 22,
            },
          },
          "before": {
            "staffValidation": {
              "max": 170,
              "mean": 116.7,
              "p95": 170,
            },
          },
          "samples": 120,
          "serverSave": {
            "max": 28,
            "mean": 19.4,
            "p95": 24,
          },
        },
      }
    `);
  }, 60_000);

  it("같은 날 두 대상자를 잇는 인력(shared) — 대상자당 하루 근무가 더 많다", async () => {
    expect({
      v15: await measure("shared", 15),
      v40: await measure("shared", 40),
    }).toMatchInlineSnapshot(`
      {
        "v15": {
          "admin": {
            "ifServerCheck": {
              "max": 28,
              "mean": 21.3,
              "p95": 27,
            },
            "validation": {
              "max": 13,
              "mean": 7.2,
              "p95": 12,
            },
          },
          "after": {
            "staffPairSave": {
              "max": 36,
              "mean": 25.9,
              "p95": 34,
            },
            "staffSave": {
              "max": 28,
              "mean": 21.3,
              "p95": 27,
            },
          },
          "before": {
            "staffValidation": {
              "max": 89,
              "mean": 69,
              "p95": 89,
            },
          },
          "samples": 45,
          "serverSave": {
            "max": 30,
            "mean": 23.3,
            "p95": 29,
          },
        },
        "v40": {
          "admin": {
            "ifServerCheck": {
              "max": 28,
              "mean": 21.3,
              "p95": 27,
            },
            "validation": {
              "max": 13,
              "mean": 7.3,
              "p95": 12,
            },
          },
          "after": {
            "staffPairSave": {
              "max": 36,
              "mean": 25.9,
              "p95": 34,
            },
            "staffSave": {
              "max": 28,
              "mean": 21.3,
              "p95": 27,
            },
          },
          "before": {
            "staffValidation": {
              "max": 238,
              "mean": 184.7,
              "p95": 238,
            },
          },
          "samples": 120,
          "serverSave": {
            "max": 30,
            "mean": 23.3,
            "p95": 29,
          },
        },
      }
    `);
  }, 60_000);

  it("상한 — 사회복지사 사전 검증은 담당 수와 무관하게 저장 1건의 서버 읽기 이내(2인 표시는 + 대상자 축 1건), 예전보다 적다", async () => {
    for (const [kind, visible] of [["sparse", 15], ["sparse", 40], ["shared", 40]] as const) {
      const measured = await measure(kind, visible);
      const label = `${kind} ${visible}명`;
      // 사전 판정 = 저장 트랜잭션 − 락(새 근무 1건이면 날짜 락 1).
      expect(measured.after.staffSave.max, label).toBeLessThan(measured.serverSave.max);
      expect(measured.after.staffPairSave.max, label).toBeLessThanOrEqual(40);
      expect(measured.after.staffPairSave.mean, label).toBeLessThan(measured.before.staffValidation.mean);
    }
  }, 60_000);
});
