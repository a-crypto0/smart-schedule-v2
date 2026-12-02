// src/architecture/design-dictionary.test.ts
// 설계 체계 사전(`docs/설계-체계/`)을 실제와 대조한다(결정 D0-02·D0-07 — `docs/설계-체계/결정-기록.md`).
// 사전은 사람이 읽는 표지만, 아래 셋은 테스트가 막는다 — 표가 코드와 따로 늙지 않게.
//   ① 전체 컬렉션 표 = firestore.rules의 컬렉션(rules '있음' 행), 그리고 코드가 이름으로 부르는 컬렉션을 모두 싣는다
//   ② 새 ID(`rel:`·`state:`·`event:`·`metric:`·`rule:`)의 형식과, 표 첫 칸 정의의 중복 없음
//   ⑤ '화면 용어' 칸의 값 = 화면 용어 사전(`src/constants/glossary.ts`)의 키
// ③ 정본 경로는 `src/architecture/document-paths.test.ts`가 같은 폴더를 본다. ④ 필드 대조는 1단계 뒤에 정한다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GLOSSARY } from "@/constants/glossary";

const repoRoot = process.cwd();
const DESIGN_DIRECTORY = path.join(repoRoot, "docs/설계-체계");
const COLLECTION_DICTIONARY = "02-데이터사전-원본.md";
const COLLECTION_SECTION = "## 전체 컬렉션";

const ID_KINDS = ["rel", "state", "event", "metric", "rule"] as const;
const ID_TOKEN = new RegExp(`^(${ID_KINDS.join("|")}):`);
const ID_FORMAT = new RegExp(`^(${ID_KINDS.join("|")}):[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$`);

function designDocuments(): { name: string; text: string }[] {
  return readdirSync(DESIGN_DIRECTORY)
    .filter((name) => name.endsWith(".md"))
    .map((name) => ({ name, text: readFileSync(path.join(DESIGN_DIRECTORY, name), "utf8") }));
}

/** 표의 행 → 칸(앞뒤 `|` 제거). 구분 행(`|---|`)은 뺀다. */
function tableRows(lines: readonly string[]): string[][] {
  return lines
    .filter((line) => line.trimStart().startsWith("|") && !/^\|\s*-/.test(line.trim()))
    .map((line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()));
}

function sectionLines(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(heading));
  if (start < 0) throw new Error(`절을 찾지 못했습니다: ${heading}`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

const backticked = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

function rulesCollections(): string[] {
  const rules = readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
  return [...new Set([...rules.matchAll(/match \/([A-Za-z]+)\/\{/g)].map((match) => match[1]))]
    .filter((name) => name !== "databases")
    .sort();
}

/** 코드(src·scripts, 테스트 제외)가 이름으로 부르는 컬렉션 — `collection("x")`와 `…COLLECTION… = "x"` 상수. */
function codeCollections(): string[] {
  const found = new Set<string>();
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (/\.(ts|tsx|js)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
        const text = readFileSync(absolute, "utf8");
        for (const match of text.matchAll(/collection\(\s*"([A-Za-z]+)"/g)) found.add(match[1]);
        for (const match of text.matchAll(/COLLECTIONS?[A-Z_]*\s*=\s*"([A-Za-z]+)"/g)) found.add(match[1]);
      }
    }
  };
  walk(path.join(repoRoot, "src"));
  walk(path.join(repoRoot, "scripts"));
  return [...found].sort();
}

describe("design dictionary", () => {
  const documents = designDocuments();

  it("① 전체 컬렉션 표가 firestore.rules의 컬렉션과 같고, 코드가 부르는 컬렉션을 모두 싣는다", () => {
    const dictionary = documents.find((document) => document.name === COLLECTION_DICTIONARY);
    expect(dictionary, `${COLLECTION_DICTIONARY}가 없습니다`).toBeDefined();
    const [header, ...rows] = tableRows(sectionLines(dictionary!.text, COLLECTION_SECTION));
    const rulesColumn = header.indexOf("rules");
    expect(rulesColumn, "전체 컬렉션 표에 'rules' 칸이 없습니다").toBeGreaterThan(0);
    const listed = rows.map((cells) => ({ name: backticked(cells[0])[0], inRules: cells[rulesColumn] === "있음" })).filter((row) => row.name);
    const names = listed.map((row) => row.name);
    expect(new Set(names).size, "전체 컬렉션 표에 같은 컬렉션이 두 번 있습니다").toBe(names.length);
    expect(listed.filter((row) => row.inRules).map((row) => row.name).sort(), "rules '있음' 행 = firestore.rules의 컬렉션").toEqual(rulesCollections());
    expect(codeCollections().filter((name) => !names.includes(name)), "코드가 부르는데 표에 없는 컬렉션").toEqual([]);
  });

  it("② 새 ID는 `종류:주인.이름`(영어 소문자·밑줄)이고, 표 첫 칸에서 한 번만 정의한다", () => {
    const malformed: string[] = [];
    const definitions = new Map<string, string[]>();
    for (const { name, text } of documents) {
      for (const token of backticked(text)) {
        if (ID_TOKEN.test(token) && !/^[a-z]+:$/.test(token) && !ID_FORMAT.test(token)) malformed.push(`${name}: ${token}`);
      }
      for (const cells of tableRows(text.split("\n"))) {
        const [first] = backticked(cells[0] ?? "");
        if (first && cells[0] === `\`${first}\`` && ID_FORMAT.test(first)) {
          definitions.set(first, [...(definitions.get(first) ?? []), name]);
        }
      }
    }
    expect(malformed, "형식이 틀린 새 ID").toEqual([]);
    const duplicated = [...definitions].filter(([, places]) => places.length > 1).map(([id, places]) => `${id} — ${places.join(", ")}`);
    expect(duplicated, "두 번 정의한 새 ID").toEqual([]);
  });

  it("⑤ '화면 용어' 칸의 값은 화면 용어 사전의 키다", () => {
    const unknown: string[] = [];
    for (const { name, text } of documents) {
      const lines = text.split("\n");
      lines.forEach((line, index) => {
        if (!line.trimStart().startsWith("|")) return;
        const header = tableRows([line])[0];
        if (!header) return;
        const column = header.indexOf("화면 용어");
        const previous = lines[index - 1] ?? "";
        if (column < 0 || previous.trimStart().startsWith("|")) return;
        const body = [];
        for (let next = index + 1; next < lines.length && lines[next].trimStart().startsWith("|"); next += 1) body.push(lines[next]);
        for (const cells of tableRows(body)) {
          const values = (cells[column] ?? "").replace(/`/g, "").split(/[·,]/).map((value) => value.trim()).filter((value) => value && value !== "—");
          values.filter((value) => !(value in GLOSSARY)).forEach((value) => unknown.push(`${name}: ${value}`));
        }
      });
    }
    expect(unknown, "화면 용어 사전에 없는 키").toEqual([]);
  });
});
