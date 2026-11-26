// src/architecture/browser-in-chunks.test.ts
// 브라우저의 Firestore `in` 청크는 `services/firestore-chunks.ts` 한 곳만 정한다(B5-024).
//
// rules는 `in` 값(대상자)마다 대상자 문서를 get하고 사용자 문서를 한 번 더 get한다 — 쿼리 1건 = 1 + 청크 크기.
// Firestore 문서의 쿼리 요청 접근 호출 상한은 10회라 브라우저 청크는 9다(`RULES_CHECKED_IN_CHUNK_SIZE`).
// 서버용 `chunkForInQuery`(10개 — Admin SDK는 rules를 거치지 않는다)를 화면 쪽이 직접 쓰면 11회가 되어 운영에서만
// 쿼리 전체가 거부된다. 에뮬레이터는 쿼리도 20회까지 통과시켜 rules 테스트로는 잡히지 않는다 — 그래서 import를 막는다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = path.join(process.cwd(), "src");
const BROWSER_LAYERS = ["services", "features", "lib", "components"];
const CHUNK_HELPER = "services/firestore-chunks.ts";

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFilesUnder(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

describe("브라우저 `in` 청크", () => {
  it("화면·서비스는 서버용 청크(domain/shared/inQueryChunk)를 직접 import하지 않는다 — firestore-chunks의 9개 청크만", () => {
    const violations = BROWSER_LAYERS
      .flatMap((layer) => sourceFilesUnder(path.join(sourceRoot, layer)))
      .map((file) => path.relative(sourceRoot, file).split(path.sep).join("/"))
      .filter((file) => file !== CHUNK_HELPER)
      .filter((file) => /from\s+["'][^"']*domain\/shared\/inQueryChunk["']/.test(readFileSync(path.join(sourceRoot, file), "utf8")));

    expect(violations).toEqual([]);
  });

  it("청크 헬퍼는 rules 예산 크기(RULES_CHECKED_IN_CHUNK_SIZE)로 나눈다", () => {
    const helper = readFileSync(path.join(sourceRoot, CHUNK_HELPER), "utf8");
    expect(helper).toMatch(/chunkForInQuery\(values, RULES_CHECKED_IN_CHUNK_SIZE\)/);
  });
});
