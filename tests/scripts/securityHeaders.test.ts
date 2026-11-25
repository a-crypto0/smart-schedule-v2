// tests/scripts/securityHeaders.test.ts
// 보안 헤더(종합분석 B5-018 · A0-008) — 모든 화면·API 응답에 클릭재킹 방지·nosniff·HSTS·기기 기능 끄기가 붙고,
// CSP는 막지 않는 보고 전용이며 앱이 실제로 불러오는 것(Firebase Auth·Firestore·인라인 부트 스크립트)을 담는지 고정한다.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import headersModule from "../../security-headers.js";

type Header = { key: string; value: string };
type Options = { dev?: boolean; env?: Record<string, string | undefined> };
const core = headersModule as unknown as {
  HSTS_MAX_AGE_SECONDS: number;
  buildContentSecurityPolicy: (options?: Options) => string;
  buildSecurityHeaders: (options?: Options) => Header[];
  findSecurityHeaderProblems: (headers: Record<string, string | string[] | undefined>) => string[];
};

const PROD_ENV = { NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "smart-schedule.firebaseapp.com" };

function directive(policy: string, name: string): string[] | null {
  const part = policy.split(";").map((item) => item.trim()).find((item) => item.split(/\s+/)[0] === name);
  return part ? part.split(/\s+/).slice(1) : null;
}

function headerMap(headers: Header[]): Record<string, string> {
  return Object.fromEntries(headers.map(({ key, value }) => [key.toLowerCase(), value]));
}

describe("보안 헤더 목록", () => {
  const headers = headerMap(core.buildSecurityHeaders({ env: PROD_ENV }));

  it("다른 사이트가 틀(iframe)에 넣지 못하게 하고, 형식 추측·출처 노출·기기 기능을 막는다", () => {
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    for (const feature of ["camera", "microphone", "geolocation", "payment", "usb"]) {
      expect(headers["permissions-policy"]).toContain(`${feature}=()`);
    }
  });

  it("임시 비밀번호 복사(클립보드 쓰기)는 끄지 않는다", () => {
    expect(headers["permissions-policy"]).not.toMatch(/clipboard/);
  });

  it("HSTS는 1년 이상·하위 도메인 포함이고 preload 목록 등재는 하지 않는다", () => {
    const hsts = headers["strict-transport-security"];
    expect(Number(/max-age=(\d+)/.exec(hsts)?.[1])).toBeGreaterThanOrEqual(31_536_000);
    expect(hsts).toContain("includeSubDomains");
    expect(hsts).not.toMatch(/preload/i);
  });

  it("CSP는 보고 전용으로만 보낸다 — 막는 정책(Content-Security-Policy)은 없다", () => {
    expect(headers["content-security-policy-report-only"]).toBeTruthy();
    expect(headers["content-security-policy"]).toBeUndefined();
  });

  it("검사기는 이 목록에서 문제를 찾지 못한다", () => {
    expect(core.findSecurityHeaderProblems(headers)).toEqual([]);
  });
});

describe("보고 전용 CSP — 앱이 실제로 불러오는 것", () => {
  const policy = core.buildContentSecurityPolicy({ env: PROD_ENV });

  it("틀 넣기·플러그인·base 바꾸기·외부 폼 전송을 막는다", () => {
    expect(directive(policy, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(policy, "object-src")).toEqual(["'none'"]);
    expect(directive(policy, "base-uri")).toEqual(["'self'"]);
    expect(directive(policy, "form-action")).toEqual(["'self'"]);
    expect(directive(policy, "default-src")).toEqual(["'self'"]);
  });

  it("Firebase Auth(로그인·토큰 갱신)와 Firestore로 연결할 수 있다", () => {
    expect(directive(policy, "connect-src")).toEqual(expect.arrayContaining([
      "'self'",
      "https://identitytoolkit.googleapis.com",
      "https://securetoken.googleapis.com",
      "https://firestore.googleapis.com",
    ]));
  });

  it("휴대폰·Safari에서 Firebase Auth가 띄우는 로그인 틀(authDomain)과 그 로더(apis.google.com)를 허용한다", () => {
    expect(directive(policy, "frame-src")).toEqual(["https://smart-schedule.firebaseapp.com"]);
    expect(directive(policy, "script-src")).toContain("https://apis.google.com");
  });

  it("루트 레이아웃의 인라인 부트 스크립트(글자 크기 · SessionHintBoot)와 Next 인라인 스크립트를 위해 'unsafe-inline'을 두고 해시·nonce는 넣지 않는다", () => {
    const scriptSrc = directive(policy, "script-src") ?? [];
    expect(scriptSrc).toContain("'unsafe-inline'");
    // 해시·nonce가 하나라도 있으면 브라우저가 'unsafe-inline'을 무시해 Next 인라인 스크립트가 위반이 된다.
    expect(scriptSrc.some((source) => /^'(sha\d+|nonce)-/.test(source))).toBe(false);
    expect(directive(policy, "style-src")).toContain("'unsafe-inline'");
  });

  it("배포 빌드에는 eval을 허용하지 않고, next dev(React 새로 고침)에만 허용한다", () => {
    expect(directive(policy, "script-src")).not.toContain("'unsafe-eval'");
    const devPolicy = core.buildContentSecurityPolicy({ dev: true, env: PROD_ENV });
    expect(directive(devPolicy, "script-src")).toContain("'unsafe-eval'");
  });

  it("에뮬레이터 주소는 에뮬레이터 빌드에만 들어간다", () => {
    expect(policy).not.toContain("127.0.0.1");
    const emulatorPolicy = core.buildContentSecurityPolicy({
      env: { ...PROD_ENV, NEXT_PUBLIC_USE_FIREBASE_EMULATOR: "1", NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085" },
    });
    expect(directive(emulatorPolicy, "connect-src")).toEqual(expect.arrayContaining(["http://127.0.0.1:9099", "http://127.0.0.1:8085"]));
    expect(directive(emulatorPolicy, "frame-src")).toContain("http://127.0.0.1:9099");
  });

  it("authDomain 값에 세미콜론·공백이 섞여도 정책을 바꾸지 못한다", () => {
    const injected = core.buildContentSecurityPolicy({ env: { NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "x.com; script-src *" } });
    expect(injected).not.toContain("x.com");
    expect(directive(injected, "frame-src")).toEqual(["'none'"]);
    expect(directive(injected, "script-src")).not.toContain("*");
  });
});

describe("next.config.js", () => {
  const require = createRequire(import.meta.url);
  const { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } = require("next/constants");
  const configFactory = require("../../next.config.js");

  it("모든 경로(화면·API·정적 파일)에 같은 보안 헤더를 붙이고 X-Powered-By를 빼낸다", async () => {
    const config = configFactory(PHASE_PRODUCTION_BUILD);
    expect(config.poweredByHeader).toBe(false);
    const rules = await config.headers();
    expect(rules).toHaveLength(1);
    expect(rules[0].source).toBe("/:path*");
    expect(core.findSecurityHeaderProblems({ ...headerMap(rules[0].headers) })).toEqual([]);
    expect(directive(headerMap(rules[0].headers)["content-security-policy-report-only"], "script-src")).not.toContain("'unsafe-eval'");
  });

  it("next dev에서는 dev 정책(eval 허용)을 붙인다", async () => {
    const rules = await configFactory(PHASE_DEVELOPMENT_SERVER).headers();
    expect(directive(headerMap(rules[0].headers)["content-security-policy-report-only"], "script-src")).toContain("'unsafe-eval'");
  });
});

describe("응답 헤더 검사기(smoke:http)", () => {
  const good = headerMap(core.buildSecurityHeaders({ env: PROD_ENV }));

  it("빠졌거나 약한 헤더를 하나씩 찾아낸다", () => {
    expect(core.findSecurityHeaderProblems({})).toHaveLength(9);
    expect(core.findSecurityHeaderProblems({ ...good, "x-frame-options": "SAMEORIGIN" })).toEqual(["x-frame-options가 DENY가 아니다"]);
    expect(core.findSecurityHeaderProblems({ ...good, "referrer-policy": "unsafe-url" })).toEqual(["referrer-policy가 약하다: unsafe-url"]);
    expect(core.findSecurityHeaderProblems({ ...good, "strict-transport-security": "max-age=3600; includeSubDomains" })).toHaveLength(1);
    expect(core.findSecurityHeaderProblems({ ...good, "permissions-policy": "camera=(self)" })).toHaveLength(3);
    expect(core.findSecurityHeaderProblems({ ...good, "x-powered-by": "Next.js" })).toEqual(["x-powered-by가 남아 있다"]);
  });
});
