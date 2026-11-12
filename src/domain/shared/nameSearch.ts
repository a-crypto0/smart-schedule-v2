// src/domain/shared/nameSearch.ts
// 사람 이름 목록에서 한 명을 찾기 위한 문자열 매칭.
//
// 이 앱의 이름 목록은 대부분 한글이고, 길어야 세 글자다. 그래서 "부분일치"만으로는
// 별로 좁혀지지 않는다 — 지원인력 150명 중 "김"으로 시작하는 사람이 수십 명이다.
// 초성(ㄱㅅ)까지 받으면 두 글자만 눌러도 한두 명으로 줄어든다.
//
// 규칙은 셋이다:
//   ① 검색어에 한글 음절·영문·숫자가 섞여 있으면 **부분일치**(대소문자 무시).
//   ② 검색어가 자음(ㄱ~ㅎ)만이면 이름의 **초성 문자열**에 부분일치.
//   ③ 한/영 키를 잊고 친 검색어도 찾는다 — 영문("rla")은 한글("김")로, 한글로 친 영문 이름
//      ("ㅡㅁ갸ㅁ")은 자판 키("maria")로 바꿔 한 번 더 본다(`hangulTyping.ts`).
// ②를 ①과 합치지 않는 이유: "ㄱ"만 눌러도 초성이 ㄱ인 이름이 다 뜨는 것이 의도이고,
// 반대로 이름 안에 자음 낱자가 들어 있는 경우는 실제 데이터에 없다.

import { hangulToKeys, typeAsHangul } from "@/domain/shared/hangulTyping";

const CHOSUNG = [
  "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
  "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
] as const;

// 한글 음절은 U+AC00부터 초성×588 + 중성×28 + 종성 순으로 배열된다.
const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
const SYLLABLES_PER_CHOSUNG = 588;

/** 이름의 초성 문자열 — 한글 음절만 초성으로 바꾸고 나머지 글자는 그대로 둔다. */
export function toChosung(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code >= HANGUL_FIRST && code <= HANGUL_LAST) {
      out += CHOSUNG[Math.floor((code - HANGUL_FIRST) / SYLLABLES_PER_CHOSUNG)];
    } else {
      out += char;
    }
  }
  return out;
}

/** 검색어가 자음 낱자로만 이뤄졌는지(= 초성 검색 의도) */
function isChosungQuery(query: string): boolean {
  return /^[ㄱ-ㅎ]+$/.test(query);
}

/**
 * 이름이 검색어에 걸리는가. 빈 검색어는 모두 통과시킨다(필터 없음).
 * 부분일치가 먼저이고, 자음만 입력했을 때만 초성 일치를 본다.
 */
export function matchesNameQuery(name: string, query: string): boolean {
  const raw = query.trim();
  if (raw.length === 0) return true;
  if (matchesTyped(name, raw.toLowerCase())) return true;
  // 한/영 키를 잊고 친 경우 — 영문 → 한글(쌍자음 Shift를 살리려고 소문자로 바꾸기 전에),
  // 영문 이름이면 한글 → 자판 키.
  const asHangul = typeAsHangul(raw);
  if (asHangul !== raw && matchesTyped(name, asHangul)) return true;
  return /[a-z]/i.test(name) && name.toLowerCase().includes(hangulToKeys(raw).toLowerCase());
}

function matchesTyped(name: string, q: string): boolean {
  if (name.toLowerCase().includes(q)) return true;
  return isChosungQuery(q) && toChosung(name).includes(q);
}
