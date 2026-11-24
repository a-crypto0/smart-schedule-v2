// src/server/routes/team-config.test.ts
// 대상자 팀 목록(settings/teamConfig) 저장(A3-008) — 관리자 전용(역할 행렬은 `editRoutes.access.test.ts`). 받은 목록을 정제해
// (`sanitizeTeamList` — 문자열만, 앞뒤 공백·빈 값·중복 제거, 이름 20자·30개 상한) 통째로 바꾸고 감사 로그에는 개수만 남긴다.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("firebase-admin/app", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAppModule);
vi.mock("firebase-admin/auth", async () => (await import("@/server/firebase/fakeFirebaseAdmin")).fakeAuthModule);
vi.mock("@/server/firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<object>(),
  getFirestore: (await import("@/server/firebase/fakeFirebaseAdmin")).fakeGetFirestore,
}));

import { fakeFirebase, fakeWritesTo, resetFakeFirebase, seedFakeUser } from "@/server/firebase/fakeFirebaseAdmin";
import { invalidateMaintenanceFlagCache } from "@/server/firebase/admin";
import { MAX_TEAMS, MAX_TEAM_NAME_LENGTH } from "@/domain/team/teamConfig";
import { PUT } from "./team-config";

function put(body: unknown): Promise<Response> {
  return PUT(new NextRequest("https://example.test/api/team-config", {
    method: "PUT",
    headers: { Authorization: "Bearer admin", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  invalidateMaintenanceFlagCache();
  resetFakeFirebase();
  seedFakeUser("admin", ["admin"]);
  fakeFirebase.docs.set("settings/teamConfig", { teams: ["옛팀"], updatedAt: "2026-01-01" });
});

describe("PUT /api/team-config", () => {
  it("정제한 목록으로 통째로 바꾸고 감사 로그에는 개수만 남긴다", async () => {
    expect((await put({ teams: [" 1팀 ", "2팀", "1팀", "", 7, null, "3팀"] })).status).toBe(200);
    expect(fakeFirebase.docs.get("settings/teamConfig")).toEqual({ teams: ["1팀", "2팀", "3팀"], updatedAt: expect.any(String) });
    expect(fakeWritesTo("auditLogs/")[0].data).toMatchObject({ action: "settings.teamConfig.update", summary: { key: "teamConfig", teamCount: 3 } });
  });

  it(`팀 이름은 ${MAX_TEAM_NAME_LENGTH}자, 목록은 ${MAX_TEAMS}개까지만 싣는다`, async () => {
    const teams = Array.from({ length: MAX_TEAMS + 5 }, (_, n) => `${n}팀${"가".repeat(MAX_TEAM_NAME_LENGTH)}`);
    expect((await put({ teams })).status).toBe(200);
    const stored = fakeFirebase.docs.get("settings/teamConfig")?.teams as string[];
    expect(stored).toHaveLength(MAX_TEAMS);
    expect(stored.every((team) => team.length === MAX_TEAM_NAME_LENGTH)).toBe(true);
  });

  it.each([null, [], "1팀"])("본문이 객체가 아니면(%j) 400 invalid-json — 기존 목록을 지키고 아무것도 쓰지 않는다", async (body) => {
    const response = await put(body);
    expect({ status: response.status, body: await response.json() }).toEqual({ status: 400, body: { error: "invalid-json" } });
    expect(fakeFirebase.docs.get("settings/teamConfig")).toMatchObject({ teams: ["옛팀"] });
    expect(fakeFirebase.writes).toEqual([]);
  });
});
