import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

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

/** `@/...` 별칭 import·동적 import·require를 모두 잡는다(정적 `from`만 보면 우회된다). */
function aliasImportsOf(source: string): string[] {
  const found: string[] = [];
  const patterns = [
    /from\s+["'](@\/[^"']+)["']/g,
    /import\s*\(\s*["'](@\/[^"']+)["']\s*\)/g,
    /require\s*\(\s*["'](@\/[^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

/** 레이어 밖으로 나가는 import를 금지한다. */
function outboundViolations(layer: string, forbiddenPrefixes: string[]): string[] {
  return filesUnder(layer).flatMap((file) => {
    const relative = path.relative(sourceRoot, file);
    return aliasImportsOf(sourceOf(file))
      .filter((specifier) => forbiddenPrefixes.some((prefix) => specifier.startsWith(prefix)))
      .map((specifier) => `${relative}: ${specifier}`);
  });
}

function sourceOf(file: string) {
  return readFileSync(file, "utf8");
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

describe("architecture boundaries", () => {
  it("keeps shared components limited to layout and generic UI", () => {
    const componentRoot = path.join(sourceRoot, "components");
    const directories = readdirSync(componentRoot)
      .filter((entry) => statSync(path.join(componentRoot, entry)).isDirectory())
      .sort();

    expect(directories).toEqual(["layout", "ui"]);
  });

  it("keeps the domain layer framework and I/O independent", () => {
    const forbiddenImport = /from\s+["'](?:react|next(?:\/|["'])|firebase(?:\/|["'])|@\/(?:components|features|lib|server|services)(?:\/|["']))/;
    const violations = filesUnder("domain")
      .filter((file) => forbiddenImport.test(sourceOf(file)))
      .map((file) => path.relative(sourceRoot, file));

    expect(violations).toEqual([]);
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

  it("keeps browser I/O behind services and cross-feature imports public", () => {
    const violations = filesUnder("features").flatMap((file) => {
      const source = sourceOf(file);
      const ownFeature = path.relative(path.join(sourceRoot, "features"), file).split(path.sep)[0];
      const reasons: string[] = [];

      if (/from\s+["']firebase(?:\/|["'])|@\/lib\/firebase/.test(source)) {
        reasons.push("direct Firebase import");
      }

      for (const match of source.matchAll(/@\/features\/([^/"']+)(\/[^"']+)?/g)) {
        const [, importedFeature, internalPath] = match;
        const importsPrivatePath = internalPath?.slice(1).includes("/") ?? false;
        if (importedFeature !== ownFeature && importsPrivatePath) {
          reasons.push(`private ${importedFeature} import`);
        }
      }

      return reasons.map((reason) => `${path.relative(sourceRoot, file)}: ${reason}`);
    });

    expect(violations).toEqual([]);
  });

  // ── 아래는 2단계에서 추가한 규칙 ──────────────────────────────────────────
  // 기존 규칙은 domain·app만 지켰다. services·server가 바깥으로 나가는 방향과
  // 파일이 다시 비대해지는 것은 아무도 막지 않았다.

  it("keeps services from reaching up into UI or server layers", () => {
    expect(outboundViolations("services", ["@/features", "@/components", "@/app", "@/server"])).toEqual([]);
  });

  it("keeps the server layer independent of UI and browser utilities", () => {
    // `@/utils`에는 localStorage를 쓰는 브라우저 전용 모듈이 있다. 서버가 그쪽을 참조하면
    // 순수 로직이 브라우저 API에 묶인다(dataReset을 domain/admin으로 옮겨 이 규칙을 켰다).
    expect(outboundViolations("server", ["@/features", "@/components", "@/utils"])).toEqual([]);
  });

  it("keeps the domain layer free of app and browser-utility imports", () => {
    // 기존 규칙 2의 금지 목록에서 빠져 있던 경로들. `@/utils`에는 localStorage를 쓰는
    // 모듈(scheduleHistoryCache·fontScale)이 있어 domain 순수성을 깬다.
    expect(outboundViolations("domain", ["@/utils", "@/app"])).toEqual([]);
  });

  it("has no circular imports between modules", () => {
    const graph = new Map<string, string[]>();
    for (const file of filesUnder(".")) {
      const relative = path.relative(sourceRoot, file);
      graph.set(relative, aliasImportsOf(sourceOf(file)).flatMap((specifier) => {
        const base = path.join(sourceRoot, specifier.slice("@/".length));
        for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
          if (existsSync(candidate)) return [path.relative(sourceRoot, candidate)];
        }
        return [];
      }));
    }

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

    expect(cycles).toEqual([]);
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
    // 새 파일은 600줄을 넘을 수 없다. 아래 목록은 분해 예정인 기존 파일로,
    // 현재 줄 수를 상한으로 고정한다 — 줄어드는 건 자유고 늘어나면 실패한다.
    // 분해가 끝나면 목록에서 지운다(3·4단계).
    const DEFAULT_LIMIT = 600;
    // 분해 예정 파일의 예외 목록. 3·4단계에서 전부 비워냈다 — 새로 넣기 전에
    // 정말 분해가 불가능한지 먼저 확인할 것.
    const PENDING_SPLIT: Record<string, number> = {
      "features/calendar/components/UnifiedCalendar.tsx": 625,
    };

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
});
