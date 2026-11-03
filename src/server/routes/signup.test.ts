// src/server/routes/signup.test.ts
// 무인증 가입의 비용 상한(B5-002) — 위조 XFF로 IP 버킷을 못 늘리고, 일일 상한에 걸린 요청은 읽기 1건만,
// 대기 상한에 걸린 요청은 일일 시도 1건만 남긴다. 레이트리밋은 실제 헬퍼를 메모리 Firestore에 돌린다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  let autoId = 0;
  const ref = (collection: string, id: string) => ({ id, path: `${collection}/${id}` });
  const db = {
    collection: (name: string) => ({
      doc: (id?: string) => {
        const target = ref(name, id ?? `auto-${(autoId += 1)}`);
        return { ...target, delete: async () => { store.delete(target.path); } };
      },
      where: (field: string, op: string, value: unknown) => ({
        count: () => ({
          get: async () => {
            mocks.countQueries.push({ collection: name, field, op, value });
            const count = [...store].filter(([path, data]) => path.startsWith(`${name}/`) && op === "==" && data[field] === value).length;
            return { data: () => ({ count }) };
          },
        }),
      }),
    }),
    runTransaction: async (fn: (transaction: unknown) => Promise<void>) => fn({
      get: async (target: { path: string }) => ({ data: () => store.get(target.path) }),
      set: (target: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => {
        store.set(target.path, options?.merge ? { ...store.get(target.path), ...data } : { ...data });
      },
    }),
    batch: () => {
      const writes: Array<[string, Record<string, unknown>]> = [];
      return {
        set: (target: { path: string }, data: Record<string, unknown>) => { writes.push([target.path, data]); },
        commit: async () => { for (const [path, data] of writes) store.set(path, data); },
      };
    },
  };
  const mocks = {
    store,
    db,
    countQueries: [] as Array<Record<string, unknown>>,
    createUser: vi.fn(),
    deleteUser: vi.fn(),
  };
  return mocks;
});

vi.mock("@/server/firebase/admin", () => ({
  getAdminDb: () => mocks.db,
  getAdminAuth: () => ({ createUser: mocks.createUser, deleteUser: mocks.deleteUser }),
}));

import { POST } from "./signup";

const PLATFORM_IP = "203.0.113.7";
const BUCKETS = "scheduleMutationRateLimits";

function request(loginId: string, headers: Record<string, string> = { "x-vercel-forwarded-for": PLATFORM_IP }) {
  return new NextRequest("https://example.test/api/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ loginId, password: "secret12", name: "홍길동" }),
  });
}

function docsIn(collection: string) {
  return [...mocks.store].filter(([path]) => path.startsWith(`${collection}/`));
}

function seedPendingUsers(count: number) {
  for (let n = 0; n < count; n += 1) {
    mocks.store.set(`users/pending-${n}`, { uid: `pending-${n}`, approvalStatus: "pending", isActive: false });
  }
}

beforeEach(() => {
  mocks.store.clear();
  mocks.countQueries.length = 0;
  mocks.createUser.mockReset();
  mocks.deleteUser.mockReset();
  let uid = 0;
  mocks.createUser.mockImplementation(async () => ({ uid: `new-${(uid += 1)}` }));
});

describe("POST /api/signup", () => {
  it("정상 신청은 비활성 계정과 승인 대기 문서를 만들고, 버킷에 TTL용 expireAt을 남긴다", async () => {
    const response = await POST(request("newbie1"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(mocks.createUser).toHaveBeenCalledWith(expect.objectContaining({ email: "newbie1@center.local", disabled: true }));
    expect(mocks.store.get("users/new-1")).toMatchObject({ loginId: "newbie1", approvalStatus: "pending", isActive: false, roles: ["worker"] });
    expect(docsIn("auditLogs")).toHaveLength(1);
    expect(mocks.countQueries).toEqual([{ collection: "users", field: "approvalStatus", op: "==", value: "pending" }]);

    const bucketIds = docsIn(BUCKETS).map(([path]) => path.slice(BUCKETS.length + 1)).sort();
    expect(bucketIds).toEqual(["signup-daily-all", "signup-global-all", "signup-ip-203.0.113.7"]);
    for (const [, bucket] of docsIn(BUCKETS)) {
      // 가장 긴 창(일일 24시간)보다 늦게 지워져야 진행 중인 창이 사라지지 않는다.
      expect(bucket.expireAt).toBeInstanceOf(Date);
      expect((bucket.expireAt as Date).getTime()).toBeGreaterThan(Date.now() + 24 * 60 * 60 * 1000);
    }
  });

  it("X-Forwarded-For를 요청마다 바꿔도 플랫폼 IP가 같으면 같은 버킷이라 6번째는 429다", async () => {
    for (let n = 1; n <= 5; n += 1) {
      const response = await POST(request(`spoof${n}`, {
        "x-forwarded-for": `198.51.100.${n}`,
        "x-vercel-forwarded-for": PLATFORM_IP,
      }));
      expect(response.status).toBe(200);
    }
    const blocked = await POST(request("spoof6", {
      "x-forwarded-for": "198.51.100.6",
      "x-vercel-forwarded-for": PLATFORM_IP,
    }));

    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "rate-limit-exceeded" });
    expect(mocks.createUser).toHaveBeenCalledTimes(5);
    expect(mocks.store.get(`${BUCKETS}/signup-ip-${PLATFORM_IP}`)).toMatchObject({ attempts: 5 });
    expect(docsIn(BUCKETS).some(([path]) => path.includes("198.51.100"))).toBe(false);
  });

  it("플랫폼 IP 헤더가 없으면(로컬 dev·e2e) 한 버킷으로 세고 가입은 그대로 된다", async () => {
    const response = await POST(request("localdev1", { "x-forwarded-for": "198.51.100.9" }));

    expect(response.status).toBe(200);
    expect(mocks.store.has(`${BUCKETS}/signup-ip-unknown`)).toBe(true);
  });

  it("플랫폼 IP 헤더가 IP가 아니면 invalid 버킷이고, 일일·전역 버킷 문서를 건드리지 못한다", async () => {
    // 원문을 키로 쓰면 `daily-all`이 일일 버킷 문서를 가리켜, 60초 창의 IP 소비가 24시간 창을 되돌렸다.
    const dailyStart = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    mocks.store.set(`${BUCKETS}/signup-daily-all`, { windowStartAt: dailyStart, attempts: 10 });

    expect((await POST(request("alias1", { "x-real-ip": "daily-all" }))).status).toBe(200);
    expect((await POST(request("alias2", { "x-real-ip": "global-all" }))).status).toBe(200);

    expect(mocks.store.get(`${BUCKETS}/signup-daily-all`)).toMatchObject({ windowStartAt: dailyStart, attempts: 12 });
    expect(mocks.store.get(`${BUCKETS}/signup-global-all`)).toMatchObject({ attempts: 2 });
    expect(mocks.store.get(`${BUCKETS}/signup-ip-invalid`)).toMatchObject({ attempts: 2 });
  });

  it("승인 대기가 상한(30건)이면 429이고 일일 시도 1건 말고는 계정·문서·버킷 쓰기를 남기지 않는다", async () => {
    seedPendingUsers(30);

    const response = await POST(request("paused1"));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "signup-paused" });
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(docsIn("users")).toHaveLength(30);
    expect(docsIn("auditLogs")).toHaveLength(0);
    expect(docsIn(BUCKETS).map(([path]) => path)).toEqual([`${BUCKETS}/signup-daily-all`]);
    expect(mocks.store.get(`${BUCKETS}/signup-daily-all`)).toMatchObject({ attempts: 1 });
  });

  it("승인된 계정은 대기 상한에 세지 않는다", async () => {
    seedPendingUsers(29);
    mocks.store.set("users/approved-1", { uid: "approved-1", approvalStatus: "approved", isActive: true });

    expect((await POST(request("almost30"))).status).toBe(200);
    expect((await POST(request("over30"))).status).toBe(429);
    expect(mocks.createUser).toHaveBeenCalledTimes(1);
  });

  it("하루(24시간 창) 시도가 상한(100건)이면 429이고 대기 count도 읽지 않으며 IP·전역 버킷도 쓰지 않는다", async () => {
    mocks.store.set(`${BUCKETS}/signup-daily-all`, {
      windowStartAt: new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString(),
      attempts: 100,
    });

    const response = await POST(request("daily1"));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "signup-daily-limit" });
    // 일일 상한에 걸린 요청은 버킷 읽기 1건으로 끝난다 — count까지 읽으면 거부 1건이 읽기 2건이 된다.
    expect(mocks.countQueries).toHaveLength(0);
    expect(mocks.createUser).not.toHaveBeenCalled();
    expect(docsIn("users")).toHaveLength(0);
    expect(mocks.store.get(`${BUCKETS}/signup-daily-all`)).toMatchObject({ attempts: 100 });
    expect(mocks.store.has(`${BUCKETS}/signup-ip-${PLATFORM_IP}`)).toBe(false);
    expect(mocks.store.has(`${BUCKETS}/signup-global-all`)).toBe(false);
  });

  it("24시간이 지나면 일일 창이 새로 시작된다", async () => {
    mocks.store.set(`${BUCKETS}/signup-daily-all`, {
      windowStartAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
      attempts: 100,
    });

    expect((await POST(request("nextday1"))).status).toBe(200);
    expect(mocks.store.get(`${BUCKETS}/signup-daily-all`)).toMatchObject({ attempts: 1 });
  });

  it("입력이 틀리면 Firestore를 읽지도 쓰지도 않는다", async () => {
    const response = await POST(request("x"));

    expect(response.status).toBe(400);
    expect(mocks.countQueries).toHaveLength(0);
    expect(mocks.store.size).toBe(0);
  });
});
