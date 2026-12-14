// src/architecture/read-meter.test.ts
// 읽기 계측기(설계 D7-03 · E43)가 빠짐없이 세는지 — 계측은 붙이는 자리를 잊으면 그 몫이 조용히 '못 센 몫'으로 흘러 숫자만 틀린다.
//  ① 서버 핸들러(`src/server/routes/**.ts`)의 HTTP 메서드마다 첫 문장이 `meterRoute("<메서드> /api/<경로>")`이고 이름이 파일 경로·메서드와 같다.
//  ② 브라우저 실시간 구독은 `listenMetered`(`src/services/read-meter.ts`)로만 건다 — 서비스·화면·lib에서 `onSnapshot` 직접 호출 0.
//  ③ 서비스가 붙인 라벨 = `BROWSER_METER_LABELS`(목록 밖 라벨은 서버가 버리고, 아무도 안 쓰는 라벨은 카드에 늘 0으로 남는다).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BROWSER_METER_LABELS } from "@/domain/admin/readMeter";

const sourceRoot = path.join(process.cwd(), "src");
const handlerRoot = path.join(sourceRoot, "server", "routes");
const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(absolutePath);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [absolutePath] : [];
  });
}

const slash = (file: string) => file.split(path.sep).join("/");

/** 주석을 지운 소스 — 머리 주석의 `onSnapshot`·예시가 걸리지 않게(문자열 안의 `//`는 이 저장소의 해당 파일에 없다). */
function codeOf(file: string): string {
  return readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/** 핸들러 메서드의 첫 문장 — `export async function POST(…) {` 다음의 첫 비어 있지 않은 줄. */
function firstStatementOf(source: string, method: string): string | null {
  const match = new RegExp(`^export\\s+async\\s+function\\s+${method}\\s*\\(`, "m").exec(source);
  if (!match) return null;
  const bodyStart = source.indexOf(") {\n", match.index);
  if (bodyStart < 0) return null;
  const rest = source.slice(bodyStart + 4).split("\n").map((line) => line.trim()).filter(Boolean);
  return rest[0] ?? null;
}

describe("read meter coverage (설계 D7-03)", () => {
  it("① 서버 핸들러마다 첫 문장이 이름이 맞는 meterRoute다", () => {
    const problems: string[] = [];
    let handlers = 0;
    for (const file of filesUnder(handlerRoot)) {
      const source = readFileSync(file, "utf8");
      const apiPath = `/api/${slash(path.relative(handlerRoot, file)).replace(/\.ts$/, "")}`;
      for (const method of HTTP_METHODS) {
        if (!new RegExp(`^export\\s+(?:async\\s+)?(?:function|const)\\s+${method}\\b`, "m").test(source)) continue;
        handlers += 1;
        const expected = `meterRoute("${method} ${apiPath}");`;
        const first = firstStatementOf(source, method);
        if (first !== expected) problems.push(`${slash(path.relative(sourceRoot, file))} ${method}: 첫 문장 ${first ?? "(못 찾음)"} — ${expected}여야 한다`);
      }
    }
    expect(handlers, "핸들러를 하나도 찾지 못했다 — 찾는 식이 낡았다").toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });

  it("② 브라우저 실시간 구독은 listenMetered로만 건다", () => {
    const direct = ["services", "features", "lib", "components", "utils"]
      .flatMap((folder) => filesUnder(path.join(sourceRoot, folder)))
      .filter((file) => slash(path.relative(sourceRoot, file)) !== "services/read-meter.ts")
      .filter((file) => /\bonSnapshot\s*\(/.test(codeOf(file)))
      .map((file) => slash(path.relative(sourceRoot, file)));
    expect(direct, "onSnapshot을 직접 부르면 그 리스너의 읽기를 세지 못한다 — listenMetered(라벨, …)로").toEqual([]);
  });

  it("③ 서비스가 붙인 라벨 = BROWSER_METER_LABELS", () => {
    const used = new Set<string>();
    for (const file of filesUnder(path.join(sourceRoot, "services"))) {
      const code = codeOf(file);
      for (const match of code.matchAll(/listenMetered\(\s*(?:[^,]*\?\s*)?"([^"]+)"(?:\s*:\s*"([^"]+)")?/g)) {
        used.add(match[1]);
        if (match[2]) used.add(match[2]);
      }
      for (const match of code.matchAll(/\blabel:\s*"([^"]+)"/g)) used.add(match[1]);
    }
    expect([...used].sort(), "라벨을 바꾸거나 리스너를 더하면 `src/domain/admin/readMeter.ts`의 목록도 함께").toEqual([...BROWSER_METER_LABELS].sort());
  });
});
