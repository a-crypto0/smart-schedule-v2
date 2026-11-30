// src/domain/shared/aiCandidates.ts
// 외부 AI(Google Gemini)로 보내는 후보 명단을 줄인다 — 글에 이름이 나온 사람만, 실제 id 대신 가명으로(B5-010 · A5-034 · A6-034).
// AI가 하는 일은 글에 나온 이름을 후보 id로 바꾸는 것뿐이다. 글에 없는 사람의 이름은 쓸 데가 없고(이름 없이 인력을
// 고르지 말라고 프롬프트가 막는다), 실제 id(지원인력은 로그인 uid)는 AI가 알 필요가 없다.
// 예전에는 활성 지원인력 전원(최대 200명)의 실제 id와 이름을 매번 보냈다.

/**
 * AI 입력창 공통 안내 — 보내기 전에 늘 보인다(B5-010). 사실만 적는다: 서버는 글을 저장하지 않고 변경 이력에 누가 언제
 * 보냈는지와 글자 수·해석 건수만 남긴다(`buildAiParseAuditLog`·`buildAiRosterParseAuditLog`). 구글 쪽 보관·이용은 센터가 쓰는 요금제를 따른다.
 */
export const AI_SEND_PRIVACY_NOTICE =
  "이 앱은 보낸 글을 저장하지 않습니다(변경 이력에는 누가 언제 보냈는지와 글자 수·해석 건수만 남습니다). 구글 무료 요금제에서는 보낸 글이 구글 서비스 개선에 쓰일 수 있으니, 병명 같은 자세한 사정은 빼고 적어 주세요.";

export interface AiCandidate {
  id: string;
  name: string;
}

function withoutSpaces(text: string): string {
  return text.replace(/\s+/g, "");
}

/** 두 글자 성 — 네 글자 이상 이름이면 앞 두 글자를 뗀 이름으로도 찾는다("민수 선생님" → 남궁민수). */
const TWO_CHARACTER_SURNAMES = ["남궁", "황보", "제갈", "선우", "독고", "사공", "서문"];

/** 성을 뺀 이름들 — 한 글자 이름은 넣지 않는다(너무 많이 걸린다). 세 글자 '선우진'은 선+우진일 수도 있어 '우진'만 본다. */
function givenNames(full: string): string[] {
  const names = full.length >= 3 ? [full.slice(1)] : [];
  if (full.length >= 4 && TWO_CHARACTER_SURNAMES.some((surname) => full.startsWith(surname))) names.push(full.slice(2));
  return names;
}

/** 지운 낱말 자리 — 앞뒤 글자가 붙어 없던 이름이 생기지 않게 둔다. 이름에는 없는 문자다(`promptSafeName`이 제어 문자를 지운다). */
const WORD_GAP = "\u0000";

/** 글에서 이름이 아닌 낱말을 지운다 — 긴 낱말부터('2인동시지원'을 '동시지원'보다 먼저). 띄어쓰기는 이미 뺀 글이다. */
function withoutWords(body: string, words: readonly string[]): string {
  const sorted = words.map(withoutSpaces).filter((word) => word.length > 0).sort((a, b) => b.length - a.length);
  return sorted.reduce((rest, word) => rest.split(word).join(WORD_GAP), body);
}

/**
 * 글에 이름이 나온 후보만 고른다 — 띄어쓰기는 보지 않는다.
 * 성명이 들어 있거나, 세 글자 이상 이름이면 성을 뺀 이름("영희 선생님" → 김영희, "민수 선생님" → 남궁민수)이 들어 있으면
 * 나온 것으로 본다. 비슷한 이름이 함께 걸리는 것은 괜찮다 — 누구인지 애매하면 AI는 고르지 않고 사람이 고른다.
 * 이름의 보이지 않는 문자는 보내는 이름(`promptSafeName`)과 같이 지우고 비교한다.
 * `notNames`(서비스 이름 같은 일 낱말)는 성을 뺀 이름을 찾을 때만 글에서 지운다 — '활동지원'의 '지원'이 김지원으로 걸리지 않게.
 * 성명은 원래 글에서 찾는다('김지원 인력'에서 '지원인력'을 지우면 성명이 사라진다).
 */
export function candidatesMentionedIn<T extends AiCandidate>(text: string, candidates: readonly T[], notNames: readonly string[] = []): T[] {
  const body = withoutSpaces(text);
  const givenBody = withoutWords(body, notNames);
  return candidates.filter(({ name }) => {
    const full = withoutSpaces(promptSafeName(name));
    if (full.length === 0) return false;
    return body.includes(full) || givenNames(full).some((given) => givenBody.includes(given));
  });
}

/**
 * 프롬프트에 싣는 이름 — 줄바꿈·제어 문자는 공백 하나로, 보이지 않는 서식 문자(방향 바꿈 등)는 지운다(B5-025).
 * 명단은 JSON 문자열로 싣지만 `JSON.stringify`는 U+2028·U+2029(줄·문단 구분자)·U+0085·방향 바꿈 문자를 그대로 둔다 —
 * 이름 속 줄바꿈이 프롬프트의 규칙 줄로 읽히지 않게 이름 자체도 한 줄로 만든다.
 */
export function promptSafeName(name: string): string {
  return name.replace(/\p{Cf}/gu, "").replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
}

/** AI에 보낼 가명 명단과, AI가 돌려준 가명을 실제 id로 되돌리는 함수. */
export interface AliasedCandidates {
  /** `{ id: 가명, name }` — 가명은 접두사 + 순번(w1, w2 …), 이름은 한 줄로(`promptSafeName`) */
  sent: AiCandidate[];
  /** 보낸 가명 모음 — AI 출력 검증용 */
  aliases: Set<string>;
  /** 가명 → 실제 id. 보내지 않은 값이면 null */
  realId: (alias: string) => string | null;
}

export function aliasCandidates(prefix: string, candidates: readonly AiCandidate[]): AliasedCandidates {
  const realIdByAlias = new Map<string, string>();
  const sent = candidates.map(({ id, name }, index) => {
    const alias = `${prefix}${index + 1}`;
    realIdByAlias.set(alias, id);
    return { id: alias, name: promptSafeName(name) };
  });
  return {
    sent,
    aliases: new Set(realIdByAlias.keys()),
    realId: (alias) => realIdByAlias.get(alias) ?? null,
  };
}
