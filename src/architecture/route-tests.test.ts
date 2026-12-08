// src/architecture/route-tests.test.ts
// **라우트 테스트 래칫**(3-5 A3-008) — 서버 API의 핸들러마다 그 메서드를 부르는 테스트가 있어야 한다.
// 종합 분석(2026-10-28) 때 라우트 핸들러 테스트가 없는 경로가 20개였고(A3-005·A3-006·A3-008), 계정 경계의 겸직 탈취(A3-001)가 그
// 공백에서 살아남았다. 3-5에서 채운 뒤 다시 비지 않게 막는다.
//  - 핸들러(`src/server/routes/**.ts`)마다 같은 경로의 어댑터(`src/app/api/**/route.ts`)가 있고 같은 HTTP 메서드만 재export한다(반대도).
//  - 핸들러의 HTTP 메서드마다, 그 메서드를 핸들러나 어댑터에서 **이름으로 import하는 테스트**(src·tests 아래 `*.test.ts(x)` — 에뮬레이터
//    통합 테스트 포함)가 하나 이상 있다. 테스트 파일 이름·위치는 묻지 않는다 — 역할 행렬(`*.access.test.ts`)이 여러 라우트를 함께 불러도 된다.
//  - 아직 테스트가 없는 메서드는 `UNTESTED_ROUTE_METHODS`에 적는다 — 래칫이라 실제와 **정확히 같아야** 한다. 테스트를 붙이면 목록에서
//    지워야 통과하고, 새 라우트·메서드는 목록에 넣지 말고 테스트를 함께 쓴다.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const sourceRoot = path.join(repoRoot, "src");
const handlerRoot = path.join(sourceRoot, "server", "routes");
const adapterRoot = path.join(sourceRoot, "app", "api");

/**
 * 테스트가 하나도 부르지 않는 핸들러 메서드(`경로 메서드` — 경로는 `src/server/routes` 기준, 확장자 없음).
 * 3-5(2026-11-24)에서 마지막 23개(공휴일 키·주거코치 설정·월 시급·단가·근태·팀·할 일 삭제·완료·패턴·초기화·계정 사용 중지·가입 승인·
 * 불일치 점검·최초 설정)에 테스트를 붙여 **지금은 비어 있다**. 넣기 전에 테스트를 먼저 쓰고, 넣으면 이 주석의 "비어 있다"도 함께 고친다.
 */
const UNTESTED_ROUTE_METHODS: readonly string[] = [];

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function filesUnder(directory: string, pattern: RegExp): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesUnder(absolutePath, pattern);
    return pattern.test(entry.name) ? [absolutePath] : [];
  });
}

const slash = (file: string) => file.split(path.sep).join("/");
const isTestFile = (file: string) => /\.test\.tsx?$/.test(file);

/** 핸들러 경로 키 — `src/server/routes/admin/users/[uid].ts` → `admin/users/[uid]`. */
const handlerKey = (file: string) => slash(path.relative(handlerRoot, file)).replace(/\.ts$/, "");
/** 어댑터 경로 키 — `src/app/api/admin/users/[uid]/route.ts` → `admin/users/[uid]`. */
const adapterKey = (file: string) => slash(path.relative(adapterRoot, path.dirname(file)));

function exportedMethods(source: string): string[] {
  const declared = HTTP_METHODS.filter((method) => new RegExp(`^export\\s+(?:async\\s+)?(?:function|const)\\s+${method}\\b`, "m").test(source));
  const reexported = [...source.matchAll(/^export\s*\{([^}]*)\}/gm)]
    .flatMap((match) => match[1].split(",").map((name) => name.trim().split(/\s+as\s+/).pop()!.trim()))
    .filter((name): name is (typeof HTTP_METHODS)[number] => (HTTP_METHODS as readonly string[]).includes(name));
  return [...new Set([...declared, ...reexported])].sort();
}

/** 별칭(`@/`)·상대 경로를 실제 파일로. 패키지·풀리지 않는 경로는 null. */
function resolveSpecifier(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(sourceRoot, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** 테스트 파일들이 이름으로 import한 것 — 파일 → 이름 집합. `import { GET as foo, type X } from "…"`. */
function namedImportsByFile(testFiles: string[]): Map<string, Set<string>> {
  const imported = new Map<string, Set<string>>();
  for (const testFile of testFiles) {
    const source = readFileSync(testFile, "utf8");
    for (const match of source.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
      const target = resolveSpecifier(testFile, match[2]);
      if (!target) continue;
      const names = imported.get(target) ?? new Set<string>();
      match[1].split(",")
        .map((name) => name.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim())
        .filter(Boolean)
        .forEach((name) => names.add(name));
      imported.set(target, names);
    }
  }
  return imported;
}

const handlerFiles = filesUnder(handlerRoot, /\.ts$/).filter((file) => !isTestFile(file));
const adapterFiles = filesUnder(adapterRoot, /^route\.ts$/);

describe("route tests ratchet", () => {
  it("pairs every server/routes handler with an app/api adapter that re-exports the same methods", () => {
    const handlers = new Map(handlerFiles.map((file) => [handlerKey(file), file]));
    const adapters = new Map(adapterFiles.map((file) => [adapterKey(file), file]));
    const violations: string[] = [];
    for (const [key, file] of handlers) {
      const adapter = adapters.get(key);
      if (!adapter) {
        violations.push(`${key}: app/api/${key}/route.ts 어댑터가 없다`);
        continue;
      }
      const source = readFileSync(adapter, "utf8");
      if (!source.includes(`from "@/server/routes/${key}"`)) violations.push(`${key}: 어댑터가 같은 경로의 핸들러를 가리키지 않는다`);
      const handlerMethods = exportedMethods(readFileSync(file, "utf8"));
      const adapterMethods = exportedMethods(source);
      if (handlerMethods.length === 0) violations.push(`${key}: HTTP 메서드를 export하지 않는다`);
      if (handlerMethods.join() !== adapterMethods.join()) violations.push(`${key}: 핸들러 ${handlerMethods} ≠ 어댑터 ${adapterMethods}`);
    }
    for (const key of adapters.keys()) {
      if (!handlers.has(key)) violations.push(`app/api/${key}/route.ts: server/routes/${key}.ts 핸들러가 없다`);
    }
    expect(handlers.size).toBeGreaterThan(30);
    expect(violations).toEqual([]);
  });

  it("calls every handler method from at least one test (ratchet — the exception list must equal reality)", () => {
    const testFiles = [...filesUnder(sourceRoot, /\.test\.tsx?$/), ...filesUnder(path.join(repoRoot, "tests"), /\.test\.tsx?$/)];
    const imported = namedImportsByFile(testFiles);
    const untested = handlerFiles.flatMap((file) => {
      const key = handlerKey(file);
      const adapter = path.join(adapterRoot, ...key.split("/"), "route.ts");
      const names = new Set([...(imported.get(file) ?? []), ...(imported.get(adapter) ?? [])]);
      return exportedMethods(readFileSync(file, "utf8")).filter((method) => !names.has(method)).map((method) => `${key} ${method}`);
    }).sort();

    expect(untested, "테스트가 없는 핸들러 메서드 — 테스트를 쓰거나(권장) UNTESTED_ROUTE_METHODS를 실제와 맞추세요").toEqual([...UNTESTED_ROUTE_METHODS].sort());
  });
});
