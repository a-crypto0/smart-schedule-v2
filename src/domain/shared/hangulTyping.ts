// src/domain/shared/hangulTyping.ts
// 영문 자판 상태로 친 글자를 두벌식 한글로 바꾼다 — "rlatjdgh" → "김성호".
//
// 검색창은 이름(대부분 한글)을 찾는 곳인데, 브라우저는 입력기의 한/영 상태를 정할 수 없다.
// 그래서 한/영 키를 잊고 친 영문을 **한글로 받아 주는 것**이 검색의 기본이다.
// 이미 한글인 부분은 자판 키로 풀었다가 다시 조합하므로, 입력기가 하는 것처럼
// 앞 글자의 받침이 다음 모음으로 넘어간다("김" + "k" → "기마").
//
// ⚠️ 영문이 한 글자도 없으면 입력을 **그대로** 돌려준다 — 한글 입력기가 조합 중인 값을
// 다시 쓰면 조합이 끊긴다.

const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ";
const JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;

/** 두벌식 자판 — 소문자 키. 쌍자음·ㅒ·ㅖ만 Shift 키가 따로 있다. */
const KEY_TO_JAMO: Record<string, string> = {
  r: "ㄱ", s: "ㄴ", e: "ㄷ", f: "ㄹ", a: "ㅁ", q: "ㅂ", t: "ㅅ", d: "ㅇ", w: "ㅈ", c: "ㅊ",
  z: "ㅋ", x: "ㅌ", v: "ㅍ", g: "ㅎ",
  k: "ㅏ", o: "ㅐ", i: "ㅑ", j: "ㅓ", p: "ㅔ", u: "ㅕ", h: "ㅗ", y: "ㅛ", n: "ㅜ", b: "ㅠ",
  m: "ㅡ", l: "ㅣ",
  R: "ㄲ", E: "ㄸ", Q: "ㅃ", T: "ㅆ", W: "ㅉ", O: "ㅒ", P: "ㅖ",
};
const JAMO_TO_KEY: Record<string, string> = Object.fromEntries(
  Object.entries(KEY_TO_JAMO).map(([key, jamo]) => [jamo, key]),
);

/** 겹모음·겹받침 = 두 낱자. 자판에는 앞의 낱자만 있다. */
const COMPOUND: Record<string, string> = {
  ㅘ: "ㅗㅏ", ㅙ: "ㅗㅐ", ㅚ: "ㅗㅣ", ㅝ: "ㅜㅓ", ㅞ: "ㅜㅔ", ㅟ: "ㅜㅣ", ㅢ: "ㅡㅣ",
  ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ", ㄼ: "ㄹㅂ", ㄽ: "ㄹㅅ",
  ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ", ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ",
};
const COMBINE: Record<string, string> = Object.fromEntries(
  Object.entries(COMPOUND).map(([compound, parts]) => [parts, compound]),
);

const isVowel = (jamo: string) => JUNG.includes(jamo);
const isConsonant = (jamo: string) => CHO.includes(jamo) || JONG.includes(jamo) && jamo !== "";

/** 한 글자를 낱자 목록으로. 한글 음절·호환 자모·자판 키가 아니면 null. */
function toJamo(char: string): string[] | null {
  const code = char.charCodeAt(0);
  if (code >= HANGUL_FIRST && code <= HANGUL_LAST) {
    const offset = code - HANGUL_FIRST;
    const jong = JONG[offset % 28];
    const jung = JUNG[Math.floor(offset / 28) % 21];
    const cho = CHO[Math.floor(offset / 588)];
    return [cho, ...(COMPOUND[jung] ?? jung), ...(jong ? COMPOUND[jong] ?? jong : "")];
  }
  if (COMPOUND[char]) return [...COMPOUND[char]];
  if (isVowel(char) || isConsonant(char)) return [char];
  const mapped = KEY_TO_JAMO[char] ?? KEY_TO_JAMO[char.toLowerCase()];
  return mapped ? [mapped] : null;
}

/** 낱자 목록을 입력기처럼 음절로 조합한다. */
function compose(jamos: string[]): string {
  let out = "";
  let cho = "";
  let jung = "";
  let jong = "";
  const flush = () => {
    if (cho && jung) {
      out += String.fromCharCode(
        HANGUL_FIRST + CHO.indexOf(cho) * 588 + JUNG.indexOf(jung) * 28 + JONG.indexOf(jong),
      );
    } else {
      out += cho + jung;
    }
    cho = ""; jung = ""; jong = "";
  };
  for (const jamo of jamos) {
    if (isVowel(jamo)) {
      if (jong) {
        // 받침이 다음 음절의 첫소리로 넘어간다. 겹받침이면 뒤 낱자만 넘어간다.
        const parts = COMPOUND[jong];
        const moving = parts ? parts[1] : jong;
        jong = parts ? parts[0] : "";
        flush();
        cho = moving;
        jung = jamo;
      } else if (jung && COMBINE[jung + jamo]) {
        jung = COMBINE[jung + jamo];
      } else if (cho && !jung) {
        jung = jamo;
      } else {
        flush();
        jung = jamo;
      }
    } else if (cho && jung) {
      if (!jong && JONG.includes(jamo)) jong = jamo;
      else if (jong && COMBINE[jong + jamo]) jong = COMBINE[jong + jamo];
      else { flush(); cho = jamo; }
    } else {
      flush();
      cho = jamo;
    }
  }
  flush();
  return out;
}

/**
 * 영문 자판으로 친 부분을 한글로 바꾼다. 영문이 없으면 입력을 그대로 돌려준다.
 * 숫자·공백·기호는 그대로 두고, 그 앞뒤로 음절 조합을 끊는다.
 */
export function typeAsHangul(text: string): string {
  if (!/[A-Za-z]/.test(text)) return text;
  let out = "";
  let pending: string[] = [];
  for (const char of text) {
    const jamos = toJamo(char);
    if (jamos) { pending.push(...jamos); continue; }
    out += compose(pending) + char;
    pending = [];
  }
  return out + compose(pending);
}

/**
 * 한글을 두벌식 자판 키로 되돌린다("김" → "rla"). 영문 이름을 한글 상태로 쳤을 때
 * ("ㅡㅁ갸ㅁ" → "maria") 이름과 맞춰 보는 용도다. 한글이 아닌 글자는 그대로 둔다.
 */
export function hangulToKeys(text: string): string {
  let out = "";
  for (const char of text) {
    const jamos = /[A-Za-z]/.test(char) ? null : toJamo(char);
    out += jamos ? jamos.map((jamo) => JAMO_TO_KEY[jamo] ?? jamo).join("") : char;
  }
  return out;
}
