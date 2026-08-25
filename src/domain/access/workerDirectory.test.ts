// src/domain/access/workerDirectory.test.ts
// 인력 디렉터리 요약이 `subscribeWorkers`의 원본 쿼리와 **같은 집합**을 담는지 고정한다.
// 요약이 원본과 어긋나면 달력의 인력 필터·근무 카드 이름이 조용히 틀린다.
import { describe, expect, it } from "vitest";
import {
  buildWorkerDirectoryEntries,
  isCompleteWorkerDirectory,
  workerDirectoryEntryOf,
  workerDirectoryToWorkers,
} from "@/domain/access/workerDirectory";

const base = { uid: "u1", name: "인력", isActive: true, createdAt: "2026-01-01T00:00:00.000Z" };

describe("workerDirectoryEntryOf — 포함 조건", () => {
  it("활성 worker·coach만 담는다 (users 쿼리와 같은 조건)", () => {
    expect(workerDirectoryEntryOf({ ...base, roles: ["worker"] })).not.toBeNull();
    expect(workerDirectoryEntryOf({ ...base, roles: ["coach"] })).not.toBeNull();
    // 겸직도 포함 — 한쪽만 맞아도 디렉터리 대상이다.
    expect(workerDirectoryEntryOf({ ...base, roles: ["coach", "worker"] })).not.toBeNull();
    expect(workerDirectoryEntryOf({ ...base, roles: ["staff"] })).toBeNull();
    expect(workerDirectoryEntryOf({ ...base, roles: ["admin"] })).toBeNull();
  });

  it("비활성·승인대기·없는 사용자는 뺀다 (여기가 null이어야 키가 삭제된다)", () => {
    expect(workerDirectoryEntryOf({ ...base, roles: ["worker"], isActive: false })).toBeNull();
    expect(workerDirectoryEntryOf({ ...base, roles: ["worker"], approvalStatus: "pending" })).toBeNull();
    expect(workerDirectoryEntryOf(null)).toBeNull();
    expect(workerDirectoryEntryOf(undefined)).toBeNull();
  });

  it("레거시 단일 role 문서도 해석한다", () => {
    expect(workerDirectoryEntryOf({ ...base, role: "worker" })?.roles).toEqual(["worker"]);
  });

  it("화면이 쓰는 필드만 담는다 — loginId·email은 새어나가지 않는다", () => {
    const entry = workerDirectoryEntryOf({
      ...base,
      roles: ["worker"],
      organizations: ["센터A"],
      memo: "수요일 17시까지",
      loginId: "hong",
      email: "hong@center.local",
      teams: ["1팀"],
    } as Parameters<typeof workerDirectoryEntryOf>[0]);
    expect(entry).toEqual({
      name: "인력",
      roles: ["worker"],
      organizations: ["센터A"],
      memo: "수요일 17시까지",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("빈 소속·메모는 담지 않는다 (문서 크기를 불리지 않는다)", () => {
    const entry = workerDirectoryEntryOf({ ...base, roles: ["worker"], organizations: [], memo: "" });
    expect(entry).toEqual({ name: "인력", roles: ["worker"], createdAt: base.createdAt });
  });
});

describe("workerDirectoryToWorkers — 읽기", () => {
  it("원본 users 문서와 같은 모양으로 편다", () => {
    const entries = buildWorkerDirectoryEntries([
      { ...base, uid: "w1", name: "가", roles: ["worker"] },
      { ...base, uid: "c1", name: "나", roles: ["coach", "worker"] },
      { ...base, uid: "s1", name: "다", roles: ["staff"] },
    ]);
    const workers = workerDirectoryToWorkers({ entries }).sort((a, b) => a.id.localeCompare(b.id));
    expect(workers.map((w) => w.id)).toEqual(["c1", "w1"]);
    // 대표 역할은 roles[0] — users 문서의 role 규약과 같아야 hasRole 분기가 맞는다.
    expect(workers[0]).toMatchObject({ id: "c1", name: "나", role: "coach", roles: ["coach", "worker"], isActive: true });
  });

  it("문서가 없거나 손상돼도 던지지 않는다 (서비스가 원본으로 폴백한다)", () => {
    expect(workerDirectoryToWorkers(undefined)).toEqual([]);
    expect(workerDirectoryToWorkers({})).toEqual([]);
    expect(workerDirectoryToWorkers({ entries: "손상됨" })).toEqual([]);
    expect(workerDirectoryToWorkers({ entries: { w1: { name: "가" } } })).toEqual([]);
  });
});

describe("isCompleteWorkerDirectory — 조각 문서 방어", () => {
  it("증분 갱신이 만든 조각(표시 없음)은 채택하지 않는다", () => {
    // 백필 전에 관리자가 계정 하나만 수정해도 merge가 "그 한 명만 담긴" 요약을 만든다.
    // 그걸 전체로 믿으면 근무 모달의 지원인력 목록이 비어 배정 자체가 막힌다.
    expect(isCompleteWorkerDirectory({ entries: { w1: { name: "가", roles: ["worker"] } } })).toBe(false);
    expect(isCompleteWorkerDirectory(undefined)).toBe(false);
    expect(isCompleteWorkerDirectory({})).toBe(false);
  });

  it("원본 users 전체에서 만든 문서만 채택한다", () => {
    expect(isCompleteWorkerDirectory({ entries: {}, complete: true })).toBe(true);
  });
});
