// src/architecture/initial-load.test.ts
// 첫 로드에 Firestore를 싣지 않는 화면(U01 · B4-007) — 정적 import 그래프로 막는다.
//
// 루트 레이아웃은 모든 화면을 감싸고(`features/app-shell/AppProviders` → `lib/auth-context`), 로그인·가입·약관·초기 설정·
// 비밀번호 변경·사용 설명서는 근무 데이터를 그리지 않는다. 이 화면들이 정적으로 닿는 파일 어디에서든 Firestore를 import하면
// 첫 로드에 Firestore SDK(≈110kB gzip)가 다시 실린다 — 빌드는 통과한다. 루트 레이아웃 청크는 Next 빌드 표의 라우트 크기에 들어가지
// 않아, 빌드 뒤에는 번들 예산의 레이아웃 포함 수치(`withLayouts`, scripts/bundle-budget-core.js)가 크기로 잡는다. 이 테스트는 빌드 없이
// 어느 파일이 싣는지까지 짚는다. 사용자 문서를 읽는 auth-context는 `import()`로 부른다.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = path.join(process.cwd(), "src");

/** 정적으로 실리는 지정자 — `import()`·`next/dynamic`은 빼고, 타입만 가져오는 import·export도 뺀다(컴파일 때 지워진다). */
function staticSpecifiersOf(source: string): string[] {
  const found: string[] = [];
  // 가져오는 이름 자리에는 이름·`*`·`as`·중괄호·쉼표만 온다 — 함수 선언(`export function …`)에서 다음 `from`까지 건너뛰지 않게.
  const declarations = /^\s*(import|export)\s+(type\s+)?([\w$*\s{},]*?)\s*from\s*["']([^"']+)["']/gm;
  for (const match of source.matchAll(declarations)) {
    const [, , typeOnly, clause, specifier] = match;
    if (typeOnly) continue;
    const named = clause.match(/^\{([\s\S]*)\}$/);
    if (named) {
      const parts = named[1].split(",").map((part) => part.trim()).filter(Boolean);
      if (parts.length > 0 && parts.every((part) => part.startsWith("type "))) continue;
    }
    found.push(specifier);
  }
  for (const match of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) found.push(match[1]);
  return found;
}

function resolveSourceFile(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(sourceRoot, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile() && /\.(ts|tsx)$/.test(candidate)) return candidate;
  }
  return null;
}

const srcPath = (file: string) => path.relative(sourceRoot, file).split(path.sep).join("/");

/** 진입 파일에서 정적 import로 닿는 src 파일 전부와, 그 파일들이 정적으로 import하는 패키지 지정자. */
function staticClosure(entry: string): { files: Set<string>; packages: Map<string, string> } {
  const files = new Set<string>();
  const packages = new Map<string, string>();
  const queue = [path.join(sourceRoot, entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (files.has(srcPath(file))) continue;
    files.add(srcPath(file));
    for (const specifier of staticSpecifiersOf(readFileSync(file, "utf8"))) {
      const resolved = resolveSourceFile(file, specifier);
      if (resolved) queue.push(resolved);
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/") && !packages.has(specifier)) packages.set(specifier, srcPath(file));
    }
  }
  return { files, packages };
}

/** 첫 로드에 Firestore를 싣지 않는 진입점 — 루트 틀(모든 화면)과 근무 데이터를 그리지 않는 화면. */
const LIGHT_ENTRIES = [
  "app/layout.tsx",
  "app/(main)/layout.tsx",
  "app/login/page.tsx",
  "app/signup/page.tsx",
  "app/terms/page.tsx",
  "app/setup/page.tsx",
  "app/change-password/page.tsx",
  "app/(main)/help/page.tsx",
];

describe("첫 로드 — Firestore 지연 로드(U01)", () => {
  it.each(LIGHT_ENTRIES)("%s 는 Firestore를 정적으로 싣지 않는다", (entry) => {
    const { files, packages } = staticClosure(entry);
    expect([...files].filter((file) => file === "lib/firestore.ts"), "lib/firestore를 정적으로 import하는 경로가 있다").toEqual([]);
    const firestorePackages = [...packages].filter(([specifier]) => specifier.startsWith("firebase/firestore") || specifier.startsWith("@firebase/firestore"));
    expect(firestorePackages.map(([specifier, from]) => `${from}: ${specifier}`)).toEqual([]);
  });

  it("검사기가 실제로 그래프를 따라간다 — 근무표는 서비스로 Firestore를 정적으로 싣는다(대조군)", () => {
    const { files } = staticClosure("app/(main)/calendar/page.tsx");
    expect(files.has("lib/firestore.ts")).toBe(true);
    expect(staticClosure("app/layout.tsx").files.has("lib/auth-context.tsx")).toBe(true);
  });

  it("타입만 가져오는 import·동적 import는 정적 그래프에 넣지 않는다", () => {
    expect(staticSpecifiersOf([
      'import type { A } from "./a";',
      'import { type B, type C } from "./b";',
      'export type { D } from "./d";',
      'const lazy = () => import("./e");',
      'import { f, type G } from "./f";',
      'import "./g.css";',
      'export { h } from "./h";',
      'export function i() { return 1; }',
      '// 설명문의 x from "./j"는 import가 아니다',
    ].join("\n"))).toEqual(["./f", "./h", "./g.css"]);
  });
});
