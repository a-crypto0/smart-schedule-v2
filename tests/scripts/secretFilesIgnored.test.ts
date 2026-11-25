// tests/scripts/secretFilesIgnored.test.ts
// 비밀값 파일이 실수로 커밋되지 않게(종합분석 B5-020 · A7-017) — .gitignore가 환경 파일·서비스 계정 키·인증서를 무시하고,
// 예시 파일(.env.example)만 커밋되는지 실제 git 판정(check-ignore)으로 본다.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");

/** 파일이 없어도 .gitignore 규칙만으로 판정한다(--no-index). */
function ignoredPaths(candidates: string[]): Set<string> {
  const result = spawnSync("git", ["check-ignore", "--no-index", "--stdin"], {
    cwd: ROOT,
    input: candidates.join("\n"),
    encoding: "utf8",
  });
  // 종료 코드 0 = 하나 이상 무시, 1 = 하나도 무시 안 함. 그 밖은 git 오류다.
  expect([0, 1]).toContain(result.status);
  return new Set(result.stdout.split("\n").map((line) => line.trim()).filter(Boolean));
}

describe(".gitignore — 비밀값 파일", () => {
  it("Next가 읽는 환경 파일은 모두 무시한다", () => {
    const envFiles = [".env", ".env.local", ".env.production", ".env.development", ".env.test", ".env.production.local", "prod.env"];
    expect([...ignoredPaths(envFiles)].sort()).toEqual([...envFiles].sort());
  });

  it("Firebase 서비스 계정 키와 인증서를 무시한다", () => {
    const keyFiles = [
      "smart-schedule-firebase-adminsdk-ab12c-0123456789.json",
      "serviceAccountKey.json",
      "service-account.json",
      "scripts/serviceAccount.json",
      "certs/server.pem",
    ];
    expect([...ignoredPaths(keyFiles)].sort()).toEqual([...keyFiles].sort());
  });

  it("예시 환경 파일과 저장소 설정 파일은 커밋된다", () => {
    expect(ignoredPaths([".env.example", "firebase.json", "package.json", "firestore.indexes.json"]).size).toBe(0);
  });

  it("지금 커밋된 파일 중 무시 규칙에 걸리는 것이 없다", () => {
    const result = spawnSync("git", ["ls-files", "--cached", "--ignored", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("");
  });
});
