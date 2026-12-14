// tests/scripts/readBudgetMeasure.test.ts
// measure:read-budget 실행의 읽기 가드(종합분석 A7-014)를 가짜 Firestore로 고정한다.
//  - 예전 측정은 돌봄코치 13개월·월 근무·활성 대상자 **문서**를 `--yes` 없이 받았다(1회 ≈7,000~9,000건).
//  - 이제 기본 실행은 count() 집계와 디렉터리 2건만 읽고, 시작 전에 보여준 예상 읽기가 실제 과금과 같아야 한다.
//  - 문서를 받는 `--detail`이나 상한을 넘는 규모는 `--yes` 없이 2단계 전에 멈춘다.
import { describe, expect, it } from "vitest";
import { runReadBudgetMeasurement } from "../../scripts/lib/readBudgetMeasure";
import { MODEL_UPDATED_AT } from "../../scripts/lib/readBudgetModel";

type Filter = [field: string, op: string, value: unknown];

interface FakeOptions {
  workers: number;
  clients: number;
  /** 대상자 1명의 연간 돌봄코치 근무(S2). */
  careCoachAnnual?: number;
}

/** Firestore 과금 규칙대로 센다 — count()는 1,000건당 1(0건이어도 1), 문서는 1건당 1. */
function fakeDb({ workers, clients, careCoachAnnual = 12 }: FakeOptions) {
  const billed = { reads: 0, documentScans: 0, countQueries: 0 };
  const workerIds = Array.from({ length: workers }, (_, index) => `w${index}`);
  const clientIds = Array.from({ length: clients }, (_, index) => `c${index}`);
  const has = (filters: Filter[], field: string) => filters.some(([name]) => name === field);
  const countFor = (collection: string, filters: Filter[]): number => {
    if (collection === "users") {
      const role = filters.find(([name]) => name === "roles")?.[2];
      return role === "worker" ? workers : role === "staff" ? 20 : role === "admin" ? 5 : 3;
    }
    if (collection === "schedules") {
      if (has(filters, "service")) return careCoachAnnual;
      if (has(filters, "workerId")) return 45;
      return 6200;
    }
    if (collection === "clients") return clients;
    if (collection === "todos") return 600;
    if (collection === "houseCoachShifts") return 250;
    if (collection === "patterns") return 120;
    if (collection === "holidays") return 18;
    return 45;
  };
  const query = (collection: string, filters: Filter[]): Record<string, unknown> => ({
    where: (field: string, op: string, value: unknown) => query(collection, [...filters, [field, op, value]]),
    count: () => ({
      get: async () => {
        const count = countFor(collection, filters);
        billed.countQueries += 1;
        billed.reads += Math.max(1, Math.ceil(count / 1000));
        return { data: () => ({ count }) };
      },
    }),
    select: () => ({
      get: async () => {
        billed.documentScans += 1;
        billed.reads += clients;
        const docs = clientIds.map((id, index) => ({
          id,
          get: () => [`s${index % 10}`, workerIds[index % workers]],
        }));
        return { forEach: (callback: (doc: (typeof docs)[number]) => void) => docs.forEach(callback) };
      },
    }),
  });
  const db = {
    collection: (name: string) => ({
      ...query(name, []),
      doc: (id: string) => ({
        get: async () => {
          billed.reads += 1;
          if (name !== "directories") return { data: () => undefined };
          const ids = id === "workers" ? workerIds : clientIds;
          return {
            data: () => ({
              complete: true,
              entries: Object.fromEntries(ids.map((entryId) => [entryId, { name: entryId, roles: id === "workers" ? ["worker"] : undefined }])),
            }),
          };
        },
      }),
    }),
  };
  return { db: db as never, billed };
}

async function run(argv: string[], options: FakeOptions = { workers: 150, clients: 150 }) {
  const { db, billed } = fakeDb(options);
  const lines: string[] = [];
  const outcome = await runReadBudgetMeasurement(db, ["node", "measure", "--year=2026", "--month=11", ...argv], (line) => lines.push(line))
    .then((result) => ({ result, error: null as Error | null }), (error: Error) => ({ result: null, error }));
  return { ...outcome, billed, output: lines.join("\n") };
}

describe("measure:read-budget 읽기 가드", () => {
  it("기본 실행은 문서를 받지 않고(count() + 디렉터리 2건), 시작 전에 보여준 예상이 실제 과금과 같다", async () => {
    const { result, error, billed, output } = await run([]);
    expect(error).toBeNull();
    expect(billed.documentScans).toBe(0);
    expect(result?.plannedReads).toBe(billed.reads);
    // 예전 측정(문서 ≈7,000~9,000건)과 달리 수백 건이다.
    expect(billed.reads).toBeLessThan(600);
    // 예상은 2단계(스파이크 count()) 전에 출력된다.
    expect(output.indexOf("이 측정의 예상 읽기")).toBeLessThan(output.indexOf("동작 1회 스파이크"));
    expect(output).toContain(`모델 갱신 ${MODEL_UPDATED_AT}`);
    expect(output).toContain("JSON_SUMMARY ");
  });

  it("--detail(대상자 문서 수신)은 --yes 없이는 2단계 전에 멈춘다", async () => {
    const { error, billed } = await run(["--detail"]);
    expect(error?.message).toMatch(/--yes/);
    expect(billed.documentScans).toBe(0);
    // 1단계만 — count() 11건(근무 6,200건은 7) + 디렉터리 2건.
    expect(billed.reads).toBe(10 + 7 + 2);
  });

  it("--detail --yes면 담당 분포를 문서로 재고 실측 표시를 붙인다", async () => {
    const { error, billed, output } = await run(["--detail", "--yes"]);
    expect(error).toBeNull();
    expect(billed.documentScans).toBe(1);
    expect(output).toContain("담당 p95 실측");
  });

  it("규모가 커서 count()만으로도 상한(2,500)을 넘으면 --yes 없이 멈춘다", async () => {
    const { error, billed } = await run([], { workers: 1500, clients: 1500 });
    expect(error?.message).toMatch(/--yes/);
    // 대상자·인력별 count()를 하나도 내지 않았다.
    expect(billed.countQueries).toBe(11);
  });

  it("인원·가정 인자를 받아 모델에 넣는다(예전 인자 --sessions 그대로)", async () => {
    const { result, output } = await run(["--admins=5", "--staff=20", "--workers=150", "--sessions=1", "--saves-per-day=10"]);
    expect(result).not.toBeNull();
    expect(output).toContain("--sessions=1");
    expect(output).toContain("--saves-per-day=10");
  });
});

describe("measure:read-budget 종료 코드 — 평균일과 동작 1회 S2·S3만", () => {
  const summaryOf = (output: string) => JSON.parse(output.split("JSON_SUMMARY ")[1].split("\n")[0]) as {
    average: { reads: number };
    gate: { fail: string[]; warn: string[] };
    spikes: { usageRequest: number };
    spikeGate: { warn: string[] };
  };

  it("평균일이 경보선 아래면 0이다 — 현황 이월 1요청(S1, 요청당 2달 ≈12,400)이 하루 10%를 넘어도 안내만", async () => {
    const { result, output } = await run(["--sessions=1"]);
    const summary = summaryOf(output);
    expect(summary.average.reads).toBeLessThan(35_000);
    expect(summary.spikes.usageRequest).toBeGreaterThan(5_000);
    expect(result?.exitCode).toBe(0);
    expect(output).toMatch(/NOTE S1 12400/);
    expect(output).not.toContain("WARN");
  });

  it("평균일이 한도를 넘으면(--staff=80) 1이다", async () => {
    const { result, output } = await run(["--staff=80"]);
    expect(summaryOf(output).gate.fail.some((text) => text.startsWith("reads"))).toBe(true);
    expect(result?.exitCode).toBe(1);
    expect(output).toContain("FAIL 평균일");
  });

  it("목표 규모(기본 인자)의 종료 코드는 평균일 판정 그대로다 — 스파이크 S1이 끼어들지 않는다", async () => {
    const { result, output } = await run([]);
    const summary = summaryOf(output);
    const dayFlagged = summary.gate.fail.length + summary.gate.warn.length > 0;
    expect(summary.spikeGate.warn).toEqual([]);
    expect(result?.exitCode).toBe(dayFlagged ? 1 : 0);
    expect(output).not.toContain("WARN 동작 1회");
  });

  it("저장 1건이 하루 10%를 넘게 읽으면(S2 — 돌봄코치 연간 6,000건) 평균일이 여유로워도 1이다", async () => {
    const { result, output } = await run(["--sessions=1"], { workers: 150, clients: 150, careCoachAnnual: 6000 });
    expect(summaryOf(output).gate.warn).toEqual([]);
    expect(result?.exitCode).toBe(1);
    expect(output).toContain("WARN 동작 1회");
  });
});
