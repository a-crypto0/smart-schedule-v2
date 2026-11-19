import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { functionLengthRatchet, measureFunctionLengths } from "./functionLengths";
import { FUNCTION_LENGTH_LIMIT, LONG_FUNCTIONS } from "./longFunctions";

const sourceRoot = path.join(process.cwd(), "src");

function filesUnder(relativeDirectory: string, extensionPattern = /\.(ts|tsx)$/): string[] {
  const directory = path.join(sourceRoot, relativeDirectory);
  // 디렉터리를 옮기면 "경계 위반"이 아니라 테스트 자체가 throw하던 것을 막는다.
  if (!existsSync(directory)) {
    throw new Error(`아키텍처 규칙이 가리키는 디렉터리가 없습니다: src/${relativeDirectory}. 규칙을 함께 갱신하세요.`);
  }
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return filesUnder(path.relative(sourceRoot, absolutePath), extensionPattern);
    }
    return extensionPattern.test(entry.name) ? [absolutePath] : [];
  });
}

/**
 * 소스가 가져오는 모듈 지정자 전부 — 정적 `from`(export … from 포함)·부수효과 import·동적 `import()`·`require`.
 * 정적 `from`만 보면 동적 import와 부수효과 import로 규칙이 우회된다(A7-023).
 */
function moduleSpecifiersOf(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /^\s*import\s+["']([^"']+)["']/gm,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

/** 패키지 import의 패키지 이름(`firebase/firestore` → `firebase`, `@dnd-kit/core` → 그대로). 경로 import면 null. */
function packageNameOf(specifier: string): string | null {
  if (isPathSpecifier(specifier)) return null;
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** 경로 import(별칭 `@/`·상대 `.`)인가. 나머지는 패키지다. */
function isPathSpecifier(specifier: string): boolean {
  return specifier.startsWith("@/") || specifier.startsWith(".");
}

/** 경로 import를 실제 파일로 푼다(src 밖이어도). 패키지이거나 파일이 없으면 null. */
function resolvePathFile(fromFile: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = path.join(sourceRoot, specifier.slice("@/".length));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function isInsideSource(file: string): boolean {
  return !path.relative(sourceRoot, file).startsWith("..");
}

/**
 * 별칭·상대 경로를 src 안의 실제 파일로 푼다. 패키지·src 밖·풀리지 않는 경로면 null —
 * 그런 경로는 아래 레이어·순환 규칙이 보지 못하므로 "경로 import는 src 안 파일로 풀린다" 규칙이 따로 막는다.
 */
function resolveImport(fromFile: string, specifier: string): string | null {
  const resolved = resolvePathFile(fromFile, specifier);
  return resolved && isInsideSource(resolved) ? resolved : null;
}

/** src 기준 상대 경로(구분자 `/`). */
function srcPath(file: string): string {
  return path.relative(sourceRoot, file).split(path.sep).join("/");
}

/** 레이어 안의 파일이 가져오는 src 파일들(별칭·상대 경로 모두 풀어서). */
function resolvedImportsOf(file: string): string[] {
  return moduleSpecifiersOf(sourceOf(file)).flatMap((specifier) => {
    const resolved = resolveImport(file, specifier);
    return resolved ? [resolved] : [];
  });
}

function isTestFile(file: string): boolean {
  return /\.test\.tsx?$/.test(file);
}

const sourceCache = new Map<string, string>();
function sourceOf(file: string) {
  let source = sourceCache.get(file);
  if (source === undefined) {
    source = readFileSync(file, "utf8");
    sourceCache.set(file, source);
  }
  return source;
}

function lineCount(file: string) {
  return sourceOf(file).split(/\r?\n/).length;
}

/**
 * 주석 줄을 걷어낸 소스. 설명문이 예로 든 경로(`/api/*` 같은)를 실제 호출로 세지 않기 위한 것이다.
 * 줄 전체가 주석인 경우만 지운다 — `"https://…"` 안의 `//`를 자르지 않으려는 의도다.
 */
function codeLinesOf(file: string): string {
  return sourceOf(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return !trimmed.startsWith("//") && !trimmed.startsWith("*");
    })
    .join("\n");
}

/** 코드가 부르는 `/api/...` 경로를 문자열·템플릿 리터럴에서 뽑는다. 쿼리스트링은 뗀다. */
function apiPathsIn(source: string): string[] {
  return [...source.matchAll(/["'`](\/api\/[^"'`]*)["'`]/g)]
    .map((match) => match[1].split("?")[0].replace(/\/$/, ""))
    .map((route) => route.slice("/api/".length))
    .filter((route) => route.length > 0);
}

/**
 * 값을 끼워 넣는 자리(`${id}`)는 라우트에서도 파라미터(`[id]`)여야 한다.
 * 그렇지 않은데 보간했다면 경로를 만들어내고 있다는 뜻이고, 그게 바로 아래 회귀의 원인이다.
 */
function matchesRoute(requested: string[], route: string[]): boolean {
  if (requested.length !== route.length) return false;
  return requested.every((segment, index) =>
    segment.includes("${") ? route[index].startsWith("[") : segment === route[index],
  );
}

/** 방향 그래프의 순환을 `a → b → a` 꼴 문자열로 모은다. */
function findCycles(graph: Map<string, string[]>): string[] {
  const state = new Map<string, "visiting" | "done">();
  const cycles: string[] = [];
  const walk = (node: string, trail: string[]) => {
    if (state.get(node) === "done") return;
    if (state.get(node) === "visiting") {
      cycles.push([...trail.slice(trail.indexOf(node)), node].join(" → "));
      return;
    }
    state.set(node, "visiting");
    for (const next of graph.get(node) ?? []) walk(next, [...trail, node]);
    state.set(node, "done");
  };
  for (const node of graph.keys()) walk(node, []);
  return cycles;
}

/**
 * 래칫: 지금 있는 위반만 허용하고, 새 위반과 이미 사라진 예외를 모두 실패로 낸다.
 * 예외를 고쳤으면 목록에서도 지워야 한다 — 남겨 두면 같은 위반이 다시 들어와도 통과한다.
 */
function ratchet(violations: string[], allowed: readonly string[]) {
  return {
    unexpected: violations.filter((violation) => !allowed.includes(violation)),
    resolved: allowed.filter((entry) => !violations.includes(entry)),
  };
}

// ── 레이어 허용표(양성 규칙) ───────────────────────────────────────────────
// "이 레이어는 이 레이어들만 import할 수 있다". 같은 레이어 안은 자유(순환은 아래 규칙이 막는다).
// 금지 목록은 새 방향을 놓친다 — 규칙이 아예 없던 방향 9종이 그 결과였다(B1-005).
// 새 방향이 정말 필요하면 여기에 적고 이유를 남긴다. 역방향이 필요하면 콜백 등록으로 뒤집는다.
const LAYER_IMPORTS: Record<string, readonly string[]> = {
  // app은 lib을 직접 읽지 않는다 — 루트 레이아웃은 `features/app-shell/AppProviders`로 로그인 상태를 감싼다
  // (AuthProvider를 바로 감싸면 로그아웃 정리·구독 토스트 등록이 빠진다 — 아래 AppProviders 규칙).
  app: ["features", "server"],
  features: ["components", "services", "domain", "lib", "utils", "types", "constants"],
  // components는 화면 슬라이스·I/O·서버를 모른다 — 필요한 값은 props로 받는다.
  components: ["domain", "utils", "types", "constants"],
  services: ["domain", "lib", "utils", "types", "constants"],
  lib: ["domain", "types", "constants"],
  utils: ["domain", "types", "constants"],
  server: ["domain", "types", "constants"],
  domain: ["types", "constants"],
  constants: ["types"],
  types: [],
};

/** 테스트 파일만 더 가져갈 수 있는 레이어 — 서버 라우트 테스트가 `app/api` 어댑터를 그대로 부른다. */
const TEST_LAYER_IMPORTS: Record<string, readonly string[]> = {
  server: ["app"],
};

/**
 * 지금 남아 있는 레이어 역방향. 해소하면 여기서 지운다. 새로 넣기 전에 콜백 등록으로 뒤집을 수 없는지 먼저 본다 —
 * lib → services(로그아웃 때 대상자-월 캐시 정리)는 `registerLogoutCleanup`으로 뒤집었다(A4-024).
 */
const LAYER_EXCEPTIONS: readonly string[] = [];

// ── 레이어별 패키지 정책 ──────────────────────────────────────────────────
// allow: 이 패키지만(양성). deny: 이 패키지는 안 됨. 테스트 파일은 TEST_PACKAGES를 더 쓸 수 있다.
// 이름 끝이 `:`이면 접두어(`node:`)로 본다.
const PACKAGE_POLICY: Record<string, { allow?: readonly string[]; deny?: readonly string[] }> = {
  // 순수 규칙 — 프레임워크·SDK·UI 라이브러리 무관.
  domain: { allow: [] },
  types: { allow: [] },
  constants: { allow: [] },
  // UI 의존 없는 브라우저 유틸.
  utils: { allow: [] },
  // firebase-admin은 server/firebase만(아래 규칙). 브라우저 SDK(firebase)·React는 들어오지 않는다.
  server: { allow: ["next", "node:", "firebase-admin"] },
  // 브라우저 I/O — UI 라이브러리(react·토스트)는 화면 쪽이다.
  services: { allow: ["firebase"] },
  lib: { allow: ["firebase", "react"] },
  components: { allow: ["react", "react-dom", "next", "clsx"] },
  features: { deny: ["firebase", "firebase-admin", "@firebase", "@google-cloud"] },
  app: { deny: ["firebase", "firebase-admin", "@firebase", "@google-cloud"] },
};
const TEST_PACKAGES: readonly string[] = ["vitest", "@testing-library/react", "node:"];

/**
 * 지금 남아 있는 패키지 정책 위반. 해소하면 여기서 지운다.
 * utils의 구독 오류 토스트(react-hot-toast)는 화면이 `onSubscriptionError`로 등록하게 뒤집었다(A4-024).
 */
const PACKAGE_EXCEPTIONS: readonly string[] = [];

function packageMatches(name: string, entries: readonly string[]): boolean {
  return entries.some((entry) => (entry.endsWith(":") ? name.startsWith(entry) : name === entry));
}

// ── domain 디렉터리 층(DAG) ───────────────────────────────────────────────
// 낮은 층은 높은 층을 import하지 않는다. 같은 층 안은 순환만 없으면 된다(예: coach → payroll).
// 새 공용 함수는 모든 소비처보다 아래 층에 둔다(B1 §7). 새 디렉터리는 여기서 층을 정해야 테스트가 통과한다.
// 테스트 파일은 뺀다 — 여러 층을 함께 돌려 보는 테스트(예: 확장형 이월을 바우처 계산까지)는 실행 의존을 만들지 않는다.
const DOMAIN_LAYERS: Record<string, number> = {
  // 바닥 — 다른 domain 디렉터리를 보지 않는다.
  shared: 0, service: 0, team: 0, audit: 0,
  // 핵심 규칙.
  schedule: 1, client: 1, availability: 1, access: 1, admin: 1,
  // 응용(바우처·급여·코치·시나리오).
  voucher: 2, payroll: 2, coach: 2, scenario: 2,
  // 자동 생성·AI 조정 — 맨 위.
  roster: 3,
};

// ── features 슬라이스 방향(DAG) ────────────────────────────────────────────
// 슬라이스끼리는 여기 적은 방향으로만, 그리고 상대 슬라이스의 **루트 파일**(공개 진입점)만 가져간다.
// 표는 실제와 같아야 한다 — 새 방향을 만들거나 마지막 import를 지우면 표도 고친다.
// 관리 화면 목록(settings/navigation)·근무표 주소(calendar/calendarLaunch)·주거코치 편집 창(coach)이 공유 지점이다.
const SLICE_DEPENDENCIES: Record<string, readonly string[]> = {
  access: [],
  "app-shell": ["help", "settings"],
  calendar: ["coach", "settings"],
  coach: [],
  dashboard: ["calendar", "settings"],
  help: ["calendar", "settings"],
  settings: ["coach"],
};

/** 레이어 규칙 대상 파일 — `src/architecture`(이 테스트)는 제외한다. */
function layeredFiles(): string[] {
  return filesUnder(".").filter((file) => !srcPath(file).startsWith("architecture/"));
}

describe("architecture boundaries", () => {
  it("keeps shared components limited to layout and generic UI", () => {
    const componentRoot = path.join(sourceRoot, "components");
    const directories = readdirSync(componentRoot)
      .filter((entry) => statSync(path.join(componentRoot, entry)).isDirectory())
      .sort();

    expect(directories).toEqual(["layout", "ui"]);
  });

  it("keeps every layer importing only the layers its allow table names", () => {
    const layers = readdirSync(sourceRoot).filter((entry) => statSync(path.join(sourceRoot, entry)).isDirectory() && entry !== "architecture");
    // 새 최상위 디렉터리는 허용표에 자리를 정해야 한다(표 밖이면 아무 규칙도 받지 않는다).
    expect(layers.filter((layer) => !(layer in LAYER_IMPORTS))).toEqual([]);

    const violations = layeredFiles().flatMap((file) => {
      const from = srcPath(file);
      const fromLayer = from.split("/")[0];
      const allowed = [...LAYER_IMPORTS[fromLayer], ...(isTestFile(file) ? TEST_LAYER_IMPORTS[fromLayer] ?? [] : [])];
      return resolvedImportsOf(file)
        .map(srcPath)
        .filter((to) => {
          const toLayer = to.split("/")[0];
          return toLayer !== fromLayer && !allowed.includes(toLayer);
        })
        .map((to) => `${from} → ${to}`);
    });

    const { unexpected, resolved } = ratchet([...new Set(violations)], LAYER_EXCEPTIONS);
    expect(unexpected, "허용표에 없는 레이어 방향").toEqual([]);
    expect(resolved, "해소된 예외 — LAYER_EXCEPTIONS에서 지우세요").toEqual([]);
  });

  it("keeps every path import resolving to a file inside src", () => {
    // 레이어·패키지·순환 규칙은 src 안으로 풀린 경로만 본다. src 밖으로 나가는 상대 경로
    // (예: domain이 `../../../scripts/lib/firebaseAdmin`)나 풀리지 않는 경로(예: `./x.js` → x.ts)는
    // 어느 규칙에도 걸리지 않아, domain에 firebase-admin이 들어와도 통과했다. 예외는 두지 않는다.
    const violations = layeredFiles().flatMap((file) =>
      moduleSpecifiersOf(sourceOf(file))
        .filter(isPathSpecifier)
        .filter((specifier) => resolveImport(file, specifier) === null)
        .map((specifier) => `${srcPath(file)} → ${specifier} (${resolvePathFile(file, specifier) ? "outside src" : "unresolved"})`));

    expect([...new Set(violations)]).toEqual([]);
  });

  it("keeps each layer within its package policy (domain is framework- and SDK-free)", () => {
    const violations = layeredFiles().flatMap((file) => {
      const from = srcPath(file);
      const policy = PACKAGE_POLICY[from.split("/")[0]];
      if (!policy) return [];
      return moduleSpecifiersOf(sourceOf(file))
        .map(packageNameOf)
        .filter((name): name is string => name !== null)
        .filter((name) => !(isTestFile(file) && packageMatches(name, TEST_PACKAGES)))
        .filter((name) => (policy.allow ? !packageMatches(name, policy.allow) : packageMatches(name, policy.deny ?? [])))
        .map((name) => `${from}: ${name}`);
    });

    const { unexpected, resolved } = ratchet([...new Set(violations)], PACKAGE_EXCEPTIONS);
    expect(unexpected, "레이어 패키지 정책 위반").toEqual([]);
    expect(resolved, "해소된 예외 — PACKAGE_EXCEPTIONS에서 지우세요").toEqual([]);
  });

  it("keeps the Admin SDK behind server/firebase", () => {
    // 라우트가 firebase-admin을 직접 부르면 SDK 교체·에뮬레이터 분기가 여러 곳으로 흩어진다(A3-041).
    // `@/server/firebase/firestore`가 FieldPath·FieldValue를 다시 내보낸다.
    const violations = layeredFiles()
      .filter((file) => !srcPath(file).startsWith("server/firebase/"))
      .filter((file) => moduleSpecifiersOf(sourceOf(file)).some((specifier) => packageNameOf(specifier) === "firebase-admin"))
      .map(srcPath);

    expect(violations).toEqual([]);
  });

  it("keeps domain directories layered without directory cycles", () => {
    const entries = readdirSync(path.join(sourceRoot, "domain"), { withFileTypes: true });
    // domain 바로 아래 파일은 층이 없어(`domain/foo.ts` → 디렉터리 이름 `foo.ts`) 위·아래 비교가 늘 거짓이다 —
    // 바닥 층이 그 파일을 거쳐 맨 위 층을 가져와도 통과하고, `domain/index.ts` 배럴 하나로 층이 통째로 사라진다.
    // 코드는 반드시 층이 정해진 디렉터리 안에 둔다.
    const rootCodeFiles = entries
      .filter((entry) => !entry.isDirectory() && /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name))
      .map((entry) => `domain/${entry.name}`);
    expect(rootCodeFiles, "domain 바로 아래 코드 파일 — 층이 정해진 디렉터리로 옮기세요").toEqual([]);
    const directories = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    expect(directories.filter((directory) => !(directory in DOMAIN_LAYERS)), "DOMAIN_LAYERS에 층을 정하세요").toEqual([]);

    const edges = new Map<string, Set<string>>();
    const upward: string[] = [];
    for (const file of filesUnder("domain").filter((candidate) => !isTestFile(candidate))) {
      const from = srcPath(file);
      const fromDirectory = from.split("/")[1];
      for (const to of resolvedImportsOf(file).map(srcPath)) {
        const [toLayer, toDirectory] = to.split("/");
        if (toLayer !== "domain" || toDirectory === fromDirectory) continue;
        if (!edges.has(fromDirectory)) edges.set(fromDirectory, new Set());
        edges.get(fromDirectory)!.add(toDirectory);
        if (DOMAIN_LAYERS[toDirectory] > DOMAIN_LAYERS[fromDirectory]) upward.push(`${from} → ${to}`);
      }
    }
    const graph = new Map([...edges].map(([from, targets]) => [from, [...targets]]));

    expect(upward, "아래 층이 위 층을 import한다").toEqual([]);
    expect(findCycles(graph), "domain 디렉터리 순환").toEqual([]);
  });

  it("keeps main app entries as route and layout adapters", () => {
    const violations = filesUnder(path.join("app", "(main)"))
      .filter((file) => lineCount(file) > 20 || /@\/(?:components|domain|lib|services)\//.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps public access pages as feature adapters", () => {
    const publicPages = ["login", "signup", "setup", "change-password", "terms"]
      .map((route) => path.join(sourceRoot, "app", route, "page.tsx"));
    const violations = publicPages
      .filter((file) => lineCount(file) > 3 || !/@\/features\/access\//.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps API route files as server adapters", () => {
    const violations = filesUnder(path.join("app", "api"))
      .filter((file) => path.basename(file) === "route.ts")
      .filter((file) => {
        const source = sourceOf(file);
        return lineCount(file) > 6
          || !/@\/server\/routes\//.test(source)
          || /@\/(?:domain|lib|services)\//.test(source)
          || /firebase-admin/.test(source);
      })
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("declares Next segment config only in app/ route files", () => {
    // Next는 page·layout·route 파일 **자신의** export만 세그먼트 설정으로 읽는다. route.ts가 핸들러만
    // 재export하면 server/routes의 `runtime`은 값을 바꿔도 효과가 없는 사본이었다(37곳, B2-001).
    // features의 클라이언트 컴포넌트에 둔 `dynamic`도 page.tsx가 default만 재export해 효력이 없었다(A6-068).
    const names = "(?:runtime|dynamic|dynamicParams|revalidate|fetchCache|preferredRegion|maxDuration)";
    const segmentConfig = [
      new RegExp(`^export\\s+(?:const|let|var)\\s+${names}\\b`, "m"),
      new RegExp(`^export\\s*\\{[^}]*\\b${names}\\b`, "m"),
    ];
    const violations = filesUnder(".")
      .filter((file) => !srcPath(file).startsWith("app/") && !/\.test\.tsx?$/.test(file))
      .filter((file) => {
        const code = codeLinesOf(file);
        return segmentConfig.some((pattern) => pattern.test(code));
      })
      .map(srcPath);

    expect(violations).toEqual([]);
  });

  it("keeps every /api path the app calls pointed at a real route file", () => {
    // 2026-08-31: worker-availability.service가 라우트 경로를 Firestore 컬렉션 이름으로 만들었다
    // (`/api/${COLLECTIONS.WORKER_AVAILABILITY}` → `/api/workerAvailability`). 실제 라우트는
    // `/api/worker-availability`라 가용성 화면의 조회·저장이 **전부 404**였는데, 타입·lint·빌드가
    // 모두 통과했다 — 컬렉션 이름(camelCase)과 라우트 경로(kebab-case)는 다른 이름 공간인데
    // 우연히 비슷해 보였을 뿐이다. 브라우저 콘솔을 보기 전에는 아무도 몰랐다.
    const apiRoot = path.join(sourceRoot, "app", "api");
    const routes = filesUnder(path.join("app", "api"))
      .filter((file) => path.basename(file) === "route.ts")
      .map((file) => path.relative(apiRoot, path.dirname(file)).split(path.sep));

    const violations = filesUnder(".")
      .filter((file) => !/\.test\.tsx?$/.test(file) && !file.startsWith(apiRoot))
      .flatMap((file) => {
        const relative = path.relative(sourceRoot, file);
        return apiPathsIn(codeLinesOf(file))
          .filter((route) => !routes.some((candidate) => matchesRoute(route.split("/"), candidate)))
          .map((route) => `${relative}: /api/${route}`);
      });

    expect(violations).toEqual([]);
  });

  it("does not reintroduce feature-specific shared component folders", () => {
    const forbiddenAliases = /@\/components\/(?:calendar|dashboard|help|modals|onboarding|pwa|settings)\//;
    const violations = filesUnder("features")
      .filter((file) => forbiddenAliases.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
  });

  it("keeps browser Firebase access behind services", () => {
    // features가 Firestore를 직접 열면 읽기 예산·권한 스코프 규칙이 화면마다 흩어진다.
    // 패키지(firebase)는 위 패키지 정책이 막고, 여기서는 SDK 초기화 모듈(`lib/firebase` Auth · `lib/firestore`)을 막는다.
    const violations = filesUnder("features")
      .filter((file) => resolvedImportsOf(file).some((to) => ["lib/firebase.ts", "lib/firestore.ts"].includes(srcPath(to))))
      .map(srcPath);

    expect(violations).toEqual([]);
  });

  it("keeps services' fetch behind api-client", () => {
    // 인증 헤더·오류 본문 해석·청크 상한을 서비스마다 손으로 쓰면 이미 갈라진다 — 오류 본문을 보호 없이 읽는
    // 20곳이 JSON 아닌 응답(413·502·504)에서 SyntaxError 문구를 보였다(A4-011·A4-012). 서비스는
    // `api-client`의 `authedFetch`·`apiSend`·`apiJson`·`sendBatched`로만 서버를 부른다.
    const violations = filesUnder("services")
      .filter((file) => !isTestFile(file) && srcPath(file) !== "services/api-client.ts")
      .filter((file) => /\bfetch\b/.test(codeLinesOf(file)))
      .map(srcPath);

    expect(violations).toEqual([]);
  });

  it("wraps every page in AppProviders so logout cleanup and subscription toasts stay registered", () => {
    // 로그아웃·비활성 계정 끊기 때 달력 대상자-월 캐시 지우기(A4-006)와 구독 실패 토스트(A4-024)는
    // `features/app-shell/AppProviders`를 읽을 때 등록된다. 루트 레이아웃이 `AuthProvider`를 바로 감싸게 되돌려도
    // tsc·단위 테스트는 모두 통과하고 등록만 조용히 빠진다 — 로그아웃 뒤에도 근무 문서·메모가 IndexedDB에 남는다.
    const layout = codeLinesOf(path.join(sourceRoot, "app", "layout.tsx"));
    expect(layout, "루트 레이아웃이 AppProviders를 별칭 없이 import한다")
      .toMatch(/^import\s*\{\s*AppProviders\s*\}\s*from\s*["']@\/features\/app-shell\/AppProviders["'];?\s*$/m);
    expect(layout, "루트 레이아웃이 AppProviders로 children을 감싼다")
      .toMatch(/<AppProviders>[\s\S]*\{children\}[\s\S]*<\/AppProviders>/);

    // 정의(lib)와 등록하는 틀(AppProviders) 밖에서 AuthProvider를 쓰면 등록이 빠진 두 번째 틀이 생긴다.
    const providerOwners = new Set(["lib/auth-context.tsx", "features/app-shell/AppProviders.tsx"]);
    const otherAuthProviders = layeredFiles()
      .filter((file) => !isTestFile(file) && !providerOwners.has(srcPath(file)))
      .filter((file) => /\bAuthProvider\b/.test(codeLinesOf(file)))
      .map(srcPath);
    expect(otherAuthProviders, "AuthProvider는 AppProviders만 쓴다").toEqual([]);

    // 루트 레이아웃이 하나여야 위 둘이 '모든 화면'이 된다. global-error는 루트 레이아웃이 던졌을 때만
    // 대신 그려지는 오류 화면이라 로그인 상태를 쓰지 않는다.
    const rootLayouts = filesUnder("app")
      .filter((file) => !isTestFile(file) && path.basename(file) !== "global-error.tsx")
      .filter((file) => /<html\b/.test(codeLinesOf(file)))
      .map(srcPath);
    expect(rootLayouts, "<html>을 그리는 루트 레이아웃은 app/layout.tsx 하나").toEqual(["app/layout.tsx"]);
  });

  it("keeps feature slices in their declared directions and imports public", () => {
    const slices = readdirSync(path.join(sourceRoot, "features"))
      .filter((entry) => statSync(path.join(sourceRoot, "features", entry)).isDirectory());
    expect(slices.filter((slice) => !(slice in SLICE_DEPENDENCIES)), "SLICE_DEPENDENCIES에 방향을 정하세요").toEqual([]);

    const actual = new Map<string, Set<string>>();
    const violations: string[] = [];
    for (const file of filesUnder("features")) {
      const from = srcPath(file);
      const fromSlice = from.split("/")[1];
      for (const to of resolvedImportsOf(file).map(srcPath)) {
        const [toLayer, toSlice, ...rest] = to.split("/");
        if (toLayer !== "features" || toSlice === fromSlice) continue;
        if (!actual.has(fromSlice)) actual.set(fromSlice, new Set());
        actual.get(fromSlice)!.add(toSlice);
        // 슬라이스 루트 파일만 공개다 — 그 아래(components/·hooks/…)는 슬라이스 내부.
        if (rest.length > 1) violations.push(`${from}: private ${to}`);
        if (!SLICE_DEPENDENCIES[fromSlice]?.includes(toSlice)) violations.push(`${from}: undeclared ${fromSlice} → ${toSlice}`);
      }
    }
    const unused = Object.entries(SLICE_DEPENDENCIES).flatMap(([from, targets]) =>
      targets.filter((to) => !actual.get(from)?.has(to)).map((to) => `${from} → ${to}`));
    const declared = new Map(Object.entries(SLICE_DEPENDENCIES).map(([from, targets]) => [from, [...targets]]));

    expect(violations).toEqual([]);
    expect(unused, "쓰지 않는 방향 — SLICE_DEPENDENCIES에서 지우세요").toEqual([]);
    expect(findCycles(declared), "슬라이스 방향 순환").toEqual([]);
  });

  it("has no circular imports between modules", () => {
    // 별칭(`@/`)과 상대 경로(`./`·`../`)를 모두 풀어 잇는다 — 상대 import만 이어진 순환도 잡는다(A7-023).
    const graph = new Map<string, string[]>();
    for (const file of filesUnder(".")) {
      graph.set(srcPath(file), resolvedImportsOf(file).map(srcPath));
    }

    expect(findCycles(graph)).toEqual([]);
  });

  it("keeps the first-line path comment in sync with the real path", () => {
    // 2026-07-16 재구조화 때 파일은 옮겼는데 1행 주석은 옛 경로를 가리킨 채로 남아
    // 72개 파일이 코드를 잘못 안내했다. 주석을 쓸 거면 사실이어야 한다.
    const violations = filesUnder(".")
      .map((file) => {
        const relative = path.relative(sourceRoot, file);
        const firstLine = sourceOf(file).split(/\r?\n/, 1)[0].trim();
        const declared = /^\/\/\s*(src\/\S+)$/.exec(firstLine)?.[1];
        return declared && declared !== path.join("src", relative) ? `${relative}: ${declared}` : null;
      })
      .filter((entry): entry is string => entry !== null);

    expect(violations).toEqual([]);
  });

  it("does not let large files grow further (ratchet)", () => {
    // 모든 파일은 600줄을 넘을 수 없다(테스트 파일 포함).
    const DEFAULT_LIMIT = 600;
    // 600줄을 넘는 기존 파일의 예외 목록 — 그 파일의 현재 줄 수를 상한으로 고정한다(줄어드는 건 자유,
    // 늘어나면 실패). 마지막 예외였던 UnifiedCalendar를 3-3에서 나눠(622 → 약 360줄) **지금은 비어 있다**(A7-039).
    // 새로 넣기 전에 정말 분해가 불가능한지 먼저 확인하고, 넣으면 이 주석의 "비어 있다"도 함께 고친다.
    const PENDING_SPLIT: Record<string, number> = {};

    const violations = filesUnder(".")
      .map((file) => {
        const relative = path.relative(sourceRoot, file).split(path.sep).join("/");
        const limit = PENDING_SPLIT[relative] ?? DEFAULT_LIMIT;
        const lines = lineCount(file);
        return lines > limit ? `${relative}: ${lines}줄 > ${limit}` : null;
      })
      .filter((entry): entry is string => entry !== null);

    expect(violations).toEqual([]);
  });

  it("does not let long functions grow further (ratchet)", () => {
    // 테스트 아닌 src 함수의 본문 줄 수 — 상한과 예외 목록·고른 이유는 longFunctions.ts(B1 3단계 검증 — 함수 길이 경보).
    const measured = filesUnder(".").filter((file) => !isTestFile(file))
      .flatMap((file) => measureFunctionLengths(srcPath(file), sourceOf(file)));
    const { unexpected, grown, shrunk, resolved } = functionLengthRatchet(measured, FUNCTION_LENGTH_LIMIT, LONG_FUNCTIONS);
    expect(unexpected, `새로 ${FUNCTION_LENGTH_LIMIT}줄을 넘는 함수 — 훅·소컴포넌트·단계 함수로 나누세요`).toEqual([]);
    expect(grown, "LONG_FUNCTIONS의 함수가 더 길어졌습니다").toEqual([]);
    expect(shrunk, "LONG_FUNCTIONS의 함수가 줄었습니다 — 적힌 숫자를 지금 줄 수로 낮추세요(래칫이 다시 느슨해지지 않게)").toEqual([]);
    expect(resolved, "상한 안으로 들어왔거나 사라진 항목 — LONG_FUNCTIONS에서 지우세요").toEqual([]);
  });
});
