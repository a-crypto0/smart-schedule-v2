// src/architecture/document-paths.test.ts
// 정본 문서(`docs/설계-체계/09-문서-거버넌스.md` '문서 지도'의 정본 — CLAUDE.md·모듈 지도·운영·배포·기능 설명·흐름도·오류·점검표·설계)의
// 백틱 경로가 실제 파일을 가리키는지 본다(설계 D8-02 T2). 파일을 옮기고 문서를 안 고치면 다음 사람이 없는 파일을 찾는다 — 1행 경로 주석 검사와 같은 이유다(B1-008).
// 기록 문서와 이력·대장은 그때의 경로가 맞으므로 보지 않는다.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readDocumentMap } from "./documentMap";

const repoRoot = process.cwd();

/** 정본이지만 경로를 대조하지 않는 문서 — 적은 때의 경로를 남기는 것이 목적이다. */
const HISTORY_DOCUMENTS: Record<string, string> = {
  "docs/changelog.md": "브랜치별 이력 — 경로는 작성 당시 기준",
  "docs/종합분석-2026-10-28/발견사항-목록.md": "발견 id 대장 — 경로는 발견 당시 기준",
};

/** 검사하는 문서에서 뺄 절(제목이 이 글자로 시작하는 `## ` 절 — 다음 `## `까지). */
const SKIPPED_SECTIONS: Record<string, readonly string[]> = {
  "docs/module-index.md": ["## 이주 대응표"],
  // 계획의 단계표는 아직 만들지 않은 산출물 이름을 적어 두었다.
  "docs/설계-체계/00-계획.md": ["## 4. 진행 단계"],
};

const DOCUMENTS: Record<string, readonly string[]> = Object.fromEntries(readDocumentMap(repoRoot)
  .filter((row) => row.documentClass === "정본" && !(row.file in HISTORY_DOCUMENTS))
  .map((row) => [row.file, SKIPPED_SECTIONS[row.file] ?? []]));

/**
 * 지금 낡은 것으로 알려진 경로 — 래칫이다. 문서를 고쳐 경로가 사라지면 여기서도 지운다.
 */
const KNOWN_STALE: Record<string, readonly string[]> = {};

const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", ".next", "test-results", "playwright-report", "coverage", ".firebase"]);
const PATH_EXTENSION = /\.(ts|tsx|js|mjs|cjs|json|md|yml|yaml|rules|css)$/;

function repoEntries(): { files: string[]; directories: string[] } {
  const files: string[] = [];
  const directories: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
      const absolutePath = path.join(directory, entry.name);
      const relative = path.relative(repoRoot, absolutePath).split(path.sep).join("/");
      if (entry.isDirectory()) {
        directories.push(relative);
        walk(absolutePath);
      } else {
        files.push(relative);
      }
    }
  };
  walk(repoRoot);
  return { files, directories };
}

function withoutSections(text: string, headings: readonly string[]): string {
  return headings.reduce((current, heading) => {
    const start = current.indexOf(`\n${heading}`);
    if (start < 0) throw new Error(`문서에서 뺄 절을 찾지 못했습니다: ${heading}`);
    const next = current.indexOf("\n## ", start + 1);
    return current.slice(0, start) + (next < 0 ? "" : current.slice(next));
  }, text);
}

/** `a/{b,c}.ts` → `a/b.ts`·`a/c.ts`. 쉼표 없는 중괄호(`{YYYY}` 같은 자리 표시)는 경로가 아니다. */
function expandBraces(token: string): string[] {
  const match = /\{([^{}]*)\}/.exec(token);
  if (!match) return [token];
  if (!match[1].includes(",")) return [];
  return match[1].split(",").flatMap((part) =>
    expandBraces(token.slice(0, match.index) + part.trim() + token.slice(match.index + match[0].length)));
}

/** 백틱 안의 파일·디렉터리 경로. API 경로(`/api/…`)·glob·자리 표시·확장자만 있는 표기는 뺀다. */
function documentPaths(text: string): string[] {
  const tokens = [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1].trim());
  return [...new Set(tokens)]
    .filter((token) => !token.startsWith("/") && !/[\s*<>$]/.test(token) && !/^\.[a-z]+$/.test(token))
    .filter((token) => PATH_EXTENSION.test(token) || (token.endsWith("/") && token.length > 1))
    .flatMap(expandBraces);
}

describe("document paths", () => {
  const { files, directories } = repoEntries();

  it("대조하는 문서에 CLAUDE.md·모듈 지도·운영 시나리오가 있고, 예외 목록은 지도의 정본만 가리킨다", () => {
    expect(Object.keys(DOCUMENTS)).toEqual(expect.arrayContaining(["CLAUDE.md", "docs/module-index.md", "docs/development/operations-scenarios.md"]));
    const canonical = readDocumentMap(repoRoot).filter((row) => row.documentClass === "정본").map((row) => row.file);
    expect([...Object.keys(HISTORY_DOCUMENTS), ...Object.keys(SKIPPED_SECTIONS)].filter((file) => !canonical.includes(file))).toEqual([]);
  });

  /** 저장소 루트·src 기준 경로이거나, 일부만 적은 경로(`helpers/voucherTable.ts`)의 끝이 실제 경로와 맞으면 있는 것이다. */
  function exists(token: string): boolean {
    if (token.endsWith("/")) {
      const directory = token.slice(0, -1);
      return directories.some((candidate) => candidate === directory || candidate === `src/${directory}` || candidate.endsWith(`/${directory}`));
    }
    return files.some((candidate) => candidate === token || candidate === `src/${token}` || candidate.endsWith(`/${token}`));
  }

  for (const [document, skippedSections] of Object.entries(DOCUMENTS)) {
    it(`${document}의 백틱 경로가 실제 파일을 가리킨다`, () => {
      expect(existsSync(path.join(repoRoot, document))).toBe(true);
      const text = withoutSections(readFileSync(path.join(repoRoot, document), "utf8"), skippedSections);
      const missing = documentPaths(text).filter((token) => !exists(token));
      const knownStale = KNOWN_STALE[document] ?? [];

      expect(missing.filter((token) => !knownStale.includes(token)), "없는 경로 — 문서를 고치세요").toEqual([]);
      expect(knownStale.filter((token) => !missing.includes(token)), "고쳐진 경로 — KNOWN_STALE에서 지우세요").toEqual([]);
    });
  }
});
