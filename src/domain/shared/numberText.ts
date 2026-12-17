// src/domain/shared/numberText.ts
// 숫자 입력칸의 글자 — 쉼표 없는 원값(저장·계산이 읽는 값)과 쉼표로 자릿수를 나눈 보이는 값(`12,000`) 사이를 옮긴다.
// 입력칸 `components/ui/NumberInput`이 쓴다. 값은 늘 원값으로 들고 보일 때만 쉼표를 붙인다 —
// 읽는 쪽(시급표·단가표·한도 저장)은 쉼표를 모르고, 쉼표를 떼는 파서(`domain/payroll/rateSheet` 등)도 그대로 맞는다.

/** 전각 숫자·마침표(IME)를 반각으로. */
function toHalfWidth(text: string): string {
  return text.replace(/[０-９．]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0));
}

/**
 * 입력한 글자 → 원값. 숫자만 남기고(쉼표·공백·글자·부호는 버린다), 소수를 받으면 첫 마침표 하나만 남긴다.
 * 빈 칸은 빈 글자 그대로다 — 빈 칸 = 미입력(키 삭제)을 읽는 폼이 있다.
 */
export function sanitizeNumberText(text: string, { decimals = false }: { decimals?: boolean } = {}): string {
  const half = toHalfWidth(text);
  if (!decimals) return half.replace(/\D/g, "");
  let seenDot = false;
  let out = "";
  for (const char of half) {
    if (char >= "0" && char <= "9") out += char;
    else if (char === "." && !seenDot) {
      seenDot = true;
      out += char;
    }
  }
  return out;
}

/** 원값 → 보이는 값. 정수 부분만 세 자리마다 쉼표를 넣고 소수 부분·끝의 마침표(`12.`)는 그대로 둔다. */
export function groupThousands(raw: string): string {
  const dot = raw.indexOf(".");
  const integer = dot === -1 ? raw : raw.slice(0, dot);
  const rest = dot === -1 ? "" : raw.slice(dot);
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + rest;
}

/** 보이는 값에서 원값 글자(숫자·마침표) `count`개 바로 뒤의 위치 — 쉼표를 넣은 뒤 커서를 같은 숫자 뒤로 돌려놓는다. */
export function caretAfterSignificant(formatted: string, count: number): number {
  if (count <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index += 1) {
    if (formatted[index] !== ",") seen += 1;
    if (seen === count) return index + 1;
  }
  return formatted.length;
}
