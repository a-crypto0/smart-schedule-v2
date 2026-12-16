// src/server/directory/workerDirectory.test.ts
// 증분 갱신이 **비운 선택 필드를 실제로 지우는지** 고정한다.
//
// 과거 버그: `set(..., { merge: true })`는 맵을 깊게 병합하므로, 항목에서 키를 빼는 것만으로는
// 요약의 옛 값이 지워지지 않았다. 사회복지사가 메모를 지워도 홈 "담당 지원인력" 카드에는
// 옛 메모가 계속 떴다(원본 `users`는 이미 비어 있었다). 그래서 선택 필드는 명시적 삭제로 쓴다.
import { describe, expect, it } from "vitest";
import { FieldValue, type Firestore, type WriteBatch } from "@/server/firebase/firestore";
import { queueWorkerDirectoryUpdate, queueWorkerDirectoryUpdates, queueWorkerNameGateBump } from "@/server/directory/workerDirectory";
import { queueClientDirectoryUpdate } from "@/server/directory/clientDirectory";

const NOW = "2026-09-02T00:00:00.000Z";

/** batch.set의 payload와 merge 옵션만 관찰하는 최소 가짜. */
function makeRecorder() {
  const calls: Array<{ key: string; payload: Record<string, unknown>; options: unknown }> = [];
  const batch = {
    set: (ref: { __key: string }, payload: Record<string, unknown>, options: unknown) =>
      calls.push({ key: ref.__key, payload, options }),
  } as unknown as WriteBatch;
  const db = {
    collection: (name: string) => ({ doc: (id: string) => ({ __key: `${name}/${id}` }) }),
  } as unknown as Firestore;
  return { batch, db, calls };
}

function entryOf(payload: Record<string, unknown>, id: string): Record<string, unknown> {
  return (payload.entries as Record<string, Record<string, unknown>>)[id];
}

describe("queueWorkerDirectoryUpdates — 운영 스크립트(migrate:roles)가 사용자 쓰기 묶음마다", () => {
  it("여러 사람의 항목을 병합 한 번으로 쓴다 — 대상이 아니면 그 키를 지운다", () => {
    const { batch, db, calls } = makeRecorder();
    queueWorkerDirectoryUpdates(batch, db, [
      { uid: "u1", user: { name: "인력", roles: ["worker"], isActive: true } },
      { uid: "u2", user: { name: "쉬는 인력", roles: ["worker"], isActive: false } },
    ], NOW);
    expect(calls).toHaveLength(1);
    expect(calls[0].options).toEqual({ merge: true });
    expect(entryOf(calls[0].payload, "u1")).toMatchObject({ name: "인력", roles: ["worker"] });
    expect(entryOf(calls[0].payload, "u2")).toEqual(FieldValue.delete());
    expect(calls[0].payload.updatedAt).toBe(NOW);
  });

  it("고칠 사람이 없으면 쓰지 않는다", () => {
    const { batch, db, calls } = makeRecorder();
    queueWorkerDirectoryUpdates(batch, db, [], NOW);
    expect(calls).toEqual([]);
  });
});

describe("queueWorkerDirectoryUpdate", () => {
  it("메모·소속을 비우면 요약에서도 지운다 (merge 깊은 병합 방어)", () => {
    const { batch, db, calls } = makeRecorder();
    queueWorkerDirectoryUpdate(batch, db, "u1", {
      name: "인력", roles: ["worker"], isActive: true, memo: "", organizations: [],
    }, NOW);

    const entry = entryOf(calls[0].payload, "u1");
    expect(entry.name).toBe("인력");
    expect(entry.memo).toEqual(FieldValue.delete());
    expect(entry.organizations).toEqual(FieldValue.delete());
    // 병합 저장이어야 한다 — 문서가 없을 때 만들고, 다른 사람 항목을 보존한다.
    expect(calls[0].options).toEqual({ merge: true });
    expect(calls[0].key).toBe("directories/workers");
  });

  it("값이 있으면 그대로 담는다", () => {
    const { batch, db, calls } = makeRecorder();
    queueWorkerDirectoryUpdate(batch, db, "u1", {
      name: "인력", roles: ["worker"], isActive: true, memo: "수요일 17시까지", organizations: ["센터A"],
      createdAt: "2026-01-01T00:00:00.000Z",
    }, NOW);

    const entry = entryOf(calls[0].payload, "u1");
    expect(entry.memo).toBe("수요일 17시까지");
    expect(entry.organizations).toEqual(["센터A"]);
    expect(entry.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("디렉터리 대상이 아니면 항목 자체를 지운다", () => {
    const { batch, db, calls } = makeRecorder();
    queueWorkerDirectoryUpdate(batch, db, "u1", { name: "인력", roles: ["worker"], isActive: false }, NOW);
    expect(entryOf(calls[0].payload, "u1")).toEqual(FieldValue.delete());
  });
});

describe("queueWorkerNameGateBump — 명세서의 이름 출처가 바뀔 때만(설계 D3-04)", () => {
  const worker = { name: "김가순", roles: ["worker"] as const, isActive: true };
  it.each<[string, Record<string, unknown>, Record<string, unknown>, boolean]>([
    ["개명", worker, { ...worker, name: "김새이름" }, true],
    ["사용 중지(디렉터리에서 빠진다)", worker, { ...worker, isActive: false }, true],
    ["다시 켜기", { ...worker, isActive: false }, worker, true],
    ["지원인력 역할을 잃음", worker, { ...worker, roles: ["staff"] }, true],
    ["메모·소속만", worker, { ...worker, memo: "메모", organizations: ["가나"] }, false],
    ["디렉터리 밖 계정의 개명(사회복지사)", { name: "가", roles: ["staff"], isActive: true }, { name: "나", roles: ["staff"], isActive: true }, false],
  ])("%s", (_name, before, after, bumps) => {
    const { batch, db, calls } = makeRecorder();
    queueWorkerNameGateBump(batch, db, before, after, NOW);
    expect(calls.map((call) => call.key)).toEqual(bumps ? ["reportSources/workerNames-all"] : []);
  });
});

describe("queueClientDirectoryUpdate", () => {
  it("팀을 비우면 검색 요약에서도 지운다", () => {
    const { batch, db, calls } = makeRecorder();
    queueClientDirectoryUpdate(batch, db, "c1", { name: "대상자", isActive: true, team: "" }, NOW);

    const entry = entryOf(calls[0].payload, "c1");
    expect(entry.name).toBe("대상자");
    expect(entry.team).toEqual(FieldValue.delete());
    expect(calls[0].key).toBe("directories/clients");
  });
});
