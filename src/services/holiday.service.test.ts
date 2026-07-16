import { afterEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  getIdToken: vi.fn(async () => "holiday-token"),
}));

vi.mock("@/lib/firebase", () => ({
  auth: { currentUser: { getIdToken: authMock.getIdToken } },
  db: {},
}));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name: string) => ({ name })),
  deleteDoc: vi.fn(),
  doc: vi.fn((_dbOrCollection, collectionName: string, id: string) => ({ collectionName, id })),
  documentId: vi.fn(() => "__name__"),
  getDoc: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  setDoc: vi.fn(),
  where: vi.fn(),
}));

import { fetchAndSaveHolidays } from "./holiday.service";

describe("fetchAndSaveHolidays", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("does not send the holiday API key in query strings", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      void _init;
      if (String(input).startsWith("/api/holidays?")) {
        return {
          ok: true,
          json: async () => [{ date: "2026-01-01", name: "신정" }],
        };
      }
      return {
        ok: true,
        json: async () => ({ success: true }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const count = await fetchAndSaveHolidays(2026);

    // 12개월 응답 12건 + 자동 추가된 근로자의날(5/1) 1건
    expect(count).toBe(13);
    expect(authMock.getIdToken).toHaveBeenCalledOnce();
    const getCalls = fetchMock.mock.calls.filter(([input]) => String(input).startsWith("/api/holidays?"));
    const saveCalls = fetchMock.mock.calls.filter(([input]) => String(input) === "/api/holidays");
    expect(getCalls).toHaveLength(12);
    expect(saveCalls).toHaveLength(1);
    for (const [input, init] of getCalls) {
      expect(String(input)).toMatch(/^\/api\/holidays\?year=2026&month=\d+$/);
      expect(String(input)).not.toContain("apiKey=");
      expect(init).toMatchObject({
        headers: { Authorization: "Bearer holiday-token" },
      });
    }
    expect(saveCalls[0][1]).toMatchObject({
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer holiday-token",
      },
    });
    expect(JSON.parse(String(saveCalls[0][1]?.body))).toEqual({
      items: [
        ...Array.from({ length: 12 }, () => ({ date: "2026-01-01", name: "신정" })),
        { date: "2026-05-01", name: "근로자의날", isManual: true },
      ],
    });
  });
});
