// tests/scripts/secretFilesIgnored.test.ts
// 비밀값 파일이 실수로 커밋되지 않게(종합분석 B5-020 · A7-017) — .gitignore가 환경 파일·서비스 계정 키·인증서를 무시하고,
// 예시 파일(.env.example)만 커밋되는지 실제 git 판정(check-ignore)으로 본다.
// 판정은 저장소의 .gitignore만 본다. 개발자 PC의 무시 목록(전역·시스템 core.excludesFile, ~/.config/git/ignore)과
// .git/info/exclude는 읽지 않는다 — 거기에 `*.json`이 있어도 CI와 같은 결과가 나와야 한다.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), "secret-files-ignored-"));
/** 빈 무시 목록. 명령줄 `-c`는 어느 설정 파일보다 앞서서, PC의 core.excludesFile 대신 이것을 읽는다. */
const EMPTY_EXCLUDES = path.join(TEMP, "empty-excludes");
/** info/exclude가 없는 빈 git 폴더. check-ignore는 git 폴더의 info/exclude를 늘 읽어서, 저장소 것 대신 이것을 쓴다. */
const RULES_GIT_DIR = path.join(TEMP, "rules-repo", ".git");

/** PC에 흔한 무시 목록 — Claude Code 설정 파일과 넓은 `*.json`. */
const HOSTILE_EXCLUDES = path.join(TEMP, "hostile-excludes");
const HOSTILE_CONFIG = path.join(TEMP, "hostile.gitconfig");
const SAFE_ONLY_CONFIG = path.join(TEMP, "safe-only.gitconfig");
const HOSTILE_XDG_HOME = path.join(TEMP, "xdg");

/** git 설정 파일 안의 경로. 역슬래시는 설정 파일에서 이스케이프라 /로 쓴다(Windows git도 읽는다). */
const configPath = (filePath: string) => filePath.split(path.sep).join("/");

beforeAll(() => {
  fs.writeFileSync(EMPTY_EXCLUDES, "");
  fs.writeFileSync(HOSTILE_EXCLUDES, "**/.claude/settings.local.json\n*.json\n");
  // 전역 설정을 바꾸면 이 저장소를 믿는다는 설정(safe.directory)도 빠진다. 그래서 함께 적는다.
  const safe = `[safe]\n\tdirectory = ${configPath(ROOT)}\n`;
  fs.writeFileSync(SAFE_ONLY_CONFIG, safe);
  fs.writeFileSync(HOSTILE_CONFIG, `${safe}[core]\n\texcludesFile = ${configPath(HOSTILE_EXCLUDES)}\n`);
  fs.mkdirSync(path.join(HOSTILE_XDG_HOME, "git"), { recursive: true });
  fs.copyFileSync(HOSTILE_EXCLUDES, path.join(HOSTILE_XDG_HOME, "git", "ignore"));
  // 빈 서식 폴더로 만들어 info/exclude가 생기지 않는다(PC의 init.templateDir도 보지 않는다).
  const template = path.join(TEMP, "empty-template");
  fs.mkdirSync(template);
  const init = spawnSync("git", ["init", "-q", `--template=${template}`, path.dirname(RULES_GIT_DIR)], { encoding: "utf8" });
  expect(init.status, init.stderr).toBe(0);
});

afterAll(() => {
  fs.rmSync(TEMP, { recursive: true, force: true });
});

/** 파일이 없어도 저장소 .gitignore 규칙만으로 판정한다(--no-index). */
function ignoredPaths(candidates: string[], env: NodeJS.ProcessEnv): Set<string> {
  const result = spawnSync(
    "git",
    ["-c", `core.excludesFile=${EMPTY_EXCLUDES}`, `--git-dir=${RULES_GIT_DIR}`, `--work-tree=${ROOT}`, "check-ignore", "--no-index", "--stdin"],
    { cwd: ROOT, env, input: candidates.join("\n"), encoding: "utf8" },
  );
  // 종료 코드 0 = 하나 이상 무시, 1 = 하나도 무시 안 함. 그 밖은 git 오류다.
  expect([0, 1], result.stderr).toContain(result.status);
  return new Set(result.stdout.split("\n").map((line) => line.trim()).filter(Boolean));
}

/** 커밋된 파일 중 저장소 .gitignore에 걸리는 것. --exclude-standard와 달리 PC의 목록과 info/exclude는 읽지 않는다. */
function trackedButIgnored(env: NodeJS.ProcessEnv): string {
  const result = spawnSync(
    "git",
    ["-c", `core.excludesFile=${EMPTY_EXCLUDES}`, "ls-files", "--cached", "--ignored", "--exclude-per-directory=.gitignore"],
    { cwd: ROOT, env, encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

type GitEnvironment = { name: string; env: () => NodeJS.ProcessEnv };

/** 저장소 밖 무시 목록에 `*.json`·`.claude/settings.local.json`이 있는 PC. 시스템·전역 설정은 서로 가리지 않게 고정한다. */
const HOSTILE_ENVIRONMENTS: GitEnvironment[] = [
  { name: "전역 설정 core.excludesFile에 *.json", env: () => ({ ...process.env, GIT_CONFIG_GLOBAL: HOSTILE_CONFIG }) },
  {
    name: "~/.config/git/ignore에 *.json",
    env: () => ({ ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: SAFE_ONLY_CONFIG, XDG_CONFIG_HOME: HOSTILE_XDG_HOME }),
  },
  {
    name: "시스템 설정 core.excludesFile에 *.json",
    env: () => ({ ...process.env, GIT_CONFIG_GLOBAL: SAFE_ONLY_CONFIG, GIT_CONFIG_SYSTEM: HOSTILE_CONFIG }),
  },
];

describe.each<GitEnvironment>([{ name: "이 PC의 git 설정 그대로", env: () => process.env }, ...HOSTILE_ENVIRONMENTS])(
  ".gitignore — 비밀값 파일 ($name)",
  ({ env }) => {
    it("Next가 읽는 환경 파일은 모두 무시한다", () => {
      const envFiles = [".env", ".env.local", ".env.production", ".env.development", ".env.test", ".env.production.local", "prod.env"];
      expect([...ignoredPaths(envFiles, env())].sort()).toEqual([...envFiles].sort());
    });

    it("Firebase 서비스 계정 키와 인증서를 무시한다", () => {
      const keyFiles = [
        "smart-schedule-firebase-adminsdk-ab12c-0123456789.json",
        "serviceAccountKey.json",
        "service-account.json",
        "scripts/serviceAccount.json",
        "certs/server.pem",
      ];
      expect([...ignoredPaths(keyFiles, env())].sort()).toEqual([...keyFiles].sort());
    });

    it("예시 환경 파일과 저장소 설정 파일은 커밋된다", () => {
      const committed = [".env.example", "firebase.json", "package.json", "firestore.indexes.json"];
      expect([...ignoredPaths(committed, env())]).toEqual([]);
    });

    it("지금 커밋된 파일 중 무시 규칙에 걸리는 것이 없다", () => {
      expect(trackedButIgnored(env())).toBe("");
    });
  },
);

describe.each(HOSTILE_ENVIRONMENTS)("대조군 ($name)", ({ env }) => {
  it("그냥 git에 물으면 커밋된 설정 파일도 무시한다고 답한다(이 환경이 정말 판정을 바꾼다)", () => {
    const result = spawnSync("git", ["check-ignore", "--no-index", "--stdin"], {
      cwd: ROOT,
      env: env(),
      input: [".claude/settings.local.json", "firebase.json"].join("\n"),
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim().split("\n").sort()).toEqual([".claude/settings.local.json", "firebase.json"]);
  });
});
