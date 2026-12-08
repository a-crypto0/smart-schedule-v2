// src/services/directory.service.test.ts
// 파생 요약 재생성 요청 — 요약 둘은 세션에 한 번, 공휴일 색인은 해마다 한 번(설계 D2-03).
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetches = vi.hoisted(() => ({ paths: [] as string[] }));
vi.mock("./api-client", () => ({
  authedFetch: vi.fn(async (path: string) => { fetches.paths.push(path); return new Response("{}"); }),
}));

beforeEach(() => {
  vi.resetModules();
  fetches.paths = [];
});

async function load() {
  return (await import("./directory.service")).requestDerivedDocRebuild;
}

describe("requestDerivedDocRebuild", () => {
  it("요약 재생성은 세션에 한 번만 보낸다", async () => {
    const request = await load();
    request();
    request();
    await vi.waitFor(() => expect(fetches.paths).toEqual(["/api/directories/rebuild"]));
  });

  it("공휴일 색인은 빠진 해를 실어 보내고, 새 해가 빠졌을 때만 다시 보낸다", async () => {
    const request = await load();
    request({ holidayYears: [2026, 2025] });
    request({ holidayYears: [2025] });
    request({ holidayYears: [2018, 2019] });
    await vi.waitFor(() => expect(fetches.paths).toEqual([
      "/api/directories/rebuild?holidayYears=2025,2026",
      "/api/directories/rebuild?holidayYears=2018,2019",
    ]));
  });
});
