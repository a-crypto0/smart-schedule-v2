// src/server/security/requestIp.test.ts
// 가입 IP 버킷 키 — 위조 가능한 X-Forwarded-For를 무시하고 IPv6는 /64로 접는다(B5-002).
import { describe, expect, it } from "vitest";
import { rateLimitIpBucket, requestIpKey } from "./requestIp";

describe("rateLimitIpBucket", () => {
  it("IPv6는 같은 /64면 표기와 무관하게 같은 버킷이다", () => {
    const bucket = rateLimitIpBucket("2001:db8:abcd:12:1:2:3:4");
    expect(bucket).toBe("2001:db8:abcd:12::/64");
    expect(rateLimitIpBucket("2001:0DB8:ABCD:0012:ffff::9")).toBe(bucket);
    expect(rateLimitIpBucket("[2001:db8:abcd:12::1]:443")).toBe(bucket);
    expect(rateLimitIpBucket("2001:db8:abcd:12::1%eth0")).toBe(bucket);
    expect(rateLimitIpBucket("2001:db8:abcd:13::1")).not.toBe(bucket);
  });

  it("앞쪽이 생략된 IPv6와 끝이 IPv4 표기인 IPv6도 펼쳐서 접는다", () => {
    expect(rateLimitIpBucket("::1")).toBe("0:0:0:0::/64");
    expect(rateLimitIpBucket("2001:db8::")).toBe("2001:db8:0:0::/64");
    expect(rateLimitIpBucket("64:ff9b:1:2:3:4:192.0.2.1")).toBe("64:ff9b:1:2::/64");
  });

  it("IPv4와 IPv4-mapped IPv6는 주소 그대로다", () => {
    expect(rateLimitIpBucket("203.0.113.7")).toBe("203.0.113.7");
    expect(rateLimitIpBucket("203.0.113.7:51234")).toBe("203.0.113.7");
    expect(rateLimitIpBucket("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("IP 표기가 아니면 null이다(원문을 키로 쓰지 않는다)", () => {
    expect(rateLimitIpBucket("1:2:3:4:5:6:7:8:9")).toBeNull();
    expect(rateLimitIpBucket("zz::1")).toBeNull();
    expect(rateLimitIpBucket("daily-all")).toBeNull();
    expect(rateLimitIpBucket("999.0.113.7")).toBeNull();
    expect(rateLimitIpBucket("::ffff:203.0.113.256")).toBeNull();
    expect(rateLimitIpBucket("")).toBeNull();
  });
});

describe("requestIpKey", () => {
  it("클라이언트가 보낸 X-Forwarded-For는 무시하고 플랫폼 헤더만 쓴다", () => {
    const keys = ["198.51.100.1", "198.51.100.2, 10.0.0.1"].map((forwarded) => requestIpKey(new Headers({
      "x-forwarded-for": forwarded,
      "x-vercel-forwarded-for": "203.0.113.7",
    })));
    expect(keys).toEqual(["203.0.113.7", "203.0.113.7"]);
    expect(requestIpKey(new Headers({ "x-forwarded-for": "198.51.100.1" }))).toBe("unknown");
  });

  it("x-vercel-forwarded-for가 없으면 x-real-ip, 둘 다 없으면 unknown", () => {
    expect(requestIpKey(new Headers({ "x-real-ip": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(requestIpKey(new Headers({ "x-vercel-forwarded-for": "", "x-real-ip": "203.0.113.9" }))).toBe("203.0.113.9");
    expect(requestIpKey(new Headers())).toBe("unknown");
  });

  it("플랫폼 헤더 값이 IP가 아니면 원문 대신 invalid 한 버킷이다", () => {
    // 원문을 쓰면 `daily-all`·`global-all`이 같은 컬렉션의 일일·전역 버킷 문서 ID와 겹쳤다.
    expect(requestIpKey(new Headers({ "x-real-ip": "daily-all" }))).toBe("invalid");
    expect(requestIpKey(new Headers({ "x-vercel-forwarded-for": "global-all" }))).toBe("invalid");
    expect(requestIpKey(new Headers({ "x-vercel-forwarded-for": "../users/x" }))).toBe("invalid");
  });

  it("IPv6 /64를 Firestore 문서 ID로 안전한 키로 만든다", () => {
    const key = requestIpKey(new Headers({ "x-vercel-forwarded-for": "2001:db8:abcd:12:1:2:3:4" }));
    expect(key).toBe("2001_db8_abcd_12___64");
    expect(requestIpKey(new Headers({ "x-vercel-forwarded-for": "2001:db8:abcd:12:9:9:9:9" }))).toBe(key);
  });
});
