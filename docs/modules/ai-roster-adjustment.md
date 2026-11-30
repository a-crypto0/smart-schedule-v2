# AI 근무표 조정

- 버전: 1.1.3
- 상태: 구현 완료 (기존 검증: [PR #59](https://github.com/a-crypto0/smart-schedule-v2/pull/59); Gemini 전환: [PR #60](https://github.com/a-crypto0/smart-schedule-v2/pull/60))
- 사용자 요청: “수요일 돌봄코치를 늘려줘”처럼 자연어 지시로 근무표 조정안을 작성한다.

## 범위와 흐름

자동 생성 화면의 요청 입력 → 인증된 `/api/ai/parse-roster` → Gemini JSON 구조화 해석 → 도메인 조정 계획 → 변경 전후·제외 이유 검토 → 새 창 시나리오 → 기존 실제 반영.

AI는 대상자·지원인력 후보 id, 서비스, 날짜 표현, 작업, 시간만 해석한다. 실제 날짜·겹침·근무 가능 시간·주간 시간·월/연간 바우처 검증은 코드가 처리한다. 원문과 모델 출력은 근무로 직접 저장되지 않는다.

## 계약

- `RosterInstruction`: `clientId`, `workerId`(없으면 null), `service`, `dates: DateSpec[]`, `action: add | extend | setTime | remove`, `startTime/endTime/extraMinutes`(없으면 null), `sourceText`.
- `RosterInstructionResult`: `instructions`, `clarification`(불명확한 요청의 안내).
- `AiRosterAdjustmentPlan`: 선택 대상자의 월 `snapshot`, `changes`(전후 근무·원문), `skipped`(날짜·사유), `softLimitHits`.
- 시작·종료를 명시한 추가/시간 변경, 종료 시간을 분 단위로 연장, 요청한 근무 삭제를 지원한다. 연장량 미지정은 필요한 정보를 안내한다.
- 다음 달로 넘어가는 월말 연장은 다음 달 월별 불가 정보를 읽지 않으므로 제외 사유를 안내하고 직접 조정하도록 한다.
- 결과는 현재 선택 대상자 범위로 제한한다. 동명이인·미지정 대상자(복수 선택)는 추측하지 않는다.

## 담당 파일

- 도메인: `domain/roster/rosterInstruction.ts`, `aiRosterAdjustment.ts`.
- 서버: `server/routes/ai/parse-roster.ts`; 서비스: `services/ai-roster.service.ts`. Gemini 제공자 오류(`ai-provider-*`) 문구는 근무 불가 해석과
  같은 `services/ai-provider-error.ts`가 만들고, 대안("기존 자동 생성")만 이 기능 것이다(A4-021).
- 공급자: `server/ai/geminiClient.ts`; 근무 불가 해석도 같은 서버 어댑터를 사용한다.
- 화면: `features/calendar/components/AiRosterRequestBox.tsx`, `AutoRosterPanel.tsx`.

## 비용과 저장

명시적으로 요청할 때만 AI 1회 호출(입력 2,000자·최대 지시 10건·사용자당 분당 5회). 기존 인증·레이트리밋을 사용하고 전체 근무 원본을 모델에 보내지 않는다. 모델에는 요청 글에 이름이 나온 대상자·지원인력 이름만 보낸다(대상자를 1명만 골랐으면 그 사람 — `rosterClientsToSend`, 사용자 결정 2026-11-30). 대상자를 여럿 골랐는데 글에 대상자 이름이 없으면 모델을 부르지 않고 이름을 묻는다(200 `{ instructions: [], clarification }`, 호출 한도·감사 로그 없음). 보낼 것은 입력 화면에 안내한다. 키 미설정 시 기존 자동 생성이 계속 동작한다.
모델을 부른 호출마다 감사 로그 1건(액션 `ai.parseRoster`, `buildAiRosterParseAuditLog`)에 누가·언제와 글자 수·지시 수만 남긴다 — 문장·이름은 담지 않는다. 변경 이력 화면은 "입력 N자 → 조정 지시 M건"으로 보이고, 빌더 이전 기록(`ai-roster-parse`)도 같은 문구다(A3-020).

월별 사용량 합계는 잔여 계산에만 쓰며 학습에서 제외한다. 실제 이번 달 근무·패턴을 사용해 과거 원본 추가 읽기를 만들지 않는다. 시나리오에는 원본 갱신 시각과 대상자 범위를 저장한다.

겹침과 월 경계 주간 합계는 관련 인력의 전월·당월·다음 달 월 캐시 API를 조회한다(기관 전체 조회 없음). 일일 한도(시니어 하드·소프트 경고)도
같은 인력 축까지 더해 서버처럼 근무자 축으로 센다 — 같은 근무는 한 번만(1.1.3, A2-005). 돌봄코치 연간 한도는 서버와 같은
`findCareCoachAnnualOverflow`라 12/31 야간은 해마다 귀속분만 더한다(B1-006). 패널 안의 동일 요청은 30초 재사용한다. 연간 한도는 월 귀속 요약과 경계 원본을 중복하지 않고 자정 이후의 미포함 몫만 더한다. 시나리오 가산 재계산은 선택하지 않은 대상자의 실제 근무도 공유 캡에 포함한다.

## 완료 기준

2026-10-01 오류 조사: 제공자 400·401·403을 전부 키 오류로 표시하던 분류를 수정한다.
명시된 잘못된 키, 요청 형식, 권한, 프로젝트 사용 조건, 모델 접근 실패를 구분하며
서버 로그에는 고정 오류 코드·HTTP 상태·모델명만 기록한다.

2026-10-01 실제 키 재현: 같은 키로 기본 요청은 200, 전체 근무표 스키마는 400이었다.
중첩 배열의 `maxItems`를 제외한 요청은 200이며 도메인 검증도 통과했다.
Gemini 전송 스키마에서만 배열 `maxItems`를 제외한다. 원본 스키마와 서버의 지시 10건·날짜 표현 31건 제한,
날짜·겹침·시간·바우처 검증은 유지한다. 최소 배열 크기와 날짜 표현의 `anyOf`도 유지한다.

2026-10-01 변경: Gemini 무료 등급을 지원하는 `gemini-3.5-flash-lite` 모델과 서버 전용 `GEMINI_API_KEY`를 사용한다. SDK 추가 없이 REST로 호출하고, 무료 한도 초과 시 재시도·유료 모델 전환 없이 안내한다. 실제 무료 여부는 Google 프로젝트의 결제 등급에 따른다.

합계를 입력해도 미배정 근무가 생성되지 않음. 수요일 돌봄코치 연장 요청의 가능한 날짜만 변경되고 한도·겹침 위반은 제외됨. 잘못된 모델 출력·권한·키 미설정·API 오류 처리. 시나리오 원본 범위 보존. 전체 CI 통과.
