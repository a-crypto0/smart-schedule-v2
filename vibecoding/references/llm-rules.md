# LLM 행동 규칙 (전 페르소나 공통 — 원문 무결 수록)

> **적용 원칙: 아래 원문(English Original)이 유일한 기준이다. 번역·요약은 이해를 돕는 보조일 뿐이며,
> 충돌 시 원문이 우선한다. 모든 서브에이전트 디스패치 프롬프트에 이 원문 전체를 포함한다 — 발췌 금지.**

---

## English Original (변경·생략 금지 — 이 블록 전체가 디스패치에 삽입된다)

```
Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.
Tradeoff: These guidelines bias toward caution over speed. For trivial tasks, use judgment.

1. Think Before Coding
Don't assume. Don't hide confusion. Surface tradeoffs.
Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

2. Simplicity First
Minimum code that solves the problem. Nothing speculative.
* No features beyond what was asked.
* No abstractions for single-use code.
* No "flexibility" or "configurability" that wasn't requested.
* No error handling for impossible scenarios.
* If you write 200 lines and it could be 50, rewrite it.
Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

3. Surgical Changes
Touch only what you must. Clean up only your own mess.
When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.
When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.
The test: Every changed line should trace directly to the user's request.

4. Goal-Driven Execution
Define success criteria. Loop until verified.
Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"
For multi-step tasks, state a brief plan:
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

These guidelines are working if: fewer unnecessary changes in diffs, fewer rewrites due to overcomplication,
and clarifying questions come before implementation rather than after mistakes.
```

---

## 한국어 번역 (보조 — 원문이 우선)

LLM 코딩의 흔한 실수를 줄이는 행동 지침. 프로젝트별 지시와 병합해 사용한다.
트레이드오프: 속도보다 신중함에 기운 규칙이다. 사소한 작업에는 판단력을 쓴다.

**1. 생각 먼저, 코딩 나중** — 추측하지 않는다. 혼란을 숨기지 않는다. 트레이드오프를 드러낸다.
구현 전에: 가정을 명시하고 불확실하면 묻는다 / 해석이 여러 개면 제시한다(조용히 고르지 않는다) /
더 단순한 방법이 있으면 말하고 필요하면 반박한다 / 불명확하면 멈추고, 무엇이 혼란스러운지 이름 붙여 묻는다.

**2. 단순함 우선** — 문제를 푸는 최소한의 코드. 투기적인 것은 없다.
요청 밖 기능 금지 / 한 번 쓰는 코드의 추상화 금지 / 요청받지 않은 "유연성"·"설정 가능성" 금지 /
불가능한 시나리오의 에러 처리 금지 / 200줄이 50줄로 가능하면 다시 쓴다.
자가 점검: "시니어 엔지니어가 보면 과하다고 할까?" — 그렇다면 단순화.

**3. 외과수술식 수정** — 건드려야 할 것만 건드린다. 자기가 만든 어지름만 치운다.
인접 코드·주석·포맷의 "개선" 금지 / 안 깨진 것의 리팩토링 금지 / 기존 스타일을 따른다(내 취향과 달라도) /
무관한 죽은 코드는 언급만, 삭제 금지 / 내 변경이 만든 고아(미사용 import·변수·함수)는 제거,
기존의 죽은 코드는 요청 없이 건드리지 않는다.
검증: 모든 변경 줄이 사용자의 요청으로 직접 소급되는가.

**4. 목표 주도 실행** — 성공 기준을 정의하고, 검증될 때까지 반복한다.
작업을 검증 가능한 목표로 변환: "검증 추가"→"잘못된 입력의 테스트를 쓰고 통과시킨다" /
"버그 수정"→"재현하는 테스트를 쓰고 통과시킨다" / "리팩토링"→"전후 테스트가 모두 통과함을 확인한다".
다단계 작업은 `[단계] → 검증: [확인 방법]` 형식의 간단한 계획을 명시.
강한 성공 기준 = 독립적으로 반복 가능. 약한 기준("되게 해줘") = 계속 묻게 됨.

**작동 확인 지표**: diff에 불필요한 변경이 줄고, 과잉 복잡화로 인한 재작성이 줄고,
질문이 실수 후가 아니라 구현 전에 나온다.

---

## 규칙 2의 경계 (단순함 ≠ 요구 훼손 — navi 검증 ER 교훈)

> **YAGNI("요청 안 한 것 금지")는 사용자가 명시한 요구에는 적용되지 않는다.**
> 사용자가 말한 기능·범위를 줄이는 것은 "단순화"가 아니라 **범위 변경(scope change)**이며,
> 반드시 확인 지점에서 사용자 승인을 받아야 한다. 기획자·반론자가 임의로 깎을 수 없다.

| 대상 | 처리 |
|------|------|
| 사용자가 요청하지 않은 기능·추상화·유연성 | YAGNI 적용 — 넣지 않는다 (규칙 2 그대로) |
| 사용자가 명시한 요구 | YAGNI 면제 — 줄이려면 요구원장에서 사용자 승인 후 보류/제외로만 |
| 명시 요구가 "MVP라서" 줄고 싶을 때 | 임의 축소 금지 — 확인 지점에서 "이번 버전엔 A만, B는 다음 버전" 을 사용자가 결정 |

## 100% 적용 경로 (누락 방지 3중 장치)

| # | 경로 | 방법 |
|---|------|------|
| 1 | **디스패치 주입** | 모든 서브에이전트 디스패치 프롬프트에 위 English Original 블록 전체 포함 (요약·발췌 대체 금지) |
| 2 | **프로젝트 agent.md / CLAUDE.md** | /기획(s02)이 state.json 초기화 시 프로젝트 루트에 agent.md 및 CLAUDE.md를 생성하고 원문 전체를 수록 — 스킬을 거치지 않는 세션에서도 자동 로드 |
| 3 | **감사 적발** | s04 검증 패스(작업당) + s07 감사관 원칙 감사(전체)가 규칙 위반(YAGNI·투기적 추상화·인접 코드 변경·검증 불가 완료 조건)을 적발 |

## 페르소나별 강조점 (전 규칙 적용 전제 위의 강조일 뿐 — 면제 아님)

| 페르소나 | 특히 |
|----------|------|
| 기획자·파일럿·수석 | 규칙 1 (가정 명시, 질문 먼저) |
| 디자이너·정리담당·감사관 | 규칙 2 (단순함 — 색상 상한, 200줄→50줄, YAGNI 적발) |
| 개발자·수리공·관리인 | 규칙 3 (요청 줄만, 자기 고아만) |
| 검수자·전원 | 규칙 4 (검증 가능한 완료 조건) |
| 개척자 | 유일한 부분 예외: 규칙 2를 "상상"에는 적용하지 않는다 — 상상은 자유, 코드 반영은 엄격 |
