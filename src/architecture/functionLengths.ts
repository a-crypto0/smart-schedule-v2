// src/architecture/functionLengths.ts
// 구조 테스트의 "함수 길이 래칫"이 쓰는 측정기. 파일 줄 수 상한(600)만으로는 파일 안에서 한 함수가 자라는 것
// (예전 근무 저장 POST 323줄, 화면 저장 흐름 runSaveFlow)을 막지 못해 함수 단위로 잰다(B1 3단계 검증 — 함수 길이 경보).
// lint는 --max-warnings=0이라 ESLint 경고(max-lines-per-function)로 넣으면 곧 실패가 된다 — 그래서 래칫으로 둔다.
import ts from "typescript";

export interface FunctionLength {
  /** `src 기준 경로 › 이름 사슬` — 이름 없는 함수는 부른 함수(`useEffect(…)`)·JSX 속성(`onClick=`)으로 부른다. */
  key: string;
  /** 본문이 시작하는 줄부터 끝나는 줄까지(빈 줄·주석 포함). 화살표 함수의 식 본문(`=> (<div>…</div>)`)도 본문이다. */
  lines: number;
}

function nameOf(node: ts.SignatureDeclaration, source: ts.SourceFile): string {
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isAccessor(node)) && node.name) {
    return node.name.getText(source);
  }
  if (ts.isConstructorDeclaration(node)) return "constructor";
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) return parent.name.getText(source);
  if (ts.isCallExpression(parent)) {
    const callee = parent.expression.getText(source).replace(/\s+/g, "");
    return `${callee.length > 40 ? callee.slice(-40) : callee}(…)`;
  }
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) return `${parent.parent.name.getText(source)}=`;
  return "(익명)";
}

/** 파일 하나의 모든 함수(선언·식·화살표·메서드) 본문 줄 수. 안쪽 함수도 따로 센다(바깥 함수 길이에도 들어간다). */
export function measureFunctionLengths(relativePath: string, text: string): FunctionLength[] {
  const kind = relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(relativePath, text, ts.ScriptTarget.Latest, true, kind);
  const lineOf = (position: number) => source.getLineAndCharacterOfPosition(position).line;
  const found: FunctionLength[] = [];
  const seen = new Map<string, number>();
  const visit = (node: ts.Node, chain: readonly string[]) => {
    let inner = chain;
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      inner = [...chain, nameOf(node, source)];
      const name = inner.join(" › ");
      // 같은 이름 사슬이 또 나오면(예: 한 함수 안의 useEffect 둘) 소스 순서대로 #2·#3을 붙인다.
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      found.push({
        key: `${relativePath} › ${count > 1 ? `${name} #${count}` : name}`,
        lines: lineOf(node.body.getEnd()) - lineOf(node.body.getStart(source)) + 1,
      });
    }
    ts.forEachChild(node, (child) => visit(child, inner));
  };
  visit(source, []);
  return found;
}

/**
 * 래칫 판정 — 상한을 넘는 함수는 `allowed`에 적힌 것만, 적힌 줄 수 그대로만 허용한다.
 * 늘면 `grown`, 줄었는데 숫자를 그대로 두면 `shrunk`(숫자를 낮추게 한다 — 안 그러면 줄었다가 다시 자라도 통과하는
 * "정적 래칫"이 된다, B1·A7 분석이 파일 래칫에서 짚은 결함), 상한 안으로 들어왔거나 사라지면 `resolved`(목록에서 지우게 한다).
 */
export function functionLengthRatchet(measured: FunctionLength[], limit: number, allowed: Readonly<Record<string, number>>) {
  const over = measured.filter((entry) => entry.lines > limit);
  const overKeys = new Set(over.map((entry) => entry.key));
  const listed = over.filter((entry) => entry.key in allowed);
  return {
    unexpected: over.filter((entry) => !(entry.key in allowed)).map((entry) => `${entry.key}: ${entry.lines}줄 > ${limit}`),
    grown: listed
      .filter((entry) => entry.lines > allowed[entry.key])
      .map((entry) => `${entry.key}: ${entry.lines}줄 > ${allowed[entry.key]}`),
    shrunk: listed
      .filter((entry) => entry.lines < allowed[entry.key])
      .map((entry) => `${entry.key}: ${entry.lines}줄 < ${allowed[entry.key]} — 숫자를 ${entry.lines}로 낮추세요`),
    resolved: Object.keys(allowed).filter((key) => !overKeys.has(key)),
  };
}
