// src/architecture/pathComments.ts
// 구조 테스트의 "1행 경로 주석" 규칙 — 파일 1행은 `// <저장소 기준 실제 경로>`(뒤에 띄어 쓴 설명은 붙여도 된다)이고,
// 1행이 아닌 곳에는 `// src/…`·`// scripts/…`로 시작하는 주석 줄을 두지 않는다(설명이 붙어도 같다).
// 2026-07-16 재구조화 때 파일은 옮겼는데 1행 주석이 옛 경로를 가리킨 채 72개 파일이 코드를 잘못 안내했다. 그 뒤 "있으면 일치"만
// 보던 검사는 ① 없는 것을 막지 못했고 ② scripts를 보지 않았고 ③ 2행에 남은 옛 경로와 ④ 뒤에 설명이 붙은 1행을 놓쳤다(B3-012 · A3-047).

/** 1행 경로 주석 — `// src/…` 또는 `// scripts/…`. 경로 뒤에 공백으로 띄운 설명이 붙어도 된다. */
const HEADER_PATTERN = /^\/\/\s*((?:src|scripts)\/\S+)(?:\s.*)?$/;
/**
 * 1행이 아닌 곳의 경로 주석 줄 — 파일을 옮긴 뒤 남은 옛 경로(`// src/app/api/…/route.ts`)가 이 모양이었다.
 * 1행처럼 뒤에 설명(`// src/… (옛 위치)`)이 붙어도 잡는다 — 경로만 보면 설명 붙은 옛 경로가 빠진다.
 */
const STRAY_PATTERN = /^\s*\/\/\s*(?:src|scripts)\/\S+(?:\s.*)?$/;
const TEST_FILE = /\.test\.(ts|tsx|js|mjs|cjs)$/;

/**
 * 경로 주석이 **반드시** 있어야 하는 파일인가 — `src`(라우트 위치가 곧 경로인 `src/app`은 뺀다)와 `scripts`의 소스.
 * 테스트 파일은 요구하지 않는다 — 있으면 위치·경로가 맞아야 할 뿐이다. 경로는 저장소 기준, `/` 구분이다.
 */
export function requiresPathComment(relativePath: string): boolean {
  if (TEST_FILE.test(relativePath)) return false;
  if (relativePath.startsWith("src/")) return !relativePath.startsWith("src/app/") && /\.(ts|tsx)$/.test(relativePath);
  if (relativePath.startsWith("scripts/")) return /\.(ts|js|mjs|cjs)$/.test(relativePath);
  return false;
}

/** 한 파일의 위반 목록. `#!`로 시작하는 파일은 2행을 1행으로 본다. */
export function pathCommentViolations(relativePath: string, source: string, required: boolean): string[] {
  const lines = source.split(/\r?\n/);
  const headerIndex = lines[0]?.startsWith("#!") ? 1 : 0;
  const declared = HEADER_PATTERN.exec((lines[headerIndex] ?? "").trim())?.[1];
  const violations: string[] = [];
  if (declared === undefined) {
    if (required) violations.push(`${relativePath}: ${headerIndex + 1}행에 경로 주석이 없습니다 — "// ${relativePath}"`);
  } else if (declared !== relativePath) {
    violations.push(`${relativePath}: ${headerIndex + 1}행 경로 주석이 다른 경로입니다 — ${declared}`);
  }
  lines.forEach((line, index) => {
    if (index !== headerIndex && STRAY_PATTERN.test(line)) {
      violations.push(`${relativePath}:${index + 1}: 1행이 아닌 곳의 경로 주석 — ${line.trim()}`);
    }
  });
  return violations;
}
