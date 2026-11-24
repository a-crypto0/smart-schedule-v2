// src/server/schedules/scheduleQueryIndexes.test.ts
// 근무 저장 경로 트랜잭션 조회의 **복합 색인 정적 대조**(A3-007) — POST·DELETE /api/schedules와 POST /api/schedules/check.
//
// 에뮬레이터는 색인을 강제하지 않는다(색인이 없어도 조회가 돈다) — 통합 테스트로는 잡히지 않고 운영에서 `FAILED_PRECONDITION`으로 저장
// 자체가 실패한다. 그래서 실제 라우트를 가짜 DB(`scheduleRouteFakeDb.ts`)로 돌려 트랜잭션 안에서 나간 조회의 모양(컬렉션·필드·연산자)을
// 모으고, 모양마다 필요한 복합 색인이 `firestore.indexes.json`에 있는지 본다. 요청은 저장 지문과 같은 시드 고정 무작위 저장 요청
// (`randomSaveRequest` — 겸직 주거코치·돌봄코치 연간·공백 포함)과 가산 형제를 읽는 삭제다.
//
// 이 파일이 쓰는 규칙(이것만 본다): 같음 조건(`==`·`in`)과 범위 조건(`>=`·`<=` …) **하나**를 함께 쓰는 조회는 (같음 필드들 — 순서 무관,
// 범위 필드 오름차순) 복합 색인이 필요하다. 같음 조건만이거나 범위 조건 하나뿐이면 단일 필드 색인으로 돈다. 범위 필드가 둘 이상이거나
// 이 규칙이 모르는 연산자가 나오면 실패한다(가짜 DB에는 `orderBy`가 없어 붙이면 라우트가 던진다) — 규칙을 먼저 넓힌다.
// 보지 않는 것: 브라우저 서비스 조회(`services/*`)·캐시 빌더(`server/cache/*`)·다른 라우트의 조회, 색인이 실제로 배포됐는지
// (운영자 — 색인을 코드보다 먼저, CLAUDE.md "배포 시 주의").
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/server/firebase/admin", async () => (await import("@/server/schedules/scheduleRouteFakeDb")).fakeAdminModule());
vi.mock("@/server/security/rateLimit", () => ({
  consumeMutationRateLimit: async () => {},
  consumeScopedRateLimit: async () => {},
}));

import { DELETE, POST } from "@/server/routes/schedules";
import { POST as CHECK } from "@/server/routes/schedules/check";
import { randomSaveRequest, routeFake, seedSchedule, seedWorld, seeded, type Read } from "@/server/schedules/scheduleRouteFakeDb";

const EQUALITY_OPS = new Set(["==", "in"]);
const RANGE_OPS = new Set([">=", "<=", ">", "<"]);

interface IndexField {
  fieldPath: string;
  order?: "ASCENDING" | "DESCENDING";
  arrayConfig?: string;
}
interface CompositeIndex {
  collectionGroup: string;
  queryScope: string;
  fields: IndexField[];
}

/** 조회 1건의 모양 — 같음 필드(정렬)와 범위 필드. 값은 보지 않는다. */
function shapeOf(read: Extract<Read, { get: string }>) {
  const unknown = read.where.filter(([, op]) => !EQUALITY_OPS.has(op) && !RANGE_OPS.has(op));
  if (unknown.length > 0) throw new Error(`이 대조가 모르는 연산자: ${read.get} ${JSON.stringify(unknown)}`);
  const equality = [...new Set(read.where.filter(([, op]) => EQUALITY_OPS.has(op)).map(([field]) => field))].sort();
  const range = [...new Set(read.where.filter(([, op]) => RANGE_OPS.has(op)).map(([field]) => field))];
  return { collection: read.get, equality, range };
}
type Shape = ReturnType<typeof shapeOf>;

const labelOf = ({ collection, equality, range }: Shape) => `${collection}: ${[...equality, ...range.map((field) => `${field} 범위`)].join(" · ")}`;

/** 필요한 복합 색인이 있는가 — 같음 필드(순서 무관, 오름차순) 다음 범위 필드 오름차순, 필드 수가 정확히 같다. */
function hasIndexFor(shape: Shape, indexes: readonly CompositeIndex[]): boolean {
  const [rangeField] = shape.range;
  return indexes.some((index) => {
    if (index.collectionGroup !== shape.collection || index.queryScope !== "COLLECTION") return false;
    if (index.fields.length !== shape.equality.length + 1) return false;
    const leading = index.fields.slice(0, -1);
    const last = index.fields.at(-1)!;
    return leading.every((field) => field.order === "ASCENDING")
      && [...leading.map((field) => field.fieldPath)].sort().join("|") === shape.equality.join("|")
      && last.fieldPath === rangeField && last.order === "ASCENDING";
  });
}

function readIndexes(): CompositeIndex[] {
  const text = readFileSync(path.join(process.cwd(), "firestore.indexes.json"), "utf8");
  return (JSON.parse(text) as { indexes: CompositeIndex[] }).indexes;
}

async function send(handler: (request: NextRequest) => Promise<Response>, method: "POST" | "DELETE", body: unknown, editor: "admin" | "staff") {
  const response = await handler(new NextRequest("https://example.test/api/schedules", {
    method,
    headers: { Authorization: editor === "staff" ? "Bearer staff-1" : "Bearer admin-1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
  return response.status;
}

/** 저장(무작위 120회)·사전 판정(같은 요청)·삭제(가산 형제를 읽는 것) — 트랜잭션 안 조회의 모양을 처음 나온 순서로. */
async function collectSavePathQueryShapes(): Promise<Map<string, Shape>> {
  const shapes = new Map<string, Shape>();
  const collect = () => {
    for (const read of routeFake.reads) {
      if (!("get" in read)) continue;
      const shape = shapeOf(read);
      shapes.set(labelOf(shape), shape);
    }
  };
  const random = seeded(20261124);
  for (let round = 0; round < 120; round += 1) {
    const { items, editor } = randomSaveRequest(random);
    await send(POST, "POST", { items }, editor);
    collect();
    // 같은 세계로 사전 판정 — 저장이 커밋하지 않는 가짜라 세계가 그대로다(락만 빼고 같은 읽기).
    routeFake.reads.length = 0;
    if (items.length <= 10) await send(CHECK, "POST", { items }, editor);
    collect();
  }
  seedWorld();
  seedSchedule("e1", { clientId: "c1", workerId: "w1", service: "활동지원", date: "2027-01-01", startTime: "09:00", endTime: "17:00" });
  seedSchedule("e2", { clientId: "c2", workerId: "w1", service: "자부담", date: "2027-01-01", startTime: "18:00", endTime: "21:00" });
  expect(await send(DELETE, "DELETE", { ids: ["e1"] }, "admin")).toBe(200);
  collect();
  return shapes;
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-18T00:00:00.000Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

describe("근무 저장 경로의 조회 — firestore.indexes.json 복합 색인 대조", () => {
  it("모든 모양을 만났고(근무자 축·대상자 축·돌봄코치 연간·겸직 주거코치), 모양마다 복합 색인이 있다", async () => {
    const shapes = await collectSavePathQueryShapes();

    // 저장 경로가 새 모양의 조회를 내면 여기서 먼저 드러난다 — 색인을 더하고(코드보다 먼저 배포) 이 목록을 고친다.
    expect([...shapes.keys()].sort()).toEqual([
      "houseCoachShifts: coachId · date 범위",
      "schedules: clientId · date 범위",
      "schedules: clientId · service · date 범위",
      "schedules: workerId · date 범위",
    ]);
    const indexes = readIndexes();
    for (const shape of shapes.values()) {
      expect(shape.range.length, `${labelOf(shape)} — 범위 필드는 하나만`).toBeLessThanOrEqual(1);
      if (shape.range.length === 0 || shape.equality.length === 0) continue;
      expect(hasIndexFor(shape, indexes), `${labelOf(shape)} 복합 색인이 firestore.indexes.json에 없다`).toBe(true);
    }
  });

  it("대조 규칙 자체 — 같음 필드 순서는 보지 않고, 범위 필드는 마지막·오름차순이어야 하며, 필드가 남거나 모자라면 다른 색인이다", () => {
    const shape: Shape = { collection: "schedules", equality: ["clientId", "service"], range: ["date"] };
    const index = (fields: Array<[string, "ASCENDING" | "DESCENDING"]>): CompositeIndex => ({
      collectionGroup: "schedules", queryScope: "COLLECTION", fields: fields.map(([fieldPath, order]) => ({ fieldPath, order })),
    });
    expect(hasIndexFor(shape, [index([["service", "ASCENDING"], ["clientId", "ASCENDING"], ["date", "ASCENDING"]])])).toBe(true);
    expect(hasIndexFor(shape, [index([["clientId", "ASCENDING"], ["date", "ASCENDING"], ["service", "ASCENDING"]])])).toBe(false);
    expect(hasIndexFor(shape, [index([["clientId", "ASCENDING"], ["service", "ASCENDING"], ["date", "DESCENDING"]])])).toBe(false);
    expect(hasIndexFor(shape, [index([["clientId", "ASCENDING"], ["date", "ASCENDING"]])])).toBe(false);
    expect(hasIndexFor(shape, [index([["clientId", "ASCENDING"], ["service", "ASCENDING"], ["date", "ASCENDING"], ["startTime", "ASCENDING"]])]))
      .toBe(false);
    expect(hasIndexFor({ ...shape, collection: "todos" }, [index([["clientId", "ASCENDING"], ["service", "ASCENDING"], ["date", "ASCENDING"]])]))
      .toBe(false);
  });
});
