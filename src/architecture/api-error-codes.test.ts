// src/architecture/api-error-codes.test.ts
// 오류 코드표(`src/domain/shared/apiErrorCodes.ts`, 설계 D5-05)를 실제 코드와 대조한다.
//  ① 서버가 던지는 코드 ⊆ 표 — `new Error(…)`·`apiError(…)`의 첫 인자를 문법으로 읽는다(글자·삼항·같은 파일의 상수).
//     변수로 넘어오는 코드는 `ApiErrorCode` 타입이 tsc로 막고, 그런 자리는 `TYPED_DYNAMIC_SITES`에 이유와 함께 적는다(실제와 같아야 한다).
//  ② 표의 코드는 누군가 던진다 — 서버·도메인·라우트 소스에 그 글자가 없으면 죽은 키다.
//  ③ 상태는 오류 상태(400~599)이고 문구가 있다.
// 코드가 아닌 본문(영어 문장)은 `apiError`의 인자 타입(`ApiErrorCode`)이 tsc로 막는다.
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { API_ERROR_CODES } from "@/domain/shared/apiErrorCodes";
import { repositoryFiles } from "./documentMap";

const ROOT = path.resolve(__dirname, "../..");
const TABLE_FILE = "src/domain/shared/apiErrorCodes.ts";
const KEBAB_CODE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
/** 테스트만 쓰는 대역 — 응답을 만들지 않는다. */
const TEST_DOUBLES = /(?:fake|Fake|Fixture)[A-Za-z]*\.ts$/;

/**
 * 코드가 변수로 넘어오는 자리 — 타입이 `ApiErrorCode`(또는 그 부분)라 tsc가 표 밖 코드를 막는다. 키는 "경로 › 인자 글".
 * 새 자리가 생기면 타입을 `ApiErrorCode`로 둔 뒤 여기에 적는다.
 */
const TYPED_DYNAMIC_SITES: Record<string, string> = {
  "src/server/ai/geminiClient.ts › input.invalidOutputCode": "StructuredJsonInput.invalidOutputCode: ApiErrorCode",
  "src/server/ai/geminiClient.ts › input.refusedCode": "StructuredJsonInput.refusedCode: ApiErrorCode",
  "src/server/ai/geminiClient.ts › await providerError(response, controller.signal)": "providerError(): Promise<ApiErrorCode>",
  "src/server/routes/schedules.ts › checked.code": "ScheduleWriteFailure — Failure<Code extends ApiErrorCode>",
};

/** 코드를 돌려주는 함수 — 반환 타입이 `ApiErrorCode`의 부분이다. `const x = 함수(…)` 뒤 `new Error(x)`는 확인된 것으로 본다. */
const TYPED_CODE_FUNCTIONS: Record<string, string> = {
  staffClientMutationError: "src/domain/access/permissions.ts — StaffClientMutationError | null",
};

interface ThrowSite {
  file: string;
  /** 글자로 확인한 코드 */
  codes: string[];
  /** 글자가 아닌 인자(변수·호출) */
  dynamic: string[];
}

function serverSources(): string[] {
  return repositoryFiles(ROOT).filter((file) =>
    /^src\/(server|domain|app)\/.*\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !TEST_DOUBLES.test(file));
}

function constInitializers(source: ts.SourceFile): Map<string, ts.Expression> {
  const found = new Map<string, ts.Expression>();
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
      && ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const)) {
      found.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function throwSites(file: string): ThrowSite {
  const text = readFileSync(path.join(ROOT, file), "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const consts = constInitializers(source);
  const site: ThrowSite = { file, codes: [], dynamic: [] };
  const read = (expression: ts.Expression, seen: Set<string>): void => {
    const node = ts.isParenthesizedExpression(expression) ? expression.expression : expression;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (KEBAB_CODE.test(node.text)) site.codes.push(node.text);
      return;
    }
    // 글이 섞인 템플릿은 코드가 아닌 내부 오류다 — 응답에서는 `Internal server error`(500)가 된다.
    if (ts.isTemplateExpression(node)) return;
    if (ts.isConditionalExpression(node)) {
      read(node.whenTrue, seen);
      read(node.whenFalse, seen);
      return;
    }
    if (ts.isIdentifier(node) && consts.has(node.text) && !seen.has(node.text)) {
      const initializer = consts.get(node.text)!;
      if (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer) || ts.isConditionalExpression(initializer)) {
        read(initializer, new Set([...seen, node.text]));
        return;
      }
      if (ts.isCallExpression(initializer) && initializer.expression.getText(source) in TYPED_CODE_FUNCTIONS) return;
    }
    site.dynamic.push(node.getText(source).replace(/\s+/g, " "));
  };
  const visit = (node: ts.Node) => {
    if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && node.arguments?.length) {
      const callee = node.expression.getText(source);
      if (callee === "Error") read(node.arguments[0], new Set());
      // `apiError`는 인자 타입이 `ApiErrorCode`라 tsc가 막는다 — 글자만 본다(죽은 키 판정과 같은 근거).
      const first = node.arguments[0];
      if (callee === "apiError" && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) read(first, new Set());
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return site;
}

/** 인자가 `ApiErrorCode` 타입의 매개변수인 자리 — 함수 시그니처가 tsc로 막는다. */
function isTypedParameter(file: string, expression: string): boolean {
  if (!/^[A-Za-z_$][\w$]*$/.test(expression)) return false;
  const text = readFileSync(path.join(ROOT, file), "utf8");
  return new RegExp(`\\b${expression}\\??: ApiErrorCode\\b`).test(text);
}

const SOURCES = serverSources();
const SITES = SOURCES.map(throwSites);

describe("오류 코드표 — 서버 코드와 대조(설계 D5-05)", () => {
  it("① 서버가 글자로 던지는 코드는 모두 표에 있다", () => {
    const missing = SITES.flatMap((site) => site.codes.filter((code) => !(code in API_ERROR_CODES)).map((code) => `${site.file}: ${code}`));
    expect(missing, "오류 코드표(src/domain/shared/apiErrorCodes.ts)에 넣으세요 — 묶음·상태·문구").toEqual([]);
  });

  it("① 변수로 던지는 자리는 ApiErrorCode 타입이다(목록과 실제가 같다)", () => {
    const actual = SITES.flatMap((site) => site.dynamic
      .filter((expression) => !isTypedParameter(site.file, expression))
      .map((expression) => `${site.file} › ${expression}`));
    expect([...new Set(actual)].sort()).toEqual(Object.keys(TYPED_DYNAMIC_SITES).sort());
  });

  it("② 표의 코드는 서버·도메인 어딘가가 던진다(죽은 키 없음)", () => {
    const texts = SOURCES.filter((file) => file !== TABLE_FILE).map((file) => readFileSync(path.join(ROOT, file), "utf8")).join("\n");
    const dead = Object.keys(API_ERROR_CODES).filter((code) => !texts.includes(`"${code}"`));
    expect(dead, "아무도 던지지 않는 코드 — 표에서 지우세요").toEqual([]);
  });

  it("③ 상태는 오류 상태이고 문구가 있다", () => {
    const bad = Object.entries(API_ERROR_CODES).filter(([, spec]) => spec.status < 400 || spec.status > 599 || spec.message.trim() === "");
    expect(bad).toEqual([]);
  });

  it("업무 거부는 서버 오류(500)가 아니다 — 500은 서버 실패만", () => {
    const serverFailures = Object.entries(API_ERROR_CODES).filter(([, spec]) => spec.status === 500).map(([code]) => code).sort();
    expect(serverFailures).toEqual([
      "account-consistency-repair-required", "account-mutation-failed", "data-reset-failed",
      "password-changed-record-failed", "server-credentials-missing",
    ]);
  });
});
