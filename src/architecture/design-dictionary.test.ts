// src/architecture/design-dictionary.test.ts
// 설계 체계 사전(`docs/설계-체계/`)을 실제와 대조한다(결정 D0-02·D0-07 — `docs/설계-체계/결정-기록.md`).
// 사전은 사람이 읽는 표지만, 아래 셋은 테스트가 막는다 — 표가 코드와 따로 늙지 않게.
//   ① 전체 컬렉션 표 = firestore.rules의 컬렉션(rules '있음' 행), 그리고 코드가 이름으로 부르는 컬렉션을 모두 싣는다
//   ② 새 ID(`rel:`·`state:`·`event:`·`metric:`·`rule:`)의 형식과, 표 첫 칸 정의의 중복 없음
//   ④ 필드 표의 필드 = '타입 대응' 표가 가리키는 타입의 속성 — 원본·파생 두 사전, 차이는 KNOWN_FIELD_GAPS에 이유와 함께(결정 D1-02·D2-01, 실행 단계에서 0으로)
//   ⑤ '화면 용어' 칸의 값 = 화면 용어 사전(`src/constants/glossary.ts`)의 키
//   ⑥ 권한표의 행 — '브라우저 직접 읽기' 표 = 전체 컬렉션(rules의 문서 단위 match 포함), '서버 API' 표의 경로 = `src/app/api`의 라우트(결정 D3-01).
//      칸의 값(누가 되나)은 표의 '테스트' 칸이 가리키는 rules·역할 행렬 테스트가 지킨다.
//   ⑦ 코드표(`06-코드표.md`)의 코드 = 정본 상수, 순서까지(결정 D5-01) — 내보내지 않는 상수는 소스의 배열 글자를 읽는다.
//   ⑧ 지표·규칙 표(`07-지표-계산식.md`)의 '정본 함수' 칸 — `경로` 뒤 이름이 그 파일에 선언돼 있다(결정 D6-01). 함수 이름을 바꾸면 걸린다.
//   ⑨ 화면 목록(`10-기능-화면지도.md`)의 주소 = `src/app`의 page 주소(관리 화면은 탭마다), '읽는 것'·'쓰는 API' 칸의 `/api/…` = 실제 라우트(결정 D9-01).
// ③ 정본 경로는 `src/architecture/document-paths.test.ts`가 같은 폴더를 본다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { GLOSSARY } from "@/constants/glossary";
import { ALL_ROLES } from "@/domain/access/roles";
import { STAFF_ATTENDANCE_TYPES } from "@/domain/payroll/staffAttendance";
import { SERVICE_NAMES } from "@/domain/service/serviceRegistry";

const repoRoot = process.cwd();
const DESIGN_DIRECTORY = path.join(repoRoot, "docs/설계-체계");
const COLLECTION_DICTIONARY = "02-데이터사전-원본.md";
const FIELD_DICTIONARIES = [COLLECTION_DICTIONARY, "03-데이터사전-파생.md"] as const;
const COLLECTION_SECTION = "## 전체 컬렉션";
const TYPE_SECTION = "## 타입 대응";
const PERMISSION_DOCUMENT = "04-관계-권한.md";
const RULES_READ_SECTION = "### 브라우저 직접 읽기";
const SERVER_API_SECTION = "### 서버 API";
const CODE_TABLE_DOCUMENT = "06-코드표.md";
const METRIC_DOCUMENT = "07-지표-계산식.md";
const CANONICAL_COLUMN = "정본 함수";
const SCREEN_DOCUMENT = "10-기능-화면지도.md";
const SCREEN_SECTION = "## 화면 목록";
const SCREEN_API_COLUMNS = ["읽는 것", "쓰는 API"] as const;
const SOURCE_FILE = /\.(ts|tsx|js)$/;

/**
 * 필드 표와 타입이 지금 어긋난 곳 — 래칫이다(결정 D1-02: 타입을 실제 저장 모양에 맞추고 0으로 줄인다).
 * `문서.필드: 타입에 없음`은 저장되는데 타입에 없는 필드, `문서.필드: 사전에 없음`은 타입에만 있는 필드, `문서: 타입 없음`은 타입이 없는 문서.
 * 고치면 여기서도 지운다 — 목록과 실제가 정확히 같아야 통과한다.
 */
const KNOWN_FIELD_GAPS: readonly string[] = [
  "auditLogs.summary: 타입에 없음", // 봉투 AuditLogBase에는 없고 액션별 하위 타입마다 다른 summary가 있다
  "clients.updatedAt: 타입에 없음", // `/api/clients`가 수정 때 쓴다
  "settings/apiConfig: 타입 없음", // 서버만 읽는 공휴일 API 키
  "settings/bootstrap: 타입 없음", // 최초 관리자 생성 잠금
  "settings/staffLeaveEntitlements: 타입 없음", // 직원별 연차 부여일수
  // 파생·운영 문서(2단계 사전) — 읽는 쪽의 부분 타입만 있고 문서 단위 타입이 없다(D2-01, 실행 목록 E6)
  "directories/clients: 타입 없음",
  "directories/workers: 타입 없음",
  "holidayIndex/{YYYY}: 타입 없음",
  "reportCaches/clientMonth-{clientId}-{YYYY-MM}: 타입 없음",
  "reportCaches/monthlyUsage-{YYYY-MM}: 타입 없음",
  "reportCaches/payroll-{YYYY-MM}: 타입 없음",
  "reportCaches/selfPay-{YYYY-MM}: 타입 없음",
  "reportCaches/workerMonth-{uid}-{YYYY-MM}: 타입 없음",
  "reportCaches/{id}: 타입 없음",
  "reportSources/schedules-{YYYY-MM}: 타입 없음",
  "reportSources/{kind}-{key}: 타입 없음",
  "scheduleMutationRateLimits/signup-ip-{ipKey}: 타입 없음",
  "scheduleMutationRateLimits/{bucketId}: 타입 없음",
  "scheduleVersions/{clientId}: 타입 없음",
  "systemOperations/data-reset: 타입 없음",
];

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

/** 소절(`### …`) — 다음 제목(`#`로 시작하는 줄)까지. */
function subsectionLines(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(heading));
  if (start < 0) throw new Error(`절을 찾지 못했습니다: ${heading}`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith("#"));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

/** rules에서 문서 id를 글자로 적은 match(`/settings/teamConfig`) — 컬렉션 와일드카드와 따로 열리는 문서. */
function rulesLiteralDocuments(): string[] {
  const rules = readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
  return [...rules.matchAll(/match \/([A-Za-z]+)\/([A-Za-z]+)\s*\{/g)].map((match) => `${match[1]}/${match[2]}`).sort();
}

/** `src/app/api/**\/route.ts` → `/api/…` 경로(동적 마디 `[uid]` 그대로). */
function apiRoutes(): string[] {
  const root = path.join(repoRoot, "src/app");
  const found: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.name === "route.ts") found.push(`/${path.relative(root, directory).split(path.sep).join("/")}`);
    }
  };
  walk(path.join(root, "api"));
  return found.sort();
}

/**
 * `src/app/**\/page.tsx` → 화면 주소. 묶음 폴더 `(main)`은 주소에 들어가지 않고, 관리 화면의 `[tab]`은
 * 탭 목록(`src/features/settings/navigation.ts`의 `SETTINGS_TABS` 키)마다 한 주소로 편다. 다른 동적 마디는 표에 적을 방법을 정한 뒤 더한다.
 */
function screenAddresses(): string[] {
  const root = path.join(repoRoot, "src/app");
  const tabKeys = [...readFileSync(path.join(repoRoot, "src/features/settings/navigation.ts"), "utf8")
    .matchAll(/\{\s*key:\s*"([a-z-]+)"/g)].map((match) => match[1]);
  const found: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) { if (entry.name !== "api") walk(absolute); continue; }
      if (entry.name !== "page.tsx") continue;
      const segments = path.relative(root, directory).split(path.sep).filter((segment) => segment && !/^\(.+\)$/.test(segment));
      const address = `/${segments.join("/")}`;
      if (address === "/settings/[tab]") found.push(...tabKeys.map((key) => `/settings/${key}`));
      else found.push(address);
    }
  };
  walk(root);
  return found.sort();
}

/** 소스 파일에서 이름 붙은 상수의 초기값 안 글자 상수들(순서대로) — `const X = [...]`·`new Set([...])` 모두. */
function sourceStringConstant(file: string, name: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(path.join(repoRoot, file), "utf8"), ts.ScriptTarget.Latest, true);
  let found: string[] | null = null;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name && node.initializer) {
      const values: string[] = [];
      const collect = (inner: ts.Node) => {
        if (ts.isStringLiteral(inner)) values.push(inner.text);
        ts.forEachChild(inner, collect);
      };
      collect(node.initializer);
      found = values;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (!found) throw new Error(`${file}에 상수 ${name}이 없습니다`);
  return found;
}

const backticked = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

/** 소스 파일의 최상위·중첩 선언 이름 — 함수·변수(이름이 식별자인 것)·클래스. */
function declaredNames(file: string): Set<string> {
  const source = ts.createSourceFile(file, readFileSync(path.join(repoRoot, file), "utf8"), ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  const visit = (node: ts.Node) => {
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) names.add(node.name.text);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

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

/** 타입 선언(같은 파일에서 extends한 인터페이스 포함)의 속성 이름. */
function interfaceProperties(file: string, name: string): Set<string> {
  const source = ts.createSourceFile(file, readFileSync(path.join(repoRoot, file), "utf8"), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find((node): node is ts.InterfaceDeclaration =>
    ts.isInterfaceDeclaration(node) && node.name.text === name);
  if (!declaration) throw new Error(`${file}에 interface ${name}이 없습니다`);
  const names = new Set(declaration.members.flatMap((member) => (member.name ? [member.name.getText(source).replace(/^["']|["']$/g, "")] : [])));
  for (const clause of declaration.heritageClauses ?? []) {
    for (const base of clause.types) interfaceProperties(file, base.expression.getText(source)).forEach((property) => names.add(property));
  }
  return names;
}

/** '타입 대응' 표 — 문서 키(`users`·`settings/teamConfig`·`workerAvailability/weekly`) → 타입 이름·파일(없으면 null). */
function typeTable(text: string): Map<string, { type: string; file: string } | null> {
  const [, ...rows] = tableRows(sectionLines(text, TYPE_SECTION));
  return new Map(rows.map((cells) => {
    const [key] = backticked(cells[0]);
    const [type] = backticked(cells[1]);
    const [file] = backticked(cells[2]);
    return [key, type && file ? { type, file } : null] as const;
  }));
}

/**
 * 필드 표 첫 칸의 백틱 이름 → 문서 키별 최상위 필드. `컬렉션.필드`(중첩·`{키}`·`[]`는 최상위만), `컬렉션/문서.필드`,
 * 같은 칸의 맨 이름은 앞 이름의 문서를 잇는다. 문서가 여럿인 컬렉션(`workerAvailability`)은 둘째 마디가 문서 이름이면 그 문서, 아니면 전부.
 */
function dictionaryFields(text: string, documentKeys: readonly string[]): Map<string, Set<string>> {
  const fields = new Map<string, Set<string>>();
  const add = (keys: readonly string[], field: string) => keys.forEach((key) => fields.set(key, (fields.get(key) ?? new Set()).add(field)));
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    const header = tableRows([line])[0];
    if (!header || header[0] !== "필드" || (lines[index - 1] ?? "").trimStart().startsWith("|")) return;
    for (let next = index + 1; next < lines.length && lines[next].trimStart().startsWith("|"); next += 1) {
      const cells = tableRows([lines[next]])[0];
      if (!cells) continue;
      let current: string[] = [];
      for (const token of backticked(cells[0])) {
        const segments = token.split(".");
        if (segments.length === 1) { add(current, token.replace(/\[\]$/, "")); continue; }
        const [head, second, third] = segments;
        if (head.includes("/")) { current = [head]; add(current, second.replace(/\[\]$/, "")); continue; }
        const documents = documentKeys.filter((key) => key.startsWith(`${head}/`));
        if (!documents.length) { current = [head]; add(current, second.replace(/\[\]$/, "")); continue; }
        const named = documents.find((key) => key === `${head}/${second}`);
        current = named ? [named] : documents;
        add(current, (named ? third : second).replace(/\[\]$/, ""));
      }
    }
  });
  return fields;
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

  it("④ 필드 표의 필드가 타입의 속성과 같다(지금 어긋난 곳은 KNOWN_FIELD_GAPS)", () => {
    const gaps: string[] = [];
    const unknownDocuments: string[] = [];
    for (const name of FIELD_DICTIONARIES) {
      const dictionary = documents.find((document) => document.name === name);
      expect(dictionary, `${name}가 없습니다`).toBeDefined();
      const types = typeTable(dictionary!.text);
      expect(types.size, `${name}에 '${TYPE_SECTION}' 표가 없습니다`).toBeGreaterThan(0);
      const fields = dictionaryFields(dictionary!.text, [...types.keys()]);
      for (const [key, target] of types) {
        if (!target) { gaps.push(`${key}: 타입 없음`); continue; }
        const listed = fields.get(key) ?? new Set<string>();
        const declared = interfaceProperties(target.file, target.type);
        // 타입의 `id`는 문서 id다(저장 필드가 아니다) — 사전에 필드로 적었을 때만 대조한다.
        if (!listed.has("id")) declared.delete("id");
        [...listed].filter((field) => !declared.has(field)).forEach((field) => gaps.push(`${key}.${field}: 타입에 없음`));
        [...declared].filter((field) => !listed.has(field)).forEach((field) => gaps.push(`${key}.${field}: 사전에 없음`));
      }
      unknownDocuments.push(...[...fields.keys()].filter((key) => !types.has(key)).map((key) => `${name}: ${key}`));
    }
    expect(unknownDocuments, "'타입 대응' 표에 없는 문서의 필드 표").toEqual([]);
    expect(gaps.sort(), "필드 표 ↔ 타입 차이 — 고쳤으면 KNOWN_FIELD_GAPS에서 지우고, 새로 생겼으면 사전이나 타입을 고친다").toEqual([...KNOWN_FIELD_GAPS].sort());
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

  it("⑥ 권한표의 행이 rules의 컬렉션과 실제 API 라우트를 빠짐없이 싣는다(D3-01)", () => {
    const permission = documents.find((document) => document.name === PERMISSION_DOCUMENT);
    expect(permission, `${PERMISSION_DOCUMENT}가 없습니다`).toBeDefined();
    const collectionDictionary = documents.find((document) => document.name === COLLECTION_DICTIONARY)!;
    const [, ...collectionRows] = tableRows(sectionLines(collectionDictionary.text, COLLECTION_SECTION));
    const allCollections = [...new Set(collectionRows.map((cells) => backticked(cells[0])[0]).filter(Boolean))].sort();

    const [, ...readRows] = tableRows(subsectionLines(permission!.text, RULES_READ_SECTION));
    const readTokens = readRows.flatMap((cells) => backticked(cells[0]));
    const readCollections = [...new Set(readTokens.map((token) => token.split("/")[0]))].sort();
    expect(readCollections, "'브라우저 직접 읽기' 표의 컬렉션 = 전체 컬렉션 표").toEqual(allCollections);
    expect(rulesLiteralDocuments().filter((document) => !readTokens.includes(document)), "rules가 따로 여는 문서가 표에 없다").toEqual([]);

    // 소절 안의 표 가운데 라우트 표(머리 첫 칸 '묶음')만 — 인증 경계 표의 경로는 세지 않는다.
    const apiRows = tableRows(subsectionLines(permission!.text, SERVER_API_SECTION)).reduce<{ inTable: boolean; rows: string[][] }>(
      (state, cells) => (cells[0] === "묶음" ? { inTable: true, rows: state.rows } : cells[0] === "경계" ? { inTable: false, rows: state.rows }
        : state.inTable ? { inTable: true, rows: [...state.rows, cells] } : state),
      { inTable: false, rows: [] },
    ).rows;
    expect(apiRows.length, "'서버 API' 소절에 머리 첫 칸이 '묶음'인 라우트 표가 없습니다").toBeGreaterThan(0);
    const listedRoutes = [...new Set(apiRows.flatMap((cells) => cells.flatMap(backticked)).filter((token) => token.startsWith("/api/")))].sort();
    expect(listedRoutes, "'서버 API' 표의 경로 = src/app/api의 라우트").toEqual(apiRoutes());
  });

  it("⑦ 코드표의 코드가 정본 상수와 같다 — 순서까지(D5-01)", () => {
    const codeTable = documents.find((document) => document.name === CODE_TABLE_DOCUMENT);
    expect(codeTable, `${CODE_TABLE_DOCUMENT}가 없습니다`).toBeDefined();
    const expected: Record<string, readonly string[]> = {
      "### 서비스": SERVICE_NAMES,
      "### 역할": ALL_ROLES,
      "### 직원 근태 유형": STAFF_ATTENDANCE_TYPES,
      "### 주거코치 하루 유형": sourceStringConstant("src/domain/coach/houseCoachValidation.ts", "DAY_TYPES"),
      "### 패턴 공휴일 처리": sourceStringConstant("src/domain/voucher/patternHolidayPolicy.ts", "PATTERN_HOLIDAY_POLICIES"),
    };
    for (const [heading, codes] of Object.entries(expected)) {
      const [, ...rows] = tableRows(subsectionLines(codeTable!.text, heading));
      const listed = rows.map((cells) => backticked(cells[0])[0]).filter(Boolean);
      expect(listed, `${CODE_TABLE_DOCUMENT} ${heading} 표의 코드 = 정본 상수(순서까지)`).toEqual([...codes]);
    }
  });

  it("⑧ 지표·규칙 표의 '정본 함수' 칸 — `경로` 뒤 이름이 그 파일에 선언돼 있다(D6-01)", () => {
    const metrics = documents.find((document) => document.name === METRIC_DOCUMENT);
    expect(metrics, `${METRIC_DOCUMENT}가 없습니다`).toBeDefined();
    const problems: string[] = [];
    let checked = 0;
    const lines = metrics!.text.split("\n");
    lines.forEach((line, index) => {
      const header = tableRows([line])[0];
      if (!header || (lines[index - 1] ?? "").trimStart().startsWith("|")) return;
      const column = header.indexOf(CANONICAL_COLUMN);
      if (column < 0) return;
      for (let next = index + 1; next < lines.length && lines[next].trimStart().startsWith("|"); next += 1) {
        const cells = tableRows([lines[next]])[0];
        if (!cells) continue;
        const [id = cells[0]] = backticked(cells[0]);
        let file: string | null = null;
        for (const token of backticked(cells[column] ?? "")) {
          if (SOURCE_FILE.test(token)) { file = token; continue; }
          if (!file) { problems.push(`${id}: 경로 없이 이름만 — ${token}`); continue; }
          if (!declaredNames(file).has(token)) problems.push(`${id}: ${file}에 ${token} 선언이 없다`);
          checked += 1;
        }
      }
    });
    expect(checked, "대조한 이름이 없다 — 표 머리의 '정본 함수' 칸을 찾지 못했다").toBeGreaterThan(0);
    expect(problems, "정본 함수 칸의 이름 — 코드에서 이름을 바꿨으면 문서도 고친다").toEqual([]);
  });
  it("⑨ 화면 목록의 주소가 실제 화면과 같고, 화면이 읽고 부르는 API가 실제 라우트다(D9-01)", () => {
    const screens = documents.find((document) => document.name === SCREEN_DOCUMENT);
    expect(screens, `${SCREEN_DOCUMENT}가 없습니다`).toBeDefined();
    const [header, ...rows] = tableRows(sectionLines(screens!.text, SCREEN_SECTION));
    expect(header?.[0], "화면 목록 표의 첫 칸은 '주소'").toBe("주소");
    const listed = rows.map((cells) => backticked(cells[0])[0]).filter(Boolean).sort();
    expect(listed, "화면 목록의 주소 = src/app의 page 주소(관리 화면은 탭마다)").toEqual(screenAddresses());

    const columns = SCREEN_API_COLUMNS.map((name) => header!.indexOf(name));
    expect(columns.every((column) => column >= 0), `화면 목록 표에 ${SCREEN_API_COLUMNS.join("·")} 칸이 있다`).toBe(true);
    const routes = new Set(apiRoutes());
    const mentioned = rows.flatMap((cells) => columns.flatMap((column) => backticked(cells[column] ?? "")))
      .flatMap((token) => [...token.matchAll(/\/api\/[A-Za-z0-9_\-\[\]/]+/g)].map((match) => match[0]));
    expect(mentioned.length, "화면 목록에 API 경로가 없다").toBeGreaterThan(0);
    expect([...new Set(mentioned.filter((route) => !routes.has(route)))], "화면 목록의 API 경로 = src/app/api의 라우트").toEqual([]);
  });
});
