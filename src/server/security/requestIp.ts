// src/server/security/requestIp.ts
// 무인증 경로(가입)의 IP 레이트리밋 버킷 키.
//
// 클라이언트가 보낸 `X-Forwarded-For`는 읽지 않는다 — 요청마다 값을 바꾸면 버킷이 매번 새 문서가
// 되어 IP 한도가 무력해진다(B5-002 재현). 플랫폼(Vercel)이 덮어쓰는 헤더만 믿고, 없으면(로컬 dev·e2e)
// 모두 "unknown" 한 버킷으로 센다. IPv6는 한 가입자가 /64 전체를 받는 게 보통이라 /64로 접는다.
// 헤더 값이 IP 표기가 아니면 원문을 쓰지 않고 "invalid" 한 버킷으로 센다 — 원문을 키로 쓰면
// `daily-all` 같은 값이 같은 컬렉션의 일일·전역 버킷 문서를 가리켜 일일 창을 되돌릴 수 있었다.

const IPV4_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV4_WITH_PORT = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/;
const IPV4_MAPPED_IPV6 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/;

function firstHeaderValue(headers: Headers, name: string): string {
  return headers.get(name)?.split(",")[0]?.trim() ?? "";
}

function isIpv4(value: string): boolean {
  return IPV4_PATTERN.test(value) && value.split(".").every((octet) => Number(octet) <= 255);
}

/** IPv6를 16비트 그룹 8개로 펼친다. 형식이 틀리면 null. */
function expandIpv6(address: string): string[] | null {
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string): string[] | null => {
    if (part === "") return [];
    const pieces = part.split(":");
    const groups: string[] = [];
    for (const [index, piece] of pieces.entries()) {
      // 끝 32비트의 IPv4 표기는 /64 앞부분과 무관해 자리 수만 센다.
      if (index === pieces.length - 1 && isIpv4(piece)) {
        groups.push("0", "0");
        continue;
      }
      if (!HEX_GROUP.test(piece)) return null;
      groups.push(piece.replace(/^0+(?=.)/, ""));
    }
    return groups;
  };
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  return missing >= 1 ? [...head, ...Array<string>(missing).fill("0"), ...tail] : null;
}

/** IP 하나를 레이트리밋 단위로 접는다 — IPv4는 그대로, IPv6는 /64 접두사. IP 표기가 아니면 null. */
export function rateLimitIpBucket(ip: string): string | null {
  let value = ip.trim().toLowerCase();
  const v4WithPort = IPV4_WITH_PORT.exec(value);
  if (v4WithPort) return isIpv4(v4WithPort[1]) ? v4WithPort[1] : null;
  value = value.replace(/^\[([^\]]+)\](?::\d+)?$/, "$1").replace(/%.*$/, "");
  const mapped = IPV4_MAPPED_IPV6.exec(value);
  if (mapped) return isIpv4(mapped[1]) ? mapped[1] : null;
  if (!value.includes(":")) return isIpv4(value) ? value : null;
  const groups = expandIpv6(value);
  return groups ? `${groups.slice(0, 4).join(":")}::/64` : null;
}

/** 요청의 IP 버킷 키(Firestore 문서 ID로 안전한 문자만). 헤더가 없으면 "unknown", IP가 아니면 "invalid". */
export function requestIpKey(headers: Headers): string {
  const ip = firstHeaderValue(headers, "x-vercel-forwarded-for") || firstHeaderValue(headers, "x-real-ip");
  if (!ip) return "unknown";
  const bucket = rateLimitIpBucket(ip);
  return bucket ? bucket.replace(/[^a-zA-Z0-9.-]/g, "_") : "invalid";
}
