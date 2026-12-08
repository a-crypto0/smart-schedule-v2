// src/architecture/document-map.test.ts
// 문서가 저장소와 어긋나지 않게 묶는다(설계 D8-02 — T1·T3·T4·T5). 백틱 경로 대조(T2)는 `src/architecture/document-paths.test.ts`.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_CLASSES, DOCUMENT_MAP_FILE, hasRecordHeader, readDocumentMap, repositoryMarkdownFiles } from "./documentMap";

const repoRoot = process.cwd();
const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");

describe("문서 지도 (T1)", () => {
  const map = readDocumentMap(repoRoot);

  it("저장소의 md가 모두 한 번씩 지도에 있다", () => {
    const listed = map.map((row) => row.file);
    const duplicates = listed.filter((file, index) => listed.indexOf(file) !== index);
    expect(duplicates, `${DOCUMENT_MAP_FILE} '파일별'에 두 번 적은 문서`).toEqual([]);
    const actual = repositoryMarkdownFiles(repoRoot);
    expect(actual.filter((file) => !listed.includes(file)), "지도에 없는 md — '파일별' 표에 분류와 함께 더하세요").toEqual([]);
    expect(listed.filter((file) => !actual.includes(file)), "없는 md — '파일별' 표에서 지우세요").toEqual([]);
  });

  it("분류는 넷 중 하나이고, 기록만 머리에 '기록(날짜)' 한 줄이 있다", () => {
    expect(map.filter((row) => !(DOCUMENT_CLASSES as readonly string[]).includes(row.documentClass))).toEqual([]);
    const mismatched = map
      .filter((row) => (row.documentClass === "기록") !== hasRecordHeader(read(row.file)))
      .map((row) => `${row.file}(${row.documentClass})`);
    expect(mismatched, "기록 문서는 제목 아래 `> **기록(YYYY-MM-DD) — 고치지 않는다.** 지금 상태는 …`, 다른 분류에는 없다").toEqual([]);
  });
});

describe("모듈 지도 완전성 (T3)", () => {
  it("src/domain·src/server·src/features 아래 폴더가 모두 docs/module-index.md에 있다", () => {
    const index = read("docs/module-index.md");
    const missing = ["domain", "server", "features"].flatMap((layer) =>
      readdirSync(path.join(repoRoot, "src", layer), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => `${layer}/${entry.name}`)
        .filter((folder) => ![`${folder}/`, `${folder}\``, `${folder}.`].some((form) => index.includes(form))));
    expect(missing, "모듈 지도에 행이나 경로를 더하세요").toEqual([]);
  });
});

describe("따로 늙는 숫자 (T4)", () => {
  /** 테스트·목록이 정본인 수를 문서가 다시 적으면 코드가 바뀔 때마다 어긋난다 — 그 수는 그 테스트·목록에서 본다. */
  const DRIFTING: Array<{ pattern: RegExp; why: string }> = [
    { pattern: /\b\d+ files\b|\b\d+ tests\b/, why: "테스트 수 — 실행 결과가 정본" },
    { pattern: /\(\d+(?:·\d+)*, `npm run test/, why: "하네스별 테스트 수 — 실행 결과가 정본" },
    { pattern: /\d+개 규칙/, why: "구조 규칙 수 — `src/architecture/architecture-boundaries.test.ts`가 정본" },
    { pattern: /넘는 \d+개/, why: "긴 함수 수 — `src/architecture/longFunctions.ts`가 정본" },
    { pattern: /\d+개 디렉터리|디렉터리는 \*\*\d+개/, why: "domain 폴더 수 — 폴더 자체가 정본" },
  ];

  for (const file of ["CLAUDE.md", "docs/module-index.md"]) {
    it(`${file}에 테스트·목록이 정본인 숫자를 적지 않는다`, () => {
      const lines = read(file).split("\n");
      const found = DRIFTING.flatMap(({ pattern, why }) =>
        lines.flatMap((line, index) => (pattern.test(line) ? [`${file}:${index + 1} ${why} — ${line.trim().slice(0, 80)}`] : [])));
      expect(found).toEqual([]);
    });
  }
});

describe("설계 단계 문서 모양 (T5)", () => {
  const DESIGN_DIRECTORY = "docs/설계-체계";
  const stageDocuments = readdirSync(path.join(repoRoot, DESIGN_DIRECTORY))
    .filter((name) => /^(0[1-9]|1\d)-.*\.md$/.test(name))
    .map((name) => `${DESIGN_DIRECTORY}/${name}`);
  const CONFIRMATION_PREFIXES = ["테스트", "코드", "문서", "확인 필요"];

  it("단계 문서가 있다", () => {
    expect(stageDocuments.length).toBeGreaterThan(0);
  });

  for (const file of stageDocuments) {
    it(`${file}는 '질문'·'결정' 두 절로 끝나고 '확인' 칸 값이 넷 중 하나로 시작한다`, () => {
      const lines = read(file).split("\n");
      const headings = lines.filter((line) => line.startsWith("## ")).map((line) => line.slice(3));
      expect(headings.at(-2)?.startsWith("이 문서로 답할 수 있어야 하는 질문"), `끝에서 둘째 절 — ${headings.at(-2)}`).toBe(true);
      expect(headings.at(-1)?.startsWith("결정"), `마지막 절 — ${headings.at(-1)}`).toBe(true);

      const wrong: string[] = [];
      lines.forEach((line, index) => {
        if (!line.startsWith("|") || !/^\|[\s:|-]+\|$/.test(lines[index + 1] ?? "")) return;
        const columns = line.trim().slice(1, -1).split("|").map((cell) => cell.trim());
        const confirmation = columns.indexOf("확인");
        if (confirmation < 0) return;
        for (let row = index + 2; row < lines.length && lines[row].startsWith("|"); row += 1) {
          const value = lines[row].trim().slice(1, -1).split("|")[confirmation]?.trim() ?? "";
          if (!CONFIRMATION_PREFIXES.some((prefix) => value.startsWith(prefix))) wrong.push(`${file}:${row + 1} '${value}'`);
        }
      });
      expect(wrong, `'확인' 칸은 ${CONFIRMATION_PREFIXES.join("·")} 중 하나로 시작한다`).toEqual([]);
    });
  }
});
