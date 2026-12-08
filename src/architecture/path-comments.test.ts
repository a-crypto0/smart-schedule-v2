// src/architecture/path-comments.test.ts
// **1행 경로 주석은 반드시 있고 실제 경로와 같다**(B3-012) — `src`(app 제외)·`scripts`·`tests`의 소스, 테스트 파일 포함(설계 D8-03).
// 규칙은 `pathComments.ts`. 에이전트·사람이 파일 일부만 붙여 읽는 일이 잦아 1행이 어디의 코드인지 알려 준다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pathCommentViolations, requiresPathComment } from "./pathComments";

const repoRoot = process.cwd();
const SOURCE_EXTENSION = /\.(ts|tsx|js|mjs|cjs)$/;

/** `src`·`scripts`·`tests` 아래 소스 파일 — 저장소 기준 `/` 경로. */
function sourceFiles(): string[] {
  const walk = (relativeDirectory: string): string[] =>
    readdirSync(path.join(repoRoot, relativeDirectory), { withFileTypes: true }).flatMap((entry) => {
      const relative = `${relativeDirectory}/${entry.name}`;
      if (entry.isDirectory()) return walk(relative);
      return SOURCE_EXTENSION.test(entry.name) ? [relative] : [];
    });
  return [...walk("src"), ...walk("scripts"), ...walk("tests")];
}

describe("first-line path comments", () => {
  it("puts the real path on line 1 of every source in src (app excluded), scripts and tests", () => {
    const files = sourceFiles();
    const violations = files.flatMap((file) =>
      pathCommentViolations(file, readFileSync(path.join(repoRoot, file), "utf8"), requiresPathComment(file)));

    expect(files.filter(requiresPathComment).length).toBeGreaterThan(800);
    expect(files.filter((file) => file.startsWith("tests/") && requiresPathComment(file)).length).toBeGreaterThan(20);
    expect(violations).toEqual([]);
  });

  it("requires the comment on sources and tests, not on route files or data", () => {
    expect(requiresPathComment("src/domain/schedule/timeMath.ts")).toBe(true);
    expect(requiresPathComment("src/features/calendar/CalendarWorkspace.tsx")).toBe(true);
    expect(requiresPathComment("scripts/release-verify.js")).toBe(true);
    expect(requiresPathComment("scripts/lib/migrationRunner.ts")).toBe(true);
    expect(requiresPathComment("src/app/api/schedules/route.ts")).toBe(false);
    expect(requiresPathComment("src/domain/schedule/timeMath.test.ts")).toBe(true);
    expect(requiresPathComment("src/features/calendar/UnifiedCalendar.drag.test.tsx")).toBe(true);
    expect(requiresPathComment("tests/integration/schedules.route.test.ts")).toBe(true);
    expect(requiresPathComment("tests/e2e/calendar.emulator.spec.js")).toBe(true);
    expect(requiresPathComment("tests/e2e/helpers.js")).toBe(true);
    expect(requiresPathComment("scripts/bundle-budget.json")).toBe(false);
  });

  it("flags a missing, moved or stale path comment and accepts a trailing description", () => {
    const file = "src/domain/a.ts";
    const source = (...lines: string[]) => lines.join("\n");

    expect(pathCommentViolations(file, source("// src/domain/a.ts", "export const a = 1;"), true)).toEqual([]);
    expect(pathCommentViolations(file, source("// src/domain/a.ts — 설명", "export const a = 1;"), true)).toEqual([]);
    expect(pathCommentViolations(file, source("#!/usr/bin/env node", "// src/domain/a.ts"), true)).toEqual([]);
    expect(pathCommentViolations(file, source("export const a = 1;"), false)).toEqual([]);
    expect(pathCommentViolations("tests/e2e/a.spec.js", source("// tests/e2e/a.spec.js", "/* eslint-env node */"), true)).toEqual([]);
    expect(pathCommentViolations("src/a.test.tsx", source("// src/a.test.tsx", "// @vitest-environment jsdom"), true)).toEqual([]);
    expect(pathCommentViolations("src/a.test.tsx", source("// @vitest-environment jsdom", "// src/a.test.tsx"), true)).toEqual([
      'src/a.test.tsx: 1행에 경로 주석이 없습니다 — "// src/a.test.tsx"',
      "src/a.test.tsx:2: 1행이 아닌 곳의 경로 주석 — // src/a.test.tsx",
    ]);

    expect(pathCommentViolations(file, source("export const a = 1;"), true)).toEqual([
      'src/domain/a.ts: 1행에 경로 주석이 없습니다 — "// src/domain/a.ts"',
    ]);
    expect(pathCommentViolations(file, source("// src/domain/old/a.ts (실제 구현)", "export const a = 1;"), false)).toEqual([
      "src/domain/a.ts: 1행 경로 주석이 다른 경로입니다 — src/domain/old/a.ts",
    ]);
    expect(pathCommentViolations(file, source('"use client";', "// src/domain/a.ts"), true)).toEqual([
      'src/domain/a.ts: 1행에 경로 주석이 없습니다 — "// src/domain/a.ts"',
      "src/domain/a.ts:2: 1행이 아닌 곳의 경로 주석 — // src/domain/a.ts",
    ]);
    expect(pathCommentViolations(file, source("// src/domain/a.ts", "// src/app/api/a/route.ts"), true)).toEqual([
      "src/domain/a.ts:2: 1행이 아닌 곳의 경로 주석 — // src/app/api/a/route.ts",
    ]);
  });

  it("flags a stray path comment with a trailing description on line 2 or later", () => {
    const source = (...lines: string[]) => lines.join("\n");

    expect(pathCommentViolations(
      "src/domain/a.ts",
      source("// src/domain/a.ts", "// src/domain/old/a.ts (옛 위치)", "export const a = 1;"),
      true,
    )).toEqual(["src/domain/a.ts:2: 1행이 아닌 곳의 경로 주석 — // src/domain/old/a.ts (옛 위치)"]);
    expect(pathCommentViolations(
      "src/utils/a.test.ts",
      source("// @vitest-environment jsdom", "// src/utils/old/a.test.ts (옛 위치)", "export {};"),
      false,
    )).toEqual(["src/utils/a.test.ts:2: 1행이 아닌 곳의 경로 주석 — // src/utils/old/a.test.ts (옛 위치)"]);
    expect(pathCommentViolations(
      "scripts/a.js",
      source("#!/usr/bin/env node", "// scripts/a.js", "  // scripts/old/a.js — 옛 위치"),
      true,
    )).toEqual(["scripts/a.js:3: 1행이 아닌 곳의 경로 주석 — // scripts/old/a.js — 옛 위치"]);
    expect(pathCommentViolations(
      "src/domain/a.ts",
      source("// src/domain/a.ts", "// 정본: src/domain/b.ts", "export const a = 1;"),
      true,
    )).toEqual([]);
    expect(pathCommentViolations(
      "tests/scripts/a.test.ts",
      source("// tests/scripts/a.test.ts", "// tests/scripts/old.test.ts (옛 위치)"),
      true,
    )).toEqual(["tests/scripts/a.test.ts:2: 1행이 아닌 곳의 경로 주석 — // tests/scripts/old.test.ts (옛 위치)"]);
  });
});
