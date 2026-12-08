// src/architecture/documentMap.ts
// 문서 지도 — `docs/설계-체계/09-문서-거버넌스.md` '문서 지도'의 '파일별' 표가 저장소의 md마다 분류(정본·계획(열림)·기록·낡음)를 적는다(설계 D8-01·D8-02).
// 문서 대조 테스트 둘이 이 표 하나를 읽는다 — 지도 테스트는 표 = 실제 md를, 경로 테스트는 정본 문서의 백틱 경로를 본다.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const DOCUMENT_MAP_FILE = "docs/설계-체계/09-문서-거버넌스.md";
export const DOCUMENT_CLASSES = ["정본", "계획(열림)", "기록", "낡음"] as const;
export type DocumentClass = (typeof DOCUMENT_CLASSES)[number];

/**
 * 저장소 파일 — git이 추적하거나 추적할 파일(무시 목록 밖의 새 파일 포함, 지운 파일 제외). 저장소 기준 `/` 경로.
 * ⚠️ 폴더를 직접 훑지 않는다: `.gitignore`가 무시하는 것(`backups/`·`.next/`·`node_modules/`)은 PC마다 달라
 * 로컬에만 남은 `backups/`로 경로 대조가 로컬에서 통과하고 CI에서 실패했다.
 */
export function repositoryFiles(repoRoot: string): string[] {
  const result = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`git ls-files 실패: ${result.stderr || result.error}`);
  return result.stdout.split("\0").filter((file) => file && existsSync(path.join(repoRoot, file))).sort();
}

/** 저장소의 md 전부. `vibecoding/`은 전역 스킬의 읽기 전용 사본이라 이 저장소의 문서가 아니다. */
export function repositoryMarkdownFiles(repoRoot: string): string[] {
  return repositoryFiles(repoRoot).filter((file) => file.endsWith(".md") && !file.startsWith("vibecoding/"));
}

/** `## 문서 지도`의 `### 파일별` 표 행 — 다음 제목 전까지. 행 모양은 `` | `경로` | 분류 | ``. */
export function readDocumentMap(repoRoot: string): Array<{ file: string; documentClass: string }> {
  const text = readFileSync(path.join(repoRoot, DOCUMENT_MAP_FILE), "utf8");
  const start = text.indexOf("\n### 파일별");
  if (start < 0) throw new Error(`${DOCUMENT_MAP_FILE}에 '### 파일별' 절이 없습니다`);
  const after = text.slice(start + 1);
  const end = after.search(/\n#{2,3} /);
  const section = end < 0 ? after : after.slice(0, end);
  return [...section.matchAll(/^\| `([^`]+)` \| ([^|]+?) \|$/gm)].map((match) => ({ file: match[1], documentClass: match[2] }));
}

/** 기록 문서 머리 한 줄 — `> **기록(YYYY-MM-DD) — 고치지 않는다.** 지금 상태는 …`(제목 바로 아래, 처음 여섯 줄 안). */
export function hasRecordHeader(source: string): boolean {
  return source.split(/\r?\n/).slice(0, 6).some((line) => /^> \*\*기록\(\d{4}-\d{2}-\d{2}\) — 고치지 않는다\.\*\*/.test(line));
}
