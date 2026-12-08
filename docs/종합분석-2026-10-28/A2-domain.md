# A2 domain

> **기록(2026-10-28) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`와 `docs/설계-체계/`가, 발견 id의 처리는 `docs/종합분석-2026-10-28/발견사항-목록.md`가 정본이다.

> 측정: 2026-10-28 · 기준 커밋 `7356b06`(앱 코드는 master `35a8ee4`와 같음)
> 구성: 읽기 3묶음(에이전트 3명, Sonnet — 절감 모드: ① `schedule` ② `voucher`·`payroll`·`client` ③ 나머지 9개 디렉터리) + 검증 1명 + 정리 1명
> 읽은 방식: 범위 소스 85개(11,697줄)는 모두 **정독**했다. 테스트 72개는 **제목만** 봤다(describe/it 추출, 발견을 확인할 때만 일부 본문 열람).
> 재현은 세션 임시 폴더의 스크립트로 했고 저장소 파일은 고치지 않았다.
> 검증: Important 후보 15건에 검증자 1명이 반박을 시도했다 → 확정 7 · 하향 8(Minor 7 · Info 1) · 기각 0.
> Critical 후보는 0건이라 Critical 전용 검증은 대상이 없었다. Minor·Info는 읽기 담당의 판정이고 검증을 거치지 않았다.

## 1. 범위와 읽은 방식

| 묶음 | 디렉터리 | 소스 파일 | 줄 | 테스트 파일(제목만) | 범위 테스트 실행 |
| --- | --- | ---: | ---: | ---: | --- |
| ① schedule | `schedule` | 30 | 4,234 | 28 | — (A0 전체 실행에서 통과) |
| ② 돈 | `voucher` 8 · `payroll` 7 · `client` 7 | 22 | 3,421 | 17 | 17 files / 168 tests 통과 |
| ③ 나머지 | `access` 6 · `admin` 2 · `audit` 2 · `availability` 2 · `coach` 2 · `scenario` 3 · `service` 1 · `shared` 14 · `team` 1 | 33 | 4,042 | 27 | 27 files / 269 tests 통과 |
| **합계** | 13개 디렉터리 | **85** | **11,697** | **72** | |

<details>
<summary>읽은 소스 파일 목록 (85)</summary>

- **① schedule (30)**: aiRosterAdjustment · autoRosterCandidates · autoRosterConstraints · autoRosterPlan · autoRosterTypes · availability · bulkSchedulePlan · clientMonthSignal · dailyLimitWarning · monthlyAttribution · monthlyUsage · nextShift · overlap · pairSupport · rosterInstruction · scheduleErrorMessage · scheduleExport · scheduleFormValidation · scheduleMutation · scheduleValidation · seniorSessions · sessionLength · summaryAggregation · timeMath · todoFilters · typeABonusAllocation · vacantWorker · workCalculation · workerMonthStats · workerSuggestion
- **② voucher (8)**: voucherUsage · voucherAutoFill · voucherPricing · patternBudgetPlan · patternApply · patternDeviation · patternHolidayPolicy · workerMonthClientSummary
- **② payroll (7)**: payroll · selfPay · coachPayroll · payrollCsv · rateSheet · rateTableImport · staffAttendance
- **② client (7)**: carryover · clientMonthSummary · clientEditorForm · clientLimits · clientLimitFields · clientMutation · clientName
- **③ access (6)**: roles · permissions · accountProfile · clientDirectory · signup · workerDirectory
- **③ shared (14)**: apiErrorStatus · csv/accounts · csv/clients · csv/core · csv/houseCoachRoster · csv/patterns · csv/schedules · dateHelpers · firestoreQuota · holidayIndex · inQueryChunk · inputLimits · nameSearch · pagination
- **③ 그 밖 (13)**: admin(accountConsistency · dataReset) · audit(auditLog · auditLog.types) · availability(parseSchema · relativeDate) · coach(coachAutoRoster · houseCoachValidation) · scenario(scenarioCalc · scenarioDiff · scenarioPromote) · service(serviceRegistry) · team(teamConfig)

</details>

- **읽지 못한 소스 파일: 없음.** 범위의 85개를 모두 읽었다(계획 §4 집계 85 / 72와 같은 수).
- **테스트는 제목만 봤다.** 본문은 확인용으로 permissions·dataReset·clientMonthSummary·clientEditorForm·voucherAutoFill·payroll 테스트 일부와
  `tests/integration/schedules.route.test.ts`(367-392, 585-626)만 열었다.
- **범위 밖 부분 읽기**(호출 계약 확인용): `server/routes/schedules.ts` 205-335 · `house-coach-shifts.ts` 60-215 · `clients.ts` · `schedules/worker-summary.ts` ·
  `server/cache/reportCache.ts`·`reportSourceQueries.ts` · `admin/accounts.ts`·`admin/users/[uid].ts` · `directory/rebuildDerivedDocs.ts` · `firestore.rules` 일부 ·
  features 패널 11개 일부(AutoRosterPanel · BulkSchedulePanel · VoucherAutoFillPanel · PatternApplyPanel · CalendarBulkPanels · ScheduleModal · ClientInlineEditor ·
  HouseCoachRosterPanel · CoachAutoRosterPanel · useCalendarViewModel · useValidationClientScope).
- **읽지 않은 것**: `routes/schedules.ts` 343행 이후 형제 재배분 구간과 `fetchSchedulesForMutationScope`(A3),
  **`scripts/migrate-*.js` 미러와 원본 계산의 대조**(계획 §5는 A2·A7 공동이었으나 A2에서는 하지 않았다 → A7), features 호출처 전체(A5·A6).
- **함께 검사한 성질**
  - 순수성: 금지 import는 schedule·나머지 묶음에서 0건을 확인했고, 아키텍처 테스트(A0 통과)가 domain 전체를 막는다.
    시간 의존은 세 곳뿐이다. `voucherAutoFill.ts:182`의 `new Date()`(A2-040), `dataReset`의 `Date.now()` 기본 인자(주입 가능), `coachAutoRoster`의 now 기본값(임시 id에만 쓰임).
  - 무작위 대조: 가산 캡 배분과 calcWork 가산 9,805건, calcWork와 급여 가산(돌봄코치·일용근로) 14,747건이 모두 불일치 0이었다.
    TZ 3종(UTC·Asia/Seoul·America/Los_Angeles)에서 재현 결과가 같았다.
- 재현 스크립트는 저장소 밖 세션 임시 폴더(`scratchpad/a2/`)에 있다. 세 읽기 담당이 같은 이름(r1~r6)을 써서 남은 파일은 마지막에 쓴 것뿐이다.
  검증자의 v0·v1·v2·v12는 남아 있다. 근거는 이 문서의 재현 절차로 남긴다.

## 2. 영역별 평가

점수는 읽기 담당이 매긴 10점 만점 종합 점수다. schedule 묶음은 5점 척도로 매겨 2배로 환산했다. 묶음마다 매긴 사람이 달라 영역 간 비교는 참고용이다.

| 영역 | 설계 | 정확성 | 테스트 | 점수 |
| --- | --- | --- | --- | ---: |
| schedule · 시간·가산 계산 (`workCalculation`·`timeMath`·`typeABonusAllocation`) | 서비스 규칙을 능력표에서 읽고 시간 산수를 timeMath로 모았다. 가산 캡 그룹 키, 계산 입력과 기록 대상의 분리, ±2일 패딩이 주석으로 잘 설명된다. 우선순위에 `"자부담"` 문자열 비교가 남았다 | 무작위 대조 두 종에서 불일치 0, TZ 3종 동일. 세그먼트별 반올림만 정책 확인 사항(A2-018) | 규칙별로 촘촘하다. 재배분 보조 함수는 통합 테스트에 기대고, 자부담 → 활동지원 순서의 감소 단언이 없다 | 9 |
| schedule · 겹침·2인 지원·일일 한도·일괄 (`overlap`·`pairSupport`·`dailyLimitWarning`·`bulkSchedulePlan`) | 겹침 판정의 정본이 하나이고 서버·화면이 같은 함수를 쓴다. 2인 지원을 대상자 축에 한정한 의도가 분명하다. 같은 결과의 두 분기와 date 선택 폴백이 남았다 | 정원·교대·인력 축 무시를 재현으로 확인했다. 일괄 수정이 짝을 늘 충돌로 건너뛴다(A2-007) | overlap·pairSupport 테스트가 촘촘하다. 일괄 수정 + 2인 지원, 주간활동 조합이 없다 | 8 |
| schedule · 월 귀속·사용량·신호·변경 계약 (`monthlyAttribution`·`monthlyUsage`·`clientMonthSignal`·`scheduleMutation`·`scheduleValidation`) | 조회 범위·게이트·월 키를 한 곳에서 파생하는 설계가 좋다. 시각·날짜 검증과 연간 기본 한도가 흩어져 있다(A2-024) | 월 경계 안분의 뒤 구간 반올림(A2-016), 문서 ID 검증(A2-023, 추정). 말일·연말·윤년 날짜 계산은 일관된다 | monthlyUsage의 "증분 = 전체" 안전망이 견고하다. 윤년·비격자 합 보존·락 ID 수집 테스트가 없다 | 8 |
| schedule · 가용성 (`availability`) | "미설정 ≠ 불가"를 파일 머리에서 강조하고 입력 검증을 서버·화면이 공유한다. 24:00을 허용하는 검증이 다른 모듈과 이름만 같다 | 두 날짜 판정·병합 구간이 정확하다. 한 달 블록만 받는 한계(A2-017)와 비달력 날짜 허용이 있다 | 자정 넘김·미설정·병합 테스트가 충실하다. 월 경계·비달력 날짜가 없다 | 9 |
| schedule · 자동 생성·AI 조정 (`autoRoster*`·`aiRosterAdjustment`·`rosterInstruction`·`sessionLength`) | 탐욕·결정성·건너뜀 사유 보고 원칙이 문서화돼 있다. AI 조정이 100줄 단일 함수이고, 죽은 잠금 경로(A1-008)·비추이 정렬·schedule ↔ voucher 의존이 있다 | 일일 한도가 근무자 축을 보지 않고(A2-005), 24:00 종료 후보가 저장 검증에 걸린다(A2-008). 말일 야간·단가 없음 정책이 두 경로에서 다르다 | 1안·2안·신규 대상자·소프트 한도는 있다. 근무자 축 하드 한도·24:00·AI 건너뜀 분기가 없다 | 6 |
| schedule · 보조 모듈 (`scheduleExport`·`scheduleFormValidation`·`scheduleErrorMessage`·`summaryAggregation`·`workerMonthStats`·`workerSuggestion`·`seniorSessions`·`todoFilters`·`nextShift`·`vacantWorker`) | 작고 순수하며 책임이 분명하다. 헤더 경로 주석이 일부 없고 테스트 전용 함수가 있다 | CSV 반올림·수식(A2-022), 폼의 익일 종료·빈 시각(A2-021). 집계 함수는 올바르다 | 기본 경로는 있다. 위 두 모듈의 경계 케이스가 없다 | 7 |
| voucher (8) | computeVouchers를 현황·제안·패턴 예산이 공유하고 날짜 순 소진이 명확하다. 장기요양 금액식 4곳·활동지원 한도식 2곳이 복제돼 있고(A2-010), 긴 함수·미사용 export·Date 직접 호출이 있다 | 판정은 대체로 정확하다. 짝 근무 초과 처리(A2-006), 미리보기의 자정 분할 무시(A2-031), 단가 미매칭 0원(A2-033)·우선순위 없음(A2-032) | patternBudgetPlan·voucherAutoFill·workerMonthClientSummary는 충실하다. voucherUsage·voucherPricing 직접 테스트와 pairSupport 케이스가 0건이다 | 6 |
| payroll (7) | 급여·자부담·코치 급여·CSV·시급표가 파일 단위로 나뉘고 rateSheet가 반올림을 모은다. 가산을 calcWork와 따로 구현하고(A2-039) coachPayroll이 timeMath를 다시 만들었다 | 주거코치 일요일 무가산·174h 캡·휴게 제외 휴일 가산·자부담 캡 공유를 확인했다. 홀수 시급·비정형 분에서 1원 차이(A2-034·A2-035) | coachPayroll(엑셀 실측 7건)·selfPay가 탄탄하다. rateTableImport·staffAttendance·payrollCsv가 얇다 | 7 |
| client (7) | 폼 → 저장 규칙을 순수 함수로 분리하고 검증을 서버·화면이 공유한다. 시니어 한도 정본이 둘이고 삭제 필드 목록이 수작업 동기화다 | 시니어 한도 미반영(A2-004), 확장형 이월(A2-002), 레거시 한도 삭제(A2-009), 시작월 직전 예상(A2-029) | carryover 등 규칙별 테스트는 있으나 편집 → 현황 계약·확장형 + 이월·레거시 케이스가 없다 | 6 |
| access | roles는 합집합·폴백·정규화가 작고 명확하다. permissions는 용도별 스코프 분리가 좋으나 죽은 export·낡은 주석이 있고 겸직 판정이 함수마다 다르다 | 겸직 검증 스코프(A2-012), 할일 필터의 날짜 무시(A2-014). 팀 기반 열람 술어는 rules와 일치한다 | roles·directories·signup은 충실하다. 겸직·isTimeOverlap이 없고 미사용 함수에만 테스트가 있다 | 6.5 |
| admin | 보상 트랜잭션, 초기화 대상과 라벨 맵의 컴파일 타임 정합이 좋다 | 파생 요약 삭제 근거·배치 499 상한이 맞다. monthlyRates 보존 여부가 불분명하다(A2-061) | 초기화 대상·라벨·잠금·청크가 테스트된다 | 8 |
| audit | auditEnvelope로 봉투를 일원화했고 민감정보 비저장 원칙이 명확하다. 빌더 19개가 거의 같은 모양이다 | 계정 로그에 roles·teams가 없고(A2-050) 가용성 로그 resourceId에 근무자가 없다(A2-060) | 빌더 9개와 auditLogExpireAt이 무테스트다 | 6.5 |
| availability (AI 해석) | 날짜 계산은 코드가 하고 확신 없는 이름은 null로 내리는 원칙이 일관된다. 네트워크·시간에 의존하지 않는다 | 날짜 해석·역전·없는 날이 안전하다. 한쪽 시각만 오면 종일 불가로 바뀐다(A2-061) | 해피패스와 경계를 잘 덮는다 | 8.5 |
| coach | 작업 복사본으로 계획하는 구조는 명확하나 140줄 체이닝 함수이고 weekKey·52시간 상수·prevDate가 다른 도메인과 겹친다 | 달 경계 주 52시간 불일치와 삭제 우선 적용(A2-003), 중복 연차·마커 무보고(A2-048), 소수 휴게 허용(A2-049) | 해피패스 4건 수준이다 | 5.5 |
| scenario | 삭제 먼저·바뀐 것만 쓰기·baseline 지문 같은 안전장치와 문서화가 훌륭하다. diff 키와 지문이 서로 다른 필드 집합을 본다 | 가산 재계산은 서버와 같은 함수를 쓴다. 메모만 바뀐 근무가 반영에서 빠진다(A2-013) | promote는 매우 두텁고 diff·calc는 얇다 | 7 |
| service (능력표) | 단일 정본·BonusRule 유니온·무 import 구조로 이 범위에서 가장 좋은 설계다 | 값이 CLAUDE.md의 서비스 규칙과 모두 일치한다. 프로토타입 키 문제(A2-051)는 실영향이 없다 | 종전 상수와의 동치성까지 촘촘하다 | 9 |
| shared | 파생 요약 완성 표시·초성 검색·태평양 쿼터 경계 등 유틸의 목적이 분명하다. CSV 파서 4종이 검증 규칙을 각자 구현하고 날짜 유틸이 중복된다 | 동명이인(A2-001), 수식 주입(A2-043), 평문 비밀번호(A2-044), 로스터 머리글(A2-046), 코치 주 한도 500(A2-042). 쿼터·페이지·검색·청크는 경계까지 올바르다 | csv.test가 해피패스 위주다. 쿼터·색인·검색·페이지는 양호하다 | 5.5 |
| team | sanitize 두 함수가 단순·순수하다. accountProfile과 같은 구조라 합칠 수 있다 | 올바르다 | 테스트 파일이 없다 | 7 |

## 3. 발견

심각도별: **Critical 0 · Important 7 · Minor 46 · Info 8**(합계 61). 여러 묶음이 같은 사실을 찾은 경우는 한 건으로 합쳤다(§3.2).

| ID | 심각도 | 태그 | 위치 | 요약 | 제안 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| A2-001 | Important | 정확성·테스트 | `src/domain/shared/csv/schedules.ts:79-80, 102-105` · `shared/csv/houseCoachRoster.ts:98` · `shared/csv/patterns.ts:76-77, 97-98` | CSV 일괄 등록(근무·주거코치 근무표·패턴)이 이름 → id를 이름 키 Map으로 풀어 동명이인이면 마지막 항목으로 조용히 매핑한다. 오류도 경고도 없고, 서버 겹침 검사로도 걸러지지 않는다. `parseSchema.ts` 머리말의 "동명이인을 조용히 찍지 않는다" 원칙이 CSV에는 적용되지 않았다 | 이름별 후보가 2건 이상이면 그 행을 "동명이인 — id 열이나 구분자를 쓰세요" 오류로 낸다. 파일 안 중복 이름도 막는다(A2-045). 동명이인 테스트 추가 | 확정(검증 통과) · 실제 동명이인 수는 운영 데이터 확인 · 화면은 A5 |
| A2-002 | Important | 정확성·테스트 | `src/domain/client/carryover.ts:19-67` · `client/clientMonthSummary.ts:143-148, 160-166, 181-185` · `voucher/voucherUsage.ts:66-72` | 주간활동 확장형 차감은 현황 표의 월 한도(①)만 줄이고, 복지부 이월(③·⑥과 `computeActivityLimit`)은 차감 전 복지부 배정으로 계산한다. 복지부 단독 대상자는 잔여(한도 − 사용)와 다음 달 이월이 확장형 시간만큼 어긋나 이월이 매달 누적해 부푼다. carryover.ts:52-53과 ⑥ 주석이 내건 "잔여가 그대로 이월" 불변식과 모순된다 | 이월 계산의 월 배정에서도 확장형을 뺄지(복지부 − 확장형) 업무 담당자와 정하고 확장형 + 이월 조합 테스트로 고정한다. 현행을 유지하면 주석에 이유를 적는다 | 확정(검증에서 추정 → 확정, 복지부 단독 대상자) · 서울시·지역구가 섞인 대상자의 차감 재원은 업무 확인 |
| A2-003 | Important | 정확성·모듈화 | `src/domain/coach/coachAutoRoster.ts:13, 122-261` · `src/features/settings/components/HouseCoachRosterPanel.tsx:61` · `CoachAutoRosterPanel.tsx:79-85` | 주거코치 연차 자동배치 계획은 이번 달 근무만으로 주 52시간을 계산하지만 서버는 월~일 주 전체를 읽어 막는다. 달 경계 주에서는 계획이 통과해도 저장이 거부되고, 적용이 "원래 근무 삭제 → 저장" 순서라 삭제만 남는다. 헤더의 "서버 52h 가드는 후속" 주석도 낡았다 | 계획 입력을 연차 날짜가 속한 주 전체(전월 말·익월 초 포함)로 넓히고, 삭제와 저장을 한 요청으로 묶거나 저장이 성공한 뒤 삭제한다. 주석을 현행화한다 | 확정(검증 통과) · 패널 적용 순서는 A6 |
| A2-004 | Important | 정확성·테스트 | `src/domain/client/clientMonthSummary.ts:153-157` · `client/clientEditorForm.ts:104-117` · `client/clientLimitFields.ts:13-15` · `src/features/calendar/modals/ScheduleModal.tsx:224` | 시니어 회차 한도를 편집 화면은 `serviceLimits.시니어`에 저장하지만 현황 표와 근무 창은 `시니어SessionLimit ?? 20`을 읽는다. `시니어SessionLimit`을 쓰는 UI가 없어 편집값이 계산에 반영되지 않고 한도는 늘 20이다. 테스트는 `시니어SessionLimit`을 직접 주입해 불일치를 가린다 | 정본을 `serviceLimits.시니어`로 정하고 clientLimits에 `getSeniorSessionLimit(client)`(serviceLimits.시니어 ?? 시니어SessionLimit ?? 20)를 두어 두 소비처가 쓰게 한다. 폼 → 저장 문서 → 현황 라운드트립 테스트를 넣고 옛 필드는 마이그레이션 뒤 폐기 | 확정(검증 통과) |
| A2-005 | Important | 정확성·테스트 | `src/domain/schedule/autoRosterConstraints.ts:185-204` · `schedule/aiRosterAdjustment.ts:122-128` | 자동 생성·AI 조정의 일일 한도(시니어 3h 하드, 활동지원 12h·방문형 8h 소프트) 합산이 대상자 축 `context.planned`만 보고 인력 축 `workerAxis`에 있는 같은 근무자의 다른 대상자 근무를 세지 않는다. 서버는 근무자 축으로 판정해 `daily-limit-exceeded`(409)를 내므로 제안이 저장 단계에서 배치째 실패한다. 소프트 경고도 과소 집계된다 | 방문형(`allowsConcurrentClients` false) 합산은 workerAxis에서 세고, 이번 배치 근무는 id로 중복을 걸러 더한다. 기관형은 지금처럼 planned. "근무자 축 시니어 2h + 후보 2h → daily-limit"과 소프트 12h 경고 회귀 테스트 추가 | 확정(검증 통과) · 패널 입력은 A5 |
| A2-006 | Important | 정확성·테스트 | `src/domain/voucher/voucherAutoFill.ts:244-270` · `src/features/calendar/components/VoucherAutoFillPanel.tsx:112-121` | 바우처 제안의 초과분 처리가 2인 동시 지원 근무를 구분하지 않아 짝 두 건을 모두 전환·재배치·삭제 후보로 낸다. 적용 패널의 `conversionWrites`는 `pairSupport`를 싣지 않아 전환본이 짝과 겹쳐 서버가 거부한다(재배치 대상인 방문요양은 표시를 실어도 허용 밖). voucher·client·payroll에 pairSupport 참조·테스트가 0건이다 | overShifts에서 pairSupport 근무를 빼거나 짝을 한 묶음으로 다루고, 전환 때 표시를 싣되 허용 서비스로만 재배치한다. 짝이 있는 초과 시나리오 테스트를 넣고 CLAUDE.md "표시를 실어야 하는 경로"에 바우처 제안 전환을 추가 | 확정(검증 통과 — trim은 삭제만 해 거부되지 않으므로 "일부만 반영" 서술은 약함) · 패널은 A5 |
| A2-007 | Important | 정확성·테스트 | `src/domain/schedule/bulkSchedulePlan.ts:81-92, 202-215, 270-280` | 일괄 수정(`buildBulkEditPlan`)이 2인 동시 지원 표시를 겹침 슬롯·변경·저장 항목에 싣지 않는다. 짝으로 묶인 근무는 메모만 바꿔도 항상 "충돌"로 건너뛰고, 짝이 없는 표시 근무는 다시 저장될 때 표시가 조용히 사라진다 | toSlot·applyChanges·items에 pairSupport를 싣고, 허용 밖 서비스로 바꾸는 변경은 표시를 떼거나 건너뛴다. 짝 근무 일괄 수정 테스트를 넣고 CLAUDE.md "다시 저장하는 경로"에 일괄 수정을 추가 | 확정(검증 통과) · A1-044와 같은 테스트 공백 |
| A2-008 | Minor | 정확성·테스트 | `src/domain/schedule/autoRosterCandidates.ts:44-46, 130-138` · `schedule/scheduleMutation.ts:51-53` · `schedule/availability.ts:27-32` | 대상자 이용 가능 구간이 "24:00"으로 끝나고 구간 길이가 1회 이용시간과 같으면, 패턴·이력이 없는 대상자의 자동 생성 후보 endTime이 "24:00"이 된다. 근무 시각 검증(00~23시)과 같은 검증을 쓰는 시나리오 저장(`schedule-scenarios.ts:52-54`)이 `invalid-scenario`(400)로 거부한다. AI add/setTime은 검증 실패 때 건너뛰므로 해당 없다 | end가 1440이면 "00:00" + `isOvernightEnd`로 표현하거나(자정 넘김을 만들지 않는 원칙이면) 그 구간을 건너뛴다. 24:00 허용 검증은 가용성 전용 이름으로 분리(A2-024) | 확정(검증에서 하향 Important → Minor — 실패 시점은 시나리오 저장, 발생 조건이 좁음) |
| A2-009 | Minor | 정확성 | `src/domain/client/clientEditorForm.ts:80, 94-96` · `src/features/settings/components/client/ClientInlineEditor.tsx:43-52` · `src/server/routes/clients.ts:104-108` | `serviceLimits.활동지원`만 있고 `활동지원Voucher`가 없는 레거시 대상자 문서는 다른 필드만 고쳐 저장해도 활동지원 한도가 지워진다(폼은 재원 합계 > 0일 때만 넣고 서버는 맵을 통째로 교체). 재원이 모두 0이면 한도 키 없이 `{복지부: 0}`만 남아 다른 서비스의 0 한도와도 다르다 | 재원 입력이 모두 비고 previous에 재원 필드가 없으며 기존 활동지원 한도가 있으면 유지하거나 "재원별 시간을 입력하세요"로 막는다. 운영 데이터 점검 쿼리와 레거시 케이스 테스트 | 확정(검증에서 하향 Important → Minor — 현행 UI는 두 필드를 함께 쓰고, 그런 문서가 있다는 근거를 찾지 못함) |
| A2-010 | Minor | 모듈화·정확성 | `src/domain/voucher/voucherUsage.ts:57-74, 90-101, 129-144` · `voucher/voucherAutoFill.ts:118-132` · `client/clientMonthSummary.ts:101-107, 141-176` · `client/clientLimits.ts:51-56` | 장기요양 금액식(`Math.round(lookupUnitPrice × ltcVisitSurchargeFactor)`)이 4곳, 활동지원 유효 한도식(확장형 차감 + 이월 + 명절 추가)이 2곳에 복제돼 있다. 이를 위한 `getActivitySupportHolidayBonus`는 운영 코드가 쓰지 않는다. 지금 결과는 같다 | voucherPricing에 `ltcAmountOf(...)`, clientLimits에 `computeActivityLimitParts(...)`를 하나씩 두고 소비처가 쓰게 한다. 미사용 헬퍼는 지우거나 통합 | 확정(검증에서 하향 Important → Minor — "이미 갈라진 흔적"(`isPublicHolidaySession`)은 장기요양에서 결과 차이가 없음) |
| A2-011 | Minor | 테스트 | `src/domain/voucher/voucherUsage.ts` · `voucher/voucherPricing.ts` · `client/clientLimitFields.ts`(테스트 파일 없음) | 금액·한도의 핵심 `computeVouchers`·`costInVoucher`·`ltcScheduleAmount`·`lookupUnitPrice`에 직접 단위 테스트가 없다(직접 참조는 patternBudgetPlan.test 하나, 나머지는 간접 실행). 확장형 차감·명절 추가·방문요양 공휴일 1.5배·단가 구간 경계·공통/등급 우선순위·pairSupport가 비어 있다 | voucherUsage.test(분기별 표)와 voucherPricing.test(경계·우선순위)를 추가하고, 폼 → clientMutation → clientMonthSummary 계약 테스트를 둔다 | 확정(검증에서 하향 Important → Minor — 간접 테스트가 있고 "결함이 모두 여기서 나왔다"는 과장) |
| A2-012 | Minor | 정확성·테스트 | `src/domain/access/permissions.ts:206-211` · `access/roles.ts:70` | `getValidationClientScope`가 coach 역할이 있으면 staff를 겸해도 `[]`를 돌려준다. staff+coach 겸직의 CSV 일괄 등록·패턴 적용·복사 미리보기가 기존 근무를 읽지 못해 "충돌 없음"으로 계획하고 서버가 건별 409를 낸다. roles.ts의 `isCoachOnlyUser`가 있는데 쓰지 않는다 | `if (isCoachOnlyUser(user)) return [];`로 바꾸고 staff+coach·coach+worker·staff+worker 테스트를 추가. `getDefaultClientScope`도 같은 패턴을 점검 | 확정(검증에서 하향 Important → Minor — 근무 편집은 admin·staff뿐이라 staff+coach만 해당, 서버가 최종 판정) · 소비처는 A5 |
| A2-013 | Minor | 정확성 | `src/domain/scenario/scenarioDiff.ts:16-27` · `scenario/scenarioPromote.ts:86-94` | 시나리오 diff의 자연 키에 note가 없어 메모만 고친 근무는 "유지"로 잡혀 반영 때 버려진다. 같은 모듈의 지문은 note를 내용으로 본다. 금액·시간 계산과는 무관하다 | 자연 키에 note를 넣거나 "메모만 변경" 범주를 두고, 키와 지문이 같은 필드 집합을 보도록 한 정의로 묶는다. 메모 단독 변경 회귀 테스트 | 확정(검증에서 하향 Important → Minor — 영향이 메모에 한정, 반영 화면은 쓰기 0건을 계산하므로 "성공 안내"는 추정) |
| A2-014 | Minor | 정확성·테스트 | `src/domain/access/permissions.ts:123-139` ← `src/features/calendar/components/useCalendarViewModel.ts:86-89, 117-124` | 순수 지원인력의 할일 필터 `isTimeOverlap`이 날짜를 받지 않고 HH:MM 문자열만 비교한다. 근무가 없는 날의 할일이 보이고, 22:00~06:00 같은 자정 넘김 근무 중의 할일은 숨는다. 테스트 파일이 없다 | 인자를 (근무 목록, 할일)로 바꿔 같은 날짜(자정 넘김 포함)의 근무만 분 단위로 비교한다. 일반·야간·무시간 할일 테스트 | 확정(검증에서 하향 Important → Minor — 담당 대상자 범위 안의 열람 필터라 권한 확대·데이터 손상 없음) |
| A2-015 | Minor | 정확성 | `src/domain/schedule/autoRosterConstraints.ts:56-67` · `schedule/aiRosterAdjustment.ts:66, 123-129` · `src/domain/voucher/patternApply.ts:95` | AI 조정이 기존 2인 동시 지원 근무를 연장·시간 변경하려 하면 `toTimeSlot`이 표시를 싣지 않아 짝과 겹친다고 보고 "대상자의 다른 근무와 시간이 겹칩니다."로 건너뛴다. 인력 축 보강 필터로 학습 판정 함수 `isScheduleLearningSource`를 빌려 쓴다(실제 누락은 없음) | 대상 근무의 pairSupport를 슬롯에 싣는 옵션을 두거나 "2인 동시 지원 근무는 직접 조정" 사유로 건너뛴다. toTimeSlot은 patternApply와 한 벌로 | 확정 · 거부 방향이라 안전하나 사유 문구가 오도 |
| A2-016 | Minor | 정확성·주석·테스트 | `src/domain/schedule/monthlyAttribution.ts:59-62, 76-81` | `splitHoursByMonth`의 주석·테스트 제목은 "두 구간의 합이 항상 원본과 같다(뒤는 잔여)"인데 코드는 뒤 구간도 소수 둘째 자리로 반올림한다. 돌봄코치 3/31 21:10~익07:00 → 2.55 + 6.28 = 8.83(원본 8.8333). 1,800개 조합 최대 오차 0.0033h. 가산 쪽 `splitBonusHoursByMonth`는 잔여 방식이라 정확하다 | `secondHours = hours - firstHours`로 바꾸거나 주석·테스트를 "0.01h 반올림"으로 고친다. 비격자 값의 합 보존 테스트 | 확정 · 금액·한도 영향은 실질 없음 |
| A2-017 | Minor | 정확성 | `src/domain/schedule/autoRosterPlan.ts:263-265` · `schedule/autoRosterCandidates.ts:206-209` · `src/features/calendar/components/AutoRosterPanel.tsx:155` | 자동 생성은 말일 시작 야간 후보의 다음 달 1일 근무 불가를 확인하지 않는다(패널이 선택한 달의 가용성 문서만 넘김). AI 조정은 같은 상황을 "확인하지 못한 다음 달 시간은 제안하지 않는다"로 건너뛰어 두 경로의 정책이 다르다 | 말일 야간 후보를 정보 없음 사유로 건너뛰거나 다음 달 가용성까지 읽는다. 최소한 주석을 현실에 맞춘다 | 추정 |
| A2-018 | Minor | 정확성 | `src/domain/schedule/workCalculation.ts:132-135, 171-186` | 활동지원·자부담의 30분 격자 반올림이 자정으로 나뉜 세그먼트마다 따로 적용돼 자정을 걸친 짧은 근무의 가산이 커질 수 있다. 일요일 23:45~익00:15(raw 30분) → 실근무 30분·가산 30분(100%). 이 정책이 의도인지 문서에 없다 | 정책을 확인해 의도면 주석·테스트로 못 박고, 아니면 가산 기준시간을 합산한 뒤 한 번만 반올림한다(저장값이라 마이그레이션 필요) | 추정 · 업무 확인 |
| A2-019 | Minor | 정확성 | `src/domain/schedule/autoRosterPlan.ts:310-311` · `schedule/aiRosterAdjustment.ts:136-137` | 단가표가 없는 장기요양은 자동 생성에서 비용 0으로 간주돼 예산 검사를 받지 않는다(2안은 시간대마다 후보를 만들어 월 금액을 넘겨 채울 수 있음). AI 조정은 같은 상황을 건너뛴다 | 자동 생성도 "장기요양 단가 없음" 사유로 건너뛰거나 화면이 경고한다(A2-033과 함께) | 추정 |
| A2-020 | Minor | 정확성 | `src/domain/schedule/autoRosterPlan.ts:238-250` | 후보 정렬 비교 함수가 추이성을 어긴다. 예산이 둘 다 있을 때만 소멸 우선순위를, 아니면 시작 시각을 비교해 A < B < C < A 순환이 생긴다. 같은 입력에는 같은 결과라 결정성은 지키지만 결과가 정렬 구현에 좌우된다 | 정렬 키를 (날짜, 근거, 예산 유무·소멸 순위, 시작 시각) 튜플로 만든다 | 확정 |
| A2-021 | Minor | 정확성·테스트 | `src/domain/schedule/scheduleFormValidation.ts:33` | 폼 검증이 "익일 종료" 체크 + 시작 < 종료(09:00~18:00)와 빈 시작 시각을 잡지 못해 서버에서 늦게 거부된다. 테스트는 "익일 종료 허용"만 있다 | overnight이면 start > end를 요구하고 빈 시각을 검사한다(`isConsistentTimeRange` 재사용) | 확정 |
| A2-022 | Minor | 정확성·보안 | `src/domain/schedule/scheduleExport.ts:18-20, 47-48` | 근무 CSV 내보내기가 시간·가산을 반올림 없이(예: 1.3333333333333333) 내보내고, 자체 `quote()`가 `= + - @`로 시작하는 메모·이름을 무력화하지 않는다. 메모 작성자는 staff·admin이라 공격면은 좁다 | 시간·가산은 소수 2자리로, 수식 문자로 시작하는 문자열 셀은 앞에 `'`를 붙인다(A2-043과 같은 규칙을 공용으로) | 확정 |
| A2-023 | Minor | 보안·정확성 | `src/domain/schedule/scheduleMutation.ts:64-66` | `isValidFirestoreDocumentId`가 "."·".."·1,500바이트 초과를 거르지 않아 `doc(id)`에서 예외가 나 400이 아니라 500이 될 수 있다 | "."·".."·UTF-8 1,500바이트 초과를 거부하고 테스트 추가 | 추정(실제 호출은 하지 않음) · 서버 응답은 A3 |
| A2-024 | Minor | 모듈화·청소 | `src/domain/schedule/availability.ts:28, 34` · `schedule/scheduleMutation.ts:44, 51, 136` · `schedule/rosterInstruction.ts:2` · `schedule/overlap.ts:17` · `schedule/monthlyAttribution.ts:34-47` · `schedule/autoRosterConstraints.ts:56, 208` · `schedule/aiRosterAdjustment.ts:127` · `schedule/workCalculation.ts:380` · `schedule/clientMonthSignal.ts:24` | schedule 안의 같은 규칙·계산 중복: ① `isValidTimeString`·`isValidDateString`이 이름만 같고 의미가 다른 두 벌(24:00 허용·형식만 vs 00~23시·달력 유효성) ② `toMinutes` 3벌·`nextDayStr`·요일 계산 2벌 ③ `toTimeSlot` 2벌 ④ 돌봄코치 연간 기본 240h가 상수 없이 코드 리터럴 6곳(domain 3·features 3) ⑤ 주 52시간 기본값 2벌 ⑥ 가산 캡 우선순위가 `"자부담"` 문자열 비교 ⑦ `signalMonthKeys`와 서버 게이트(reportCache.ts:336)가 주석으로만 맞춰짐 | 시각·날짜 검증을 한 모듈로 모으고 24:00 허용은 가용성 전용 이름으로, 240h는 `DEFAULT_CARE_COACH_ANNUAL_LIMIT_HOURS` 하나로. toMinutes·shiftDate·toTimeSlot은 timeMath·dateHelpers로. signalMonthKeys는 서버와 공유하거나 패리티 테스트 | 확정 · B1 · ④는 A2-039 ③, ⑤는 A2-052와 겹침 |
| A2-025 | Minor | 모듈화 | `src/domain/schedule/aiRosterAdjustment.ts:55-158` · `schedule/autoRosterPlan.ts:16-38` · `schedule/autoRosterConstraints.ts:26` | `buildAiRosterAdjustmentPlan`이 약 100줄·분기 14개의 단일 함수이고 비-null 단언이 여러 곳이며, 지시 × 날짜마다 바우처·시나리오를 전체 재계산한다. 헤더 경로 주석이 없다. schedule/autoRoster* → voucher·scenario·coach(`weekKey`), voucher → schedule로 디렉터리 수준 양방향 의존이 있다(파일 순환은 0) | 지시 해석 → 후보 검증 → 바우처 재검사 → 결과 기록 단계 함수로 나누고, 자동 생성·AI 조정 오케스트레이션은 voucher 위 계층(예: domain/roster)으로, `weekKey`는 shared/dateHelpers로 옮긴다 | 확정 · B1 |
| A2-026 | Minor | 청소 | `src/domain/schedule/autoRosterCandidates.ts:28, 211-214` · `schedule/autoRosterTypes.ts:104-105` · `schedule/todoFilters.ts:14-30` · `schedule/overlap.ts:199-202` | schedule의 미사용·잉여 코드: `daysBetween`+`DAY_MS`(호출 0), `AutoRosterOptions.now`(읽는 곳 없음), `filterTodosForCalendarDate`(테스트만), overlap.ts:200의 결과가 같은 두 분기, 파일 밖 사용처가 없는 export 여럿(`isPairSupportPair`·`crossesMonthBoundary`·`medianMinutes` 등) | 앞의 셋은 지우고, overlap 조건은 지워 주석으로 남기고, 테스트 전용 export는 사유를 적거나 내부로 낮춘다 | 확정 |
| A2-027 | Minor | 주석·문서 | `src/domain/schedule/autoRosterCandidates.ts:206` · `schedule/autoRosterPlan.ts:13-15` · `schedule/sessionLength.ts:19-21` · `src/domain/shared/apiErrorStatus.ts:5` · `schedule/workCalculation.ts:101` | 실제 동작과 다른 주석: `isWithinMonth`의 "자정 넘김 후보가 월 경계를 넘지 않게 한다"는 거짓(시작일만 봄), autoRosterPlan 헤더·구동흐름도의 "소멸분 먼저"는 같은 날짜·같은 근거 안의 동점 처리일 뿐, sessionLength `MIN_SAMPLES` 주석이 자기 모순, apiErrorStatus.ts:5가 옛 경로 `utils/scheduleMutation`을 가리킨다. `BREAK_SERVICES`·`HALF_HOUR_ROUNDING_SERVICES`는 A1-012 재확인 | 주석을 실제 동작에 맞춘다. "소멸분 먼저"는 정렬을 바꾸면 월초에 몰리므로(헤더가 경계한 부작용) 주석을 고치는 쪽이 안전 | 확정 · B3 |
| A2-028 | Minor | 테스트 | `src/domain/schedule/*.test.ts` · `tests/integration/schedules.route.test.ts:606-607` | schedule 핵심 분기의 테스트 공백: 자동 생성의 근무자 축 일일 한도, 24:00 구간·말일 야간, 일괄 수정 + 2인 지원, 재배분 보조 함수 5종(단위 테스트 0, 에뮬레이터 통합 테스트에만 의존), 자부담 선저장 → 활동지원 추가의 형제 감소 단언, 윤년·비격자 합 보존, AI 조정의 건너뜀 분기(§4) | A2-005·A2-007·A2-008의 재현 절차를 테스트로 옮기는 것부터 | 확정 |
| A2-029 | Minor | 정확성·주석 | `src/domain/client/clientMonthSummary.ts:178-185` · `client/carryover.ts:38` | "다음달 이월 예상"은 다음 달이 이월 시작월이면 실제 이월(초기값 시드)과 다른데 주석은 "다음달 실제 이월과 일치"라고 한다. 시작월 6·초기값 30이면 5월 화면 예상 490, 6월 실제 30. 시작 연도 미설정 레거시 문서는 매년 생긴다 | `nextCarryover`를 `calcActiveSupportCarryover(client, …, month + 1)`에 맡기거나 시작월 분기를 함께 적용하고, 주석 정정과 테스트 | 확정 |
| A2-030 | Minor | 정확성·테스트 | `src/domain/client/clientMonthSummary.ts:233-241` · `client/clientMonthSummary.test.ts:118-133` | 대상자 카드의 totalUsed·totalBonus·totalCount가 시니어 공휴일 자동 카운트 행까지 합산해 서비스 행 합과 어긋나고, 테스트가 이 값을 "기존 불일치"로 고정하고 있다 | 합계에도 같은 제외 규칙(`isCountedSchedule` 한 함수)을 쓰고 테스트 기대값을 고친다 | 확정 |
| A2-031 | Minor | 정확성 | `src/domain/voucher/voucherAutoFill.ts:148-151, 309-312` · `voucher/patternBudgetPlan.ts:199-208` | 바우처 제안·재배치 후보·패턴 예산 미리보기가 `calcWork`에 `splitBonusAtMidnight`를 넘기지 않아 자정 분할 정산 대상자의 가산을 과소 추정한다(토 10:00~일 07:00 활동지원 4h vs 4.5h). 그날 가산만큼 월 배정을 넘겨 채울 수 있다 | `client.splitBonusAtMidnight`를 전달하고 분할 대상자 테스트 추가 | 확정 |
| A2-032 | Minor | 정확성·테스트 | `src/domain/voucher/voucherPricing.ts:24-33` · `src/server/routes/schedules/worker-summary.ts:85-91` | 단가 조회가 "등급 일치 또는 공통" 중 먼저 나온 행을 써서, 같은 구간에 공통·등급별 단가가 함께 있으면 배열 순서가 금액을 정한다(공통 1,000원이 앞이면 3등급 조회도 1,000원). 서버는 service·minMinutes로만 정렬해 그 안의 순서는 Firestore 문서 순서다 | 정확히 일치하는 등급을 공통보다 우선(2단계 조회)하고, 단가표 가져오기에서 같은 구간 중복을 막는다. 경계·우선순위 테스트 | 확정 · 실제 단가표 등록 형태는 미확인 |
| A2-033 | Minor | 정확성 | `src/domain/voucher/voucherUsage.ts:103-113` · `voucher/voucherPricing.ts:24-33` · `client/clientMonthSummary.ts:101-107` | 단가 미매칭·단가표 없음이면 장기요양 사용액이 0원으로 조용히 합산돼 잔여가 부푼다. 알리는 곳은 지원인력 월 요약의 `missingUnitPrice`뿐이라, 새해 단가를 등록하지 않으면 현황 표가 "사용 0원"으로 보인다 | computeVouchers·clientMonthSummary 결과에도 `missingUnitPrice`(또는 미가격 건수)를 싣고 현황·제안 화면이 경고한다 | 확정 · A2-019와 관련 |
| A2-034 | Minor | 정확성 | `src/domain/payroll/selfPay.ts:148-157, 184-209` · `payroll/payrollCsv.ts:28-43` · `payroll/payroll.ts:77-79, 110-127` · `payroll/rateSheet.ts:20-27` | 금액 반올림 단위가 화면마다 달라(대상자 합계 뒤 반올림 vs 근무마다 반올림) 시급 10,001원·0.5h 2건에서 자부담 CSV 요약/지급/합계가 10,001/10,002/10,001로 갈린다. 급여는 근무마다 시간을 소수 2자리로 먼저 반올림해 돌봄코치 20분 × 30건이 10.58h(정확값 10.667h)가 된다 | 분 단위 정수로 집계하고 시간 환산·원 반올림은 마지막에 한 번만 한다. 지원인력·상세 금액을 대상자 합계와 같은 기준으로 | 확정 · 홀수 시급·비정형 분에서만 |
| A2-035 | Minor | 정확성 | `src/domain/payroll/coachPayroll.ts:195-198, 213` | 주거코치 급여의 원 단위 반올림·올림이 부동소수 연산이라 경계에서 1원 오차가 난다. 시급 9,000~20,000 × 1~1,440분 전수 중 24,227건(예: 9,015원·22분 → 3,305 vs 3,306), 연차수당 소정 7.7h·10,250원·3일 → 236,776 vs 236,775. 현재 테스트의 7h·7.5h·8h와 30분 배수 근무는 영향 없음 | 분 × 시급 ÷ 60을 정수 비율 반올림으로 바꾸고 소정시간을 분 단위로 보관한다. 경계값 테스트 | 확정 |
| A2-036 | Minor | 정확성·테스트 | `src/domain/client/clientEditorForm.ts:56-67, 80, 119-120, 170` | 편집 폼 검증이 서버보다 느슨하다. "Infinity"·"1e999"가 통과해 서버가 필드 안내 없는 `invalid-client-input`으로 거부하고, 재원 합계에 부동소수 잡음(0.1 + 0.2 → 0.30000000000000004)이 붙는다 | `Number.isFinite` 검사와 재원 합계 소수 2자리 반올림을 넣고 활동지원 0시간 규칙을 명시·테스트 | 확정 |
| A2-037 | Minor | 정확성·테스트 | `src/domain/payroll/rateTableImport.ts:21, 38-47` | 단가표 가져오기가 음수 시작 분과 겹치는·비어 있는 구간을 통과시키고, 열 5개 미만 행은 오류 없이 버린다. 테스트는 1건이다 | minMinutes ≥ 0, 구간 겹침·공백 검사, 열 부족 행 오류 보고와 테스트 | 확정 |
| A2-038 | Minor | 정확성 | `src/features/calendar/components/PatternApplyPanel.tsx:238-243, 335` · `CalendarBulkPanels.tsx:108` · `VoucherAutoFillPanel.tsx:84-90` | domain 함수를 쓰는 화면의 방어가 다르다. 패턴 적용 패널은 이월 이력 로드 실패(`historicalLoadFailed`)에도 적용을 막지 않고(바우처 제안·자동 생성은 막음), 바우처 제안 패널은 검증 조회 대신 화면 근무로 인력 겹침을 판정한다 | 세 패널이 같은 가드(로드 실패 시 적용 불가, 검증 조회 사용)를 공용 훅으로 쓴다 | 추정 · A5에서 확인 |
| A2-039 | Minor | 모듈화·청소 | `src/domain/payroll/payroll.ts:81-93` · `payroll/coachPayroll.ts:47-64` · `voucher/patternBudgetPlan.ts:227` · `voucher/voucherAutoFill.ts:44, 106-116` · `payroll/selfPay.ts:10` · `voucher/voucherUsage.ts:26` | voucher·payroll·client의 중복 구현: ① 급여 가산 `premiumMinutes`가 calcWork의 가산을 따로 구현하고 능력표 bonus·sundayFactor를 보지 않는다(무작위 14,747건 일치) ② coachPayroll이 timeMath의 toMinutes·겹침·야간 구간을 다시 정의 ③ 돌봄코치 연간 기본 240h와 연간 사용량 함수가 2벌 ④ `datesForDayOfWeek`·`getDatesForDayOfWeek` ⑤ `SELF_PAY_SERVICE` 3곳 ⑥ `VoucherKind`·`VoucherKindName` ⑦ `ROUNDING_EPSILON` 3곳·round2류 5곳 | payroll이 능력표 규칙을 읽고 coachPayroll이 timeMath를 쓰게 한다. 기본 한도·연간 사용량·상수·유니온을 각각 한 곳으로. 합치기 전까지 두 가산 경로를 비교하는 속성 테스트 | 확정 · B1 · ③은 A2-024 ④와 같음 |
| A2-040 | Minor | 모듈화 | `src/domain/voucher/voucherAutoFill.ts:164-276, 182` · `voucher/patternBudgetPlan.ts:161-284` · `client/clientEditorForm.ts:69-191` | `buildVoucherFillPlan`(약 112줄)·`buildPatternBudgetPlan`(약 124줄)·`buildClientEditorUpdate`(약 122줄)가 단계를 섞은 긴 함수다. voucherAutoFill.ts:182는 `new Date().toISOString()`을 직접 불러 domain 순수성 원칙에 어긋난다(서버가 덮어써 동작 영향은 없음) | 단계 함수로 나누고 now를 입력으로 받거나 메타 없는 객체를 반환한다. 폼 검증은 필드군별로 | 확정 · B1·B2 |
| A2-041 | Minor | 청소·주석 | `src/domain/voucher/patternApply.ts:148-171` · `voucher/patternDeviation.ts:5, 86-95` · `client/clientLimits.ts:47-56` · `voucher/voucherUsage.ts:111` · `client/carryover.ts:70-71` · `client/clientMonthSummary.ts:178-180` | 호출처 없는 export(`buildPatternBatchPlan`·`isScheduleAdjusted`·`getActivitySupportHolidayBonus`)와 사실과 다른 주석(patternDeviation 머리 주석이 미사용 함수를 근거로 듦, computeLtcUsed의 항상 참인 조건, `calcCareCoachAnnualStats`의 "기본 240h"는 함수에 기본값이 없음, ⑥ "실제 이월과 일치") | 미사용 export를 지우거나 통합하고 주석을 고친다 | 확정 · B3 |
| A2-042 | Minor | 정확성 | `src/domain/shared/apiErrorStatus.ts:23-38` · `src/domain/schedule/scheduleErrorMessage.ts:7-24` · `src/domain/coach/coachAutoRoster.ts:107` | 주거코치 주 52시간 초과 `coach-weekly-hour-limit-exceeded`가 공용 매퍼에서 500으로 나가고 사용자 문구가 없어 화면에 원시 코드가 보인다. 공용 매퍼는 `pair-support-capacity-exceeded`도 500이다(/api/schedules는 별도 매퍼로 409) | CONFLICT_CODES나 "-exceeded" 접미 규칙에 넣고 한국어 문구를 추가한다. 업무 규칙 거부는 4xx로 정리 | 확정 · 라우트는 A3 |
| A2-043 | Minor | 보안 | `src/domain/shared/csv/core.ts:34-38` · `src/domain/payroll/payrollCsv.ts` · `payroll/selfPay.ts:224-303` | `csvCell`이 `= + - @`로 시작하는 값을 무해화하지 않아 급여·자부담 CSV에 실린 지원인력·대상자 이름·메모가 엑셀에서 수식으로 평가될 수 있다. 이름은 자가 가입(30자 이내, `=HYPERLINK(...)` 통과)으로 들어오고, 관리자 승인이 완화 요인이다 | 문자열 칸이 `= + - @`·탭·CR로 시작하면 `'`를 붙이고 숫자 칸은 예외로 둔다. 급여 CSV 회귀 테스트 | 확정 · B5 · voucher·payroll 묶음의 같은 발견을 합침 |
| A2-044 | Minor | 보안 | `src/domain/shared/csv/accounts.ts:87, 106-115` · `shared/csv/core.ts:49-56` | 계정 CSV 오류 행 content에 평문 비밀번호가 그대로 들어가 오류 리포트 다운로드에 복제되고, 템플릿에 알려진 비밀번호의 admin 샘플 행이 있다(첫 로그인 변경 강제가 완화 요인) | 오류 content의 비밀번호 열을 가리고, 템플릿 샘플은 worker만 두거나 검증에 걸리는 자리값으로 | 확정 · B5 |
| A2-045 | Minor | 정확성·테스트 | `src/domain/shared/csv/clients.ts:50-53` · `shared/csv/accounts.ts:67-72` | 대상자·계정 CSV가 파일 안 중복(같은 대상자 이름, 대소문자만 다른 아이디)을 잡지 못하고, 계정 CSV의 아이디·비밀번호·이름 길이 규칙이 가입(`signup.ts`)과 다르다. "이미 존재" 분기 테스트가 없다 | 파싱 중 Set으로 중복을 오류 처리(아이디는 대소문자 무시)하고 규칙 상수를 signup.ts에서 재사용, 테스트 추가 | 확정 · A2-001과 연결 |
| A2-046 | Minor | 정확성 | `src/domain/shared/csv/houseCoachRoster.ts:47-49, 81-86, 98` | 주거코치 근무표 CSV가 날짜 머리글을 앞 두 자리 숫자로만 읽어 "2026-10-01"·"2026-10-02"가 모두 20일이 되고, "공" 접두를 무조건 떼어 "공"으로 시작하는 프리셋 코드를 찾지 못하며, 같은 날짜 열·동명 코치를 막지 않는다 | 머리글을 엄격히 파싱하고 중복 일자를 오류로, 접두 제거는 원문 매칭에 실패한 뒤에만 | 확정 |
| A2-047 | Minor | 정확성·테스트 | `src/domain/shared/csv/patterns.ts:24-26, 104-105` · `shared/csv/schedules.ts:113-121` · `shared/csv/core.ts:64-124` | 패턴 CSV가 시각을 `\d{2}:\d{2}` 정규식으로만 봐 "9:00"은 오류, "99:99"·역순은 통과한다. 근무 CSV는 "야간근무=예"인데 종료 > 시작인 행을 통과시킨다. `parseCSV`는 단독 CR 줄바꿈과 닫히지 않은 따옴표를 오류 없이 삼킨다 | 근무 CSV의 시각 정규화를 패턴에도 쓰고 `isConsistentTimeRange`로 순서를 검증한다. parseCSV에 CR·따옴표 처리 추가 | 확정 |
| A2-048 | Minor | 정확성·테스트 | `src/domain/coach/coachAutoRoster.ts:138-149, 196-206` | 연차 자동배치의 입력 방어·보고 누락: 같은 코치·날짜 요청이 중복되면 마커가 2건, 이미 마커가 있는 날의 요청은 알리지 않고 무시, "전날 야간 근무자 회피"가 실제로는 전날 모든 근무자 회피다. 테스트는 해피패스 4건이다 | 요청을 코치·날짜로 중복 제거하고 건너뛴 요청을 사유와 함께 돌려준다. 우선순위 이름이나 조건을 실제와 맞춘다 | 확정 · 중복 요청은 현재 UI가 막음 |
| A2-049 | Minor | 정확성 | `src/domain/coach/houseCoachValidation.ts:85-91` | `breakMinutes`·`nightBreakMinutes` 검증이 정수·유한 여부를 보지 않아 0.37분 같은 소수가 통과한다(같은 파일의 educationMinutes는 isFinite·반올림) | `Number.isInteger` 조건을 더하거나 반올림한다. 경계 테스트 | 확정 |
| A2-050 | Minor | 보안·테스트 | `src/domain/audit/auditLog.ts:427-456` · `audit/auditLog.types.ts:252-262` · `src/server/routes/admin/users/[uid].ts:80-95` | 계정 변경 감사 로그가 대표 역할 하나와 결과 상태만 담아 겸직 역할 집합(roles)·팀(teams)·바뀐 필드가 남지 않는다(낮은 역할 추가, staff의 팀 변경이 보이지 않음). 빌더 19개 중 9개와 `auditLogExpireAt`이 무테스트다 | summary에 roles·teams(변경 전후)를 넣고 라우트가 changedFields를 넘긴다. 미테스트 빌더는 표 기반 테스트 하나로 | 확정 · A3·B5 |
| A2-051 | Minor | 정확성·청소 | `src/domain/service/serviceRegistry.ts:205-211` | `serviceRule`이 Object.prototype 키를 서비스로 오인해 `isKnownService("constructor")`·`"__proto__"`·`"toString"`이 true다. 능력 조회 함수는 안전하고 `isKnownService`는 운영 사용처가 없다 | `Object.hasOwn`으로 조회하고, 미사용이면 `isKnownService`를 지운다. 테스트 추가 | 확정 |
| A2-052 | Minor | 모듈화·청소 | `src/domain/coach/coachAutoRoster.ts:21, 64-77` · `src/domain/schedule/autoRosterPlan.ts:31, 53` · `schedule/autoRosterConstraints.ts:26` · `schedule/aiRosterAdjustment.ts:127` · `src/domain/shared/dateHelpers.ts` | 날짜·주간 유틸의 중복·오배치: `weekKey`가 coach에 있어 schedule이 coach를 import하고(coach도 schedule/overlap을 import — 디렉터리 양방향), `prevDate`는 `shiftDate(date, -1)`과 같으며, 주 52시간 상수가 3곳, "그 달 말일" 계산이 src 전체 10곳이다. weekKey·prevDate는 로컬 Date, shiftDate는 UTC로 방식도 둘이다 | weekKey·daysInMonth·prevDate를 shared/dateHelpers로 옮겨 문자열 기반 UTC로 통일하고 주 한도 상수를 하나로 | 확정 · B1 · A2-024 ⑤·A2-025와 겹침 |
| A2-053 | Minor | 청소·주석·문서 | `src/domain/access/permissions.ts:4-7, 55-61` · `access/roles.ts` · `src/domain/shared/holidayIndex.ts:52` · `src/domain/audit/auditLog.ts:43` | 비테스트 사용처가 0인 export(`canManageAccounts`·`canViewClient`·`canEditSchedule`·`isKnownService`·`buildHolidayIndexDates` — 재구축은 같은 맵을 인라인으로 다시 만든다), permissions.ts의 고아 JSDoc과 "admin/coach: 모든 클라이언트 조회" 거짓 주석, auditLog.ts "빌더 17개"(실제 19). 파생 문서 complete 판정이 리터럴·상수로 갈리고 상수가 holidayIndex.ts에 있다. CLAUDE.md "12개 디렉터리"는 A1-013 재확인 | 죽은 export를 테스트와 함께 지우고 주석을 고친다. `DERIVED_DOC_COMPLETE_FIELD`와 isComplete* 3종을 shared/derivedDoc.ts로 | 확정 · B3 |
| A2-054 | Info | 정확성·문서 | `src/domain/client/carryover.ts:62-63` · `client/clientMonthSummary.ts:181-185` · `src/domain/schedule/autoRosterPlan.ts:56-66` · `docs/schedule-auto-roster-plan-2026-08-31.md:64` | 복지부 이월은 그 달 활동지원 사용 전체를 복지부 배정에서만 깎는다(복지부 선소진). 계획 문서는 소진 순서를 "소멸분(서울시·지역구) 먼저"로 적는다. 복지부 100 + 서울시 50·2월 60h 사용이면 3월 이월이 140 vs 190이다. 코드 안에 두 모델이 있지는 않다(자동 생성도 같은 computeVouchers 잔여를 쓰고 isExpiring은 정렬·2안 진입에만 쓰임) | 업무 담당자에게 실제 차감 순서를 확인한다. 소멸분 먼저면 이월식을 바꾸고, 현행이면 문서·주석에 "현황 계산은 복지부 선소진"을 적는다 | 추정 · 검증에서 하향 Important → Info(코드로 판정할 수 없는 업무 확인 질문) |
| A2-055 | Info | 정확성 | `src/domain/schedule/overlap.ts:43-50` | `TimeSlot.date`가 선택이고, 없으면 자정 넘김을 무시한 같은 날 비교로 폴백한다. 프로덕션 호출처 20여 곳은 모두 date를 채우지만, 빠뜨린 새 호출처는 야간 겹침을 조용히 놓친다 | date를 필수로 올리고 폴백을 지우거나, 폴백이 쓰이면 개발 환경에서 경고한다 | 추정 |
| A2-056 | Info | 정확성 | `src/domain/schedule/timeMath.ts:17-20` · `schedule/monthlyAttribution.ts:34` | 시각 파서에 NaN 방어가 없어 `toMinutes("")`가 NaN이 되고 계산 전체로 퍼진다. 서버는 입력 검증을 먼저 거치지만 미리보기·일괄 계획은 호출처 검증에 의존한다 | 공용 파서 한 곳에서 형식 오류를 throw하거나 명시 처리하고 toMinutes를 한 벌로 | 추정 |
| A2-057 | Info | 보안 | `src/domain/voucher/workerMonthClientSummary.ts:52-56, 84-88` · `src/server/routes/schedules/worker-summary.ts:62-69` | 지원인력 월 요약의 범위 밖 대상자 익명 행에도 등급 환산 금액과 근무 id(shiftIds)가 실려, 시간 대비 금액으로 등급을 유추할 수 있다. 머리 주석의 목표는 "이름·id·등급 없이"이고 열람자는 admin·staff다 | 익명 행에서 amount를 빼거나(합계에만 포함) 정책을 주석·테스트로 고정한다 | 추정 · B5 |
| A2-058 | Info | 최적화·문서 | `src/domain/client/carryover.ts:47-60` · `voucher/voucherUsage.ts:147-192` · `client/clientMonthSummary.ts:99-126` | 참고 모음: ① computeVouchers가 대상자마다 이력을 다시 훑는다(대상자 130·이력 1만 건이면 약 1,400만 번 비교, 지금은 문제 없음) ② 복지부 배정에 변경 이력이 없어 설정을 바꾸면 과거 월 이월이 소급 재계산된다 ③ 돌봄코치는 연간 한도가 걸리면 limit − used ≠ remaining ④ 바우처 제안·패턴 적용은 주 52시간·근무 불가를 보지 않는다(CLAUDE.md 남은 과제 1) | 대상자별 이력을 한 번 묶어 넘기고, 소진 모델·이력 정책은 업무 결정 뒤 문서화 | 확정 |
| A2-059 | Info | 보안 | `src/domain/access/roles.ts:19-27` · `firestore.rules:21-23` | 레거시 역할 폴백이 domain과 rules에서 다르다. domain은 roles가 비었거나 전부 무효면 role로 폴백하고, rules는 roles 키가 있으면 그 값만 쓴다. `{role: "admin", roles: []}`는 서버 API에서는 admin, 직접 접근에서는 무권한이다. rules가 더 엄격해 권한 상승 경로는 아니고 계정 라우트는 이런 문서를 만들지 않는다 | 계정 쓰기 경로가 항상 normalizeRoles를 거치는지 확인하고, 두 폴백을 맞추거나 차이를 문서화 | 추정 · A3·B5 |
| A2-060 | Info | 정확성·청소 | `src/domain/access/permissions.ts:81-89` · `access/workerDirectory.ts:90-92, 108` · `src/domain/audit/auditLog.ts:353-380` | 작은 불일치: coach+worker의 `getAssignedClients`가 담당이 아니라 로드된 전체를 돌려준다. workerDirectory는 organizations를 요소 검사 없이 단언하고 role을 roles[0]로 쓴다(primaryRole과 다를 수 있음). 가용성·연차 부여 감사 로그의 resourceId에 근무자가 없다 | resourceId를 `${workerId}:${monthKey ?? 'weekly'}`로, organizations는 문자열만 걸러내고, coach+worker 분기를 분리 | 확정 |
| A2-061 | Info | 정확성 | `src/domain/availability/parseSchema.ts:148-165, 194` · `src/domain/shared/inQueryChunk.ts:11-15` · `src/domain/admin/dataReset.ts:82-88` | 방어선 참고: AI 해석에서 한쪽 시각만 온 "가능 시간"은 종일 불가로 바뀐다(사람 검토 전제라 보수적 방향). `blocks.slice(0, 62)`는 도달 불가. `chunkForInQuery(items, 0)`은 무한 루프다(호출처는 기본값만). 데이터 초기화가 monthlyRates를 지우지 않는데 보존 여부가 문서에 없다 | 한쪽 시각만 온 항목은 해석 실패로 표시하고, 청크 함수에 size < 1 가드를 넣고, monthlyRates 보존 여부를 명시 | 확정 |

### Important 근거·재현·영향

**A2-001 CSV 동명이인 무경고 매핑**
- 근거: `csv/schedules.ts:79-80`이 대상자·인력 목록을 이름 → 객체 Map으로 만들어 같은 이름은 뒤 항목이 앞 항목을 덮고, :102-105가 그 id를 오류 없이 쓴다.
  `houseCoachRoster.ts:98`의 `coachByName`도 같고, `patterns.ts:76-77`은 존재만 확인하며 id 해결은 호출처 몫이다. 이름 유일성을 강제하는 서버·domain 코드는 없다(grep, `clientName.ts` 포함).
- 재현: 대상자 {c1 김영희, c2 김영희}·인력 {w1 박철수, w2 박철수}로 "김영희/박철수" 행을 파싱 → valid[0]이 c2/w2, errors 0.
- 영향: 동명이인이 있으면 일괄 등록한 근무가 다른 대상자·근무자에게 들어가 급여·바우처 사용량이 조용히 오염된다. 새 대상자·근무자 기준으로 겹침이 없으면 서버도 통과시킨다. 실제 동명이인이 있는지는 운영 데이터에 달렸다.

**A2-002 확장형 차감이 이월에 반영되지 않음**
- 근거: `clientMonthSummary.ts:143-148`은 확장형 시간만큼 limitHours만 줄이고, ③(:160-163)·⑥(:181-185)과 `voucherUsage.computeActivityLimit`(:66-72)는 줄이지 않은 복지부 배정으로 이월을 계산한다.
  `carryover.ts`에는 확장형 개념이 없다. `docs/changelog.md:747`의 "복지부 이월 계산은 변경하지 않음"은 이유가 없는 미변경 기록이고, 확장형 + 이월 조합 테스트는 없다.
- 재현: 복지부 100h·확장형 20h·매달 60h 사용 → 3월 이월 80, 3월 유효 한도 160. 확장형을 반영하면 매달 잔여 20이 이월돼 3월 이월 40·한도 120이다(40h 차이, 매달 확장형 시간만큼 누적).
- 영향: 확장형 대상자의 현황 표 이월·유효 한도·다음달 예상이 부풀고, 이 잔여를 쓰는 자동 생성·패턴 예산·바우처 제안이 한도를 넘겨 채울 수 있다. 서울시·지역구가 섞인 대상자는 확장형이 어느 재원에서 빠지는지 업무 확인이 필요하다.

**A2-003 주거코치 연차 자동배치의 달 경계 주**
- 근거: `HouseCoachRosterPanel.tsx:61`이 `subscribeHouseCoachShiftsByMonth`로 받은 이번 달 근무만 계획에 넘긴다. 서버 `house-coach-shifts.ts:84-100`은 weekKey부터 6일 뒤까지 읽고 :199의 `assertCoachWeeklyHourLimit`가 `coach-weekly-hour-limit-exceeded`를 던진다.
  `CoachAutoRosterPanel.tsx:79-85`는 `deleteHouseCoachShiftsBatch`를 먼저 await한 뒤 마커·대체를 저장한다.
- 재현: 코치 b가 9/28~9/30과 10/1에 근무한 주에 10월 연차의 9h 대체를 계획 → 10월분만 주면 배정 1건, 주 전체를 주면 uncovered 1건(52시간 이내 코치 없음). 읽기 담당(9월 36h + 10/1 12h)과 검증자(16h × 4일) 두 구성에서 같은 결과였다.
- 영향: 달의 첫째·마지막 주에 연차를 쓰면 원래 근무는 지워지고 연차 마커·대체는 저장되지 않아 근무표에 빈칸이 생긴다. 복구 안내가 없고, 오류는 A2-042대로 500·원시 코드로 보인다.

**A2-004 시니어 회차 한도 편집값 미반영**
- 근거: `OTHER_SERVICES`에 시니어가 있어 폼의 한도가 `serviceLimits.시니어`로 저장되고(`clientEditorForm.ts:104-117`, `ClientLimitsEditor.tsx:172`), `clientMutation.ts:89`도 그 필드를 정수 검증한다.
  반면 `clientMonthSummary.ts:153-157`과 `ScheduleModal.tsx:224`는 `시니어SessionLimit ?? 20`을 읽는다. `시니어SessionLimit`을 쓰는 UI·CSV는 없고 서버 create 패스스루(`clients.ts:44`)와 허용 목록뿐이다.
- 재현: 폼에 시니어 15 입력 → updates = {serviceLimits: {시니어: 15}, …}, 시니어SessionLimit 없음 → `buildClientMonthSummaries`의 시니어 행 limitHours 20(평일 공휴일이 없는 달).
- 영향: 시니어 대상자의 회차 한도가 설정과 무관하게 20으로 표시·판정된다. 20 미만으로 낮춘 대상자는 잔여가 과대 표시되고 근무 창 경고도 20회에서만 뜬다. 하드 차단이 아니라 금액 손상은 없다.

**A2-005 자동 생성·AI 조정의 일일 한도가 근무자 축을 보지 않음**
- 근거: `autoRosterConstraints.ts:195-204`의 하드 한도·소프트 경고 합산은 `context.planned`만 본다(①겹침은 workerAxis와 planned를 합친다). 방문형의 합산 축은 `matchesDailyLimitScope`상 근무자다.
  `AutoRosterPanel.tsx:150-157`은 existingSchedules = 선택 대상자 근무, workerAxisShifts = 인력 축(담당 밖 대상자 포함)으로 나눠 넘기고, aiRosterAdjustment도 planned가 대상자 축이다. 서버는 근무자 축까지 읽어(`routes/schedules.ts:127-140`) 같은 함수로 `daily-limit-exceeded`를 던진다(:269-274).
- 재현: workerAxis에만 있는 같은 근무자·같은 날 시니어 2h(다른 대상자) + 후보 시니어 2h → `checkCandidate` ok = true. 같은 근무를 planned에 넣으면 daily-limit. 활동지원 10h(axis) + 4h 후보 → 소프트 경고 없음.
- 영향: 담당 밖 대상자를 함께 맡은 근무자에서 "제안은 통과했는데 시나리오 반영 때 409로 배치 전체 거부"가 생긴다. 파일 헤더의 "저장 경로와 같은 판정" 약속과 어긋난다.

**A2-006 바우처 제안의 2인 동시 지원 근무 처리**
- 근거: `voucherAutoFill.ts:244-246`의 overShifts 필터는 pairSupport를 보지 않아, 패턴에 없는 짝의 두 번째 근무가 "조정됨"으로 전환·재배치·삭제 후보가 된다(`buildAdjustmentChecker`도 짝을 거르지 않음).
  `VoucherAutoFillPanel.tsx:112-121`의 conversionWrites에 pairSupport가 없고, `isPairSupportPair`는 양쪽 모두 표시가 있어야 짝으로 본다.
- 재현: 활동지원 한도 5h, 6/2에 표시된 짝 2건 → selfPay 전략은 두 건 모두 자부담 전환, reallocate는 둘 다 방문요양, trim은 둘 다 삭제. `checkClientOverlap`에서 표시 없는 전환본 vs 표시된 짝 → 겹침, 자부담 + 표시 → 통과, 방문요양 + 표시 → 겹침(허용 밖).
- 영향: 2인 지원 대상자에서 초과 제안의 전환·재배치를 적용하면 배치 저장이 겹침 오류로 거부된다. 거부 방향이라 데이터 손상은 없다. 서버 거부는 계약과 overlap 함수로 확인했고 에뮬레이터 엔드투엔드는 돌리지 않았다.

**A2-007 일괄 수정이 2인 동시 지원 표시를 싣지 않음**
- 근거: `bulkSchedulePlan.ts`의 toSlot(:81-92)·applyChanges(:202-215)·items(:270-280)에 pairSupport가 없다. `overlap.ts:148-149`의 `isPairSupportPair`는 양쪽 모두 표시가 있어야 짝으로 보므로 표시가 빠진 슬롯은 짝과 겹친다.
  서버는 `item.pairSupport`가 없으면 표시 없이 문서를 쓴다(`routes/schedules.ts:320`, 통합 테스트 "표시를 빼고 다시 저장하면 문서에서 사라지고"). 호출처는 `BulkSchedulePanel.tsx:209`(데스크톱)다.
- 재현: 같은 대상자·같은 시간·다른 인력의 표시된 활동지원 2건에 메모만 바꾸는 일괄 수정 → items 0, skipped 2건 모두 conflict. 한 건만 골라도 conflict.
- 영향: 사회복지사가 한 주 근무를 일괄 수정하면 2인 동시 지원 근무만 "충돌 N건 건너뜀"으로 빠지고 이유를 알 수 없다. 짝이 없는 표시 근무는 다시 저장될 때 표시가 사라진다.
  CLAUDE.md의 "근무를 다시 저장하는 경로는 표시를 실어야 한다" 계약에 어긋나고, 그 목록에도 일괄 수정이 없다.

### 3.1 검증에서 하향된 후보

| ID | 읽기 판정 | 검증 판정 | 이유 |
| --- | --- | --- | --- |
| A2-008 | Important | Minor | 실패 시점은 반영이 아니라 시나리오 저장이다(`schedule-scenarios.ts:52-54`가 같은 00~23시 검증 → `invalid-scenario` 400). AI add/setTime은 `validateScheduleInput` 실패 때 건너뛰어 결함이 아니다. 구간 끝 24:00 + 구간 길이 = 1회 이용시간 + 패턴·이력 없는 대상자일 때만 생긴다 |
| A2-009 | Important | Minor | 현행 편집기는 두 필드를 함께 쓰고 CSV 대상자 가져오기는 serviceLimits를 쓰지 않는다. `활동지원Voucher`는 저장소 첫 커밋(424af21)부터 있었고, 레거시 문서가 실제로 있다는 근거를 찾지 못했다 |
| A2-010 | Important | Minor | 중복은 사실이다. 그러나 `isPublicHolidaySession`을 세팅하는 운영 코드가 없고 `clientMonthSummary.ts:93`도 시니어에만 적용해, 장기요양에서 두 경로의 결과가 같다. 지금 결과 불일치가 없는 유지보수 문제다 |
| A2-011 | Important | Minor | voucherAutoFill·clientMonthSummary·patternBudgetPlan 테스트가 핵심 함수를 간접 실행한다. A2-004·A2-009는 이 공백과 무관해 "결함이 모두 여기서 나왔다"는 과장이다. 다른 발견의 테스트 제안을 모은 메타 항목이다 |
| A2-012 | Important | Minor | 근무 편집 권한(`canEditScheduling`)은 admin·staff뿐이라 coach+worker는 이 경로에 해당하지 않고 staff+coach만 해당한다. 그 조합이 실제로 있다는 근거가 없고, 서버 트랜잭션이 최종 판정이라 결과는 미리보기 불일치와 409뿐이다 |
| A2-013 | Important | Minor | 결함은 실재하지만(`useScenarioEditor.ts:208`이 note를 스냅샷에 저장) 영향이 메모 필드에 한정되고 계산과 무관하다. 반영 화면은 쓰기 0건을 계산하므로 "성공으로 안내한다"는 추정이다 |
| A2-014 | Important | Minor | 실제 도달 경로(rules :152가 worker에게 담당 대상자 할일 읽기 허용)지만 열람 필터일 뿐 권한 확대·데이터 손상이 없다. 시간 없는 할일은 늘 보인다 |
| A2-054 | Important | Info | 코드 안에 두 소진 모델이 있지 않다. autoRosterPlan은 같은 computeVouchers 잔여를 받고 `isExpiring`(:58-66)은 정렬(:133)과 2안 진입(:450)에만 쓴다. 현장 차감 순서는 코드로 판단할 수 없어 업무 확인 질문으로 낮췄다 |

검증이 판정을 바꾼 확정 건: A2-002는 읽기 담당이 "추정"으로 냈으나 검증자가 복지부 단독 대상자에서는 누적 과대가 확정적이라고 판정했다. A2-006은 확정이지만 "trim은 일부만 반영된 상태를 남긴다"는 서술은 약하다(trim은 삭제만 해 거부되지 않는다).

### 3.2 기각·중복

- **기각: 0건.** Critical 후보도 0건이다. 세 읽기 담당 모두 Critical을 찾지 못했고, Critical 전용 검증은 대상이 없었다.
- **중복으로 합친 것 3건**
  - schedule 묶음의 "`lockedScheduleIds` 죽은 경로"(Minor) → **A1-008과 같은 사실**이라 새 ID를 주지 않았다.
    추가 근거: 값을 넣는 곳은 `autoRosterPlan.test.ts:101`뿐이고 `Schedule` 타입에 잠금 필드가 없다. AI 조정의 "확정된 근무" 분기는 테스트가 없다.
    자동 생성은 기존 근무를 수정·삭제하지 않으므로 잠금의 효과는 "locked" 사유를 한 줄 더 남기는 것뿐이다. A1-008의 제안(잠금 보류 명시 또는 삭제)에 그대로 쓴다.
  - schedule 묶음 Info "급여가 가산을 따로 구현(현재 일치)" → A2-039 ①에 합쳤다.
  - voucher·payroll 묶음 Minor "급여·자부담 CSV 수식 주입" → A2-043에 합쳤다(같은 `csvCell`).
- **겹치는 부분이 있어 서로 참조로 둔 것**: A2-022·A2-043(수식 주입, 서로 다른 함수), A2-024 ④·A2-039 ③(240h), A2-024 ⑤·A2-052(52시간 상수), A2-025·A2-052(`weekKey`), A2-019·A2-033(단가 없음).
  A2-027의 `BREAK_SERVICES`·`HALF_HOUR_ROUNDING_SERVICES`는 A1-012, A2-053의 "12개 디렉터리"는 A1-013의 재확인이다.

## 4. 테스트 공백

테스트는 제목만 봤으므로 "제목에 해당 케이스가 없다"는 판정이다. 본문을 연 곳은 §1에 적었다.

| 영역 | 비어 있는 분기 | 위험 |
| --- | --- | --- |
| 자동 생성 (`autoRosterPlan`·`autoRosterConstraints`) | 근무자 축(workerAxis) 시니어 하드 3h·소프트 12h 합산, "24:00" 종료 구간 후보, 말일 시작 야간 후보의 다음 달 가용성 | A2-005·A2-008·A2-017이 기존 테스트를 그대로 통과했다 |
| AI 조정 (`aiRosterAdjustment`) | 2인 동시 지원 근무 조정, 장기요양 단가 없음, 바우처 배정 없음, 잠금 분기, 인력 축 보강(axisById) | 건너뜀 사유·정책 차이(A2-015·A2-019)가 고정되지 않는다 |
| 일괄 수정 (`bulkSchedulePlan`) | 표시된 짝 근무의 일괄 수정(표시 보존, 허용 밖 서비스로 변경) | A2-007. A1-044와 같은 공백 |
| 가산 재배분 (`typeABonusAllocation`·`scheduleMutation`) | `typeAReallocationSet`·`typeASiblingDates`·`collectTypeAGroupKeys`·`collectTypeAWorkerIds`·`collectScheduleLockIds` 단위 테스트 0건, 자부담 선저장 → 활동지원 추가의 형제 bonusHours 감소 단언(`schedules.route.test.ts:606-607`) | 과거 버그 4건이 나온 저장 경로의 보조 함수가 에뮬레이터 통합 테스트에만 있어 `npm test`에서 돌지 않는다 |
| 월 귀속 (`monthlyAttribution`) | 윤년 2/29 → 3/1, 비격자 hours의 합 보존 | 테스트 제목("always sum")과 다른 값이 존재한다(A2-016) |
| 가용성 (`availability`) | 월 경계 야간의 다음 달 불가 블록, 비달력 날짜(2026-02-31) 거부 | A2-017 |
| 폼·내보내기 (`scheduleFormValidation`·`scheduleExport`) | 익일 종료 + 시작 < 종료, 빈 시각, 소수 자릿수, 수식 문자로 시작하는 값 | A2-021·A2-022 |
| 신호 (`clientMonthSignal`) | `signalMonthKeys`와 서버 게이트 `monthKeysFromDates`의 패리티 | 한쪽만 바뀌면 달력이 낡은 화면을 보인다 |
| 금액·단가 (`voucherUsage`·`voucherPricing`) | 직접 테스트 파일 없음 — 확장형 차감, 명절 추가, 방문요양 공휴일 1.5배, 구간 경계 [min, max), 공통/등급 우선순위, 돌봄코치 연간 바인딩, 재배치 대상 선택 | A2-011·A2-032 |
| 2인 동시 지원 × 돈 계산 | voucher·client·payroll 테스트에 pairSupport 0건 | A2-006 |
| 대상자 편집 → 현황 계약 (`clientEditorForm`·`clientMutation`·`clientMonthSummary`) | 시니어 한도 라운드트립, 레거시 문서(serviceLimits만) 저장, deleteFields가 `CLIENT_DELETE_FIELDS`·직원 허용 목록의 부분집합이라는 계약 | A2-004·A2-009. 과거 "이월 시작월을 지울 수 없던" 사고의 재발 방지 장치가 없다 |
| 이월 (`carryover`·`clientMonthSummary`) | 확장형 + 복지부 이월 조합, 이월 시작월 직전 달의 예상, 시니어 자동 행이 들어간 합계(지금은 오동작 값을 고정) | A2-002·A2-029·A2-030 |
| 바우처 제안 (`voucherAutoFill`) | 돌봄코치·장기요양 잔여 채우기, reallocate의 대상 선택, splitBonusAtMidnight 대상자, 단가 미등록 | A2-031·A2-033 |
| 급여 (`payrollCsv`·`selfPay`·`coachPayroll`·`rateTableImport`·`staffAttendance`) | 상세 합 vs 월급·지원인력 합 vs 대상자 합, 홀수 시급, 5분 단위·소수 소정시간, 단가표 음수·겹침·열 부족(테스트 1건), 근태 중복·연도 경계(테스트 2건) | A2-034·A2-035·A2-037 |
| 지원인력 월 요약 (`workerMonthClientSummary`) | 범위 밖 대상자의 금액 노출 정책, 익명 라벨 26개 초과 | A2-057 |
| 권한 (`permissions`) | 겸직(staff+coach·coach+worker·staff+worker) 검증 스코프, `isTimeOverlap` 테스트 파일 없음. 반대로 프로덕션 미사용 `canEditSchedule`·`canViewClient`에는 테스트가 있다 | A2-012·A2-014 |
| 감사 로그 (`auditLog`) | 빌더 19개 중 9개와 `auditLogExpireAt`, schedule 요약의 pairSupport 분기, 계정 roles·teams 기록 | A2-050 |
| 시나리오 (`scenarioDiff`·`scenarioPromote`) | 메모만 바뀐 스냅샷, 키와 지문이 같은 필드 집합을 보는지 | A2-013 |
| 주거코치 (`coachAutoRoster`·`houseCoachValidation`) | 달 경계 주, 중복 연차, 마커가 있는 날, 전날 야간, 공휴일, 52시간 경계값, breakMinutes 소수·1440·NaN, shiftCode 20자 | A2-003·A2-048·A2-049 |
| 오류 매핑 (`apiErrorStatus`) | `coach-weekly-hour-limit-exceeded`·`pair-support-capacity-exceeded`, "-exceeded" 접미 규칙 | A2-042 |
| CSV 파서 (`shared/csv`) | "이미 존재" 분기, 파일 안 중복, 동명이인, 계정 길이 상한, 패턴 CSV의 잘못된 시각·요일·서비스, 야간근무=예 + 종료 > 시작, 단독 CR·닫히지 않은 따옴표, 로스터 ISO 머리글·중복 열·"공" 접두 코드, csvCell 수식 문자 | A2-001·A2-043~A2-047. csv.test가 해피패스 위주다 |
| 그 밖 (`service`·`availability`·`team`·`shared`) | `isKnownService`의 프로토타입 키, parseSchema의 한쪽 시각·40건 상한, teamConfig 테스트 파일 없음, dateHelpers의 pad2·잘못된 입력·윤년 | A2-051·A2-061 |

## 5. A1 주장 대조 결과

`A1-주장목록.md` "## A2 domain" 절 18건의 결과 칸을 채웠다.

| 결과 | 건수 | 주장 |
| --- | ---: | --- |
| 일치 | 14 | C-001 ~ C-007, C-010 ~ C-012, C-014, C-016 ~ C-018 |
| 부분 일치 | 4 | C-008, C-009, C-013, C-015 |
| 불일치 | 0 | — |
| 확인 불가 | 0 | — |

- 세 묶음이 같은 주장을 서로 다른 범위에서 봤다. 한 묶음이 "범위 밖이라 확인 불가"로 둔 것은 그 파일을 읽은 묶음의 판정을 따랐다. 그래서 확인 불가가 0이다.
  C-017은 domain 범위만 확인했다(서버 저장·리포트 경로의 holidaySet 구성은 A3).
- **불일치: 없음.** 부분 일치 4건은 문서가 말한 규칙 자체는 맞고 덧붙인 설명 일부가 다르다.
  - C-008: 지문·학습 제외는 일치. 바우처 제안의 "조정됨" 판정은 짝 근무를 거르지 않는다 → A2-006
  - C-009: 2% 여유는 배정이 아니라 생성 시점 잔여의 2%. "소멸분 먼저"는 같은 날짜 안의 동점 처리일 뿐이다 → A2-027·A2-020
  - C-013: 연도 귀속은 일치. 서버와 화면이 같은 함수가 아니라 기반만 같은 래퍼 둘이고, 기본 240h가 리터럴 6곳이다 → A2-024·A2-039
  - C-015: 값(5.5h)은 일치. 급여는 calcWork를 재사용하지 않고 가산을 따로 구현한다(현재 결과 일치) → A2-039
- 일치 판정에 단서가 붙은 것: C-004(말일 야간 → A2-017), C-006(자동 생성의 일일 한도 축 → A2-005), C-007(일괄 수정·바우처 제안 전환 → A2-007·A2-006), C-011(소진 모델 → A2-054), C-012(⑥·시작월 → A2-002·A2-029).
- 주장 목록 밖에서 함께 확인한 A1 발견: A1-008(잠금 죽은 경로)·A1-012(낡은 상수명)·A1-013(디렉터리 수)은 코드로 다시 확인했고, A1-044(일괄 경로의 pairSupport 테스트 0건)는 A2-007의 결함으로 이어진다.

## 6. 평가 (domain 관점 예비)

| 관점 | 예비 점수 | 한 줄 |
| --- | ---: | --- |
| 기능·정확성 | 78 / 100 | 계산식은 규칙대로이고 무작위 대조에서 어긋남 0. 계산식 바깥의 계획·일괄·입력 경로에 Important 7건 |
| 설계 | 74 / 100 | 능력표 단일 정본·순수 함수·겹침 판정 단일화가 강점. 같은 규칙의 복제와 디렉터리 양방향 의존이 약점 |
| 테스트 | 68 / 100 | 소스와 거의 1:1이고 핵심 계산은 촘촘하나 Important 7건이 모두 기존 테스트를 통과했다 |

- 금액·시간 계산식 자체(가산 4h 캡 공유·30분 격자·휴게·자정 분할·월 귀속·가용성 "미설정 ≠ 불가"·기관 서비스 축·2인 동시 지원)는 CLAUDE.md 규칙대로 구현돼 있고 무작위 대조 두 종(9,805건·14,747건)에서 어긋남이 없었다. Critical은 없다.
- Important 7건은 계산식이 아니라 그 바깥에 있다. 계획·일괄 경로가 저장 경로와 다른 축·다른 필드를 보는 곳(A2-003·A2-005·A2-006·A2-007), 설정과 계산이 다른 필드를 읽는 곳(A2-004), 한도식의 조합(A2-002), 입력 해석(A2-001)이다.
  A2-005·A2-006·A2-007은 거부 방향이라 안전하게 실패하지만, A2-001·A2-002·A2-004는 조용히 틀린 값을 보이거나 저장하고 A2-003은 근무를 지운 채 남긴다.
- 설계는 능력표·순수 함수·overlap 정본이 강점이다. 반면 시각 검증 2벌, 240h 리터럴 6곳, 장기요양 금액식 4곳, 가산 계산 2벌처럼 같은 규칙이 여러 곳에 있고, schedule ↔ voucher ↔ coach가 디렉터리 수준에서 서로 import한다.
- 테스트는 72개 파일로 소스(85)와 거의 1:1이다. 능력표·가산 캡·겹침·이월·코치 급여는 촘촘하다. 그러나 돈 계산 핵심 함수의 직접 테스트, pairSupport 교차 케이스, CSV 오류 분기가 비어 있고, 오동작 값을 고정한 테스트도 1건 있다(A2-030).
- §2 영역 점수 18개의 단순 평균은 7.2 / 10이다. 최종 점수는 A8에서 다른 단계와 함께 정한다.

## 7. 다음 단계로 넘기는 것

**A3 server·rules**
- 서버가 domain 함수를 어떻게 쓰는지: `fetchSchedulesForMutationScope`의 일일 한도·겹침 읽기 축과 `routes/schedules.ts` 343행 이후 형제 재배분 구간(A2에서 읽지 않음). 자동 생성 제안과 서버 판정이 같은 축을 보는지(A2-005).
- 오류 매핑이 두 벌이다(`getScheduleMutationErrorStatus`와 공용 `apiErrorStatus`). 라우트별로 어느 쪽을 쓰는지와 4xx·5xx 정리(A2-042), `isValidFirestoreDocumentId`를 통과한 "."·".."의 실제 응답(A2-023).
- `house-coach-shifts`의 주 52시간 가드, 삭제와 저장을 한 요청으로 묶을 수 있는지(A2-003).
- `clients.ts`의 serviceLimits 맵 통째 교체와 시니어 한도 필드 허용 목록(A2-004·A2-009), `schedule-scenarios`의 시각 검증·note 보존(A2-008·A2-013),
  `worker-summary`의 익명 행 금액과 단가 정렬(A2-057·A2-032), `admin/users/[uid]`의 감사 로그 필드(A2-050), 계정 쓰기 경로의 `normalizeRoles`와 rules 폴백 차이(A2-059).
- 서버 저장·리포트 경로의 holidaySet 구성(C-017).

**A4 services**
- `holiday.service.ts`의 색인 폴백·재생성 요청 흐름(C-017에서 일부만 봤다).

**A5 calendar**
- `AutoRosterPanel`이 대상자 축·인력 축을 나눠 넘기는 방식과 선택한 달 가용성만 읽는 점(A2-005·A2-017).
- `BulkSchedulePanel`·`VoucherAutoFillPanel`의 pairSupport 전달(A2-006·A2-007), `PatternApplyPanel`의 로드 실패 가드와 `VoucherAutoFillPanel`의 검증 조회(A2-038).
- `useValidationClientScope` 소비처 전수(A2-012), `useCalendarViewModel` 할일 필터(A2-014), `ScheduleModal`의 시니어 한도(A2-004), `ScenarioComparePanel`·`useScenarioActions`가 메모 변경을 보이는지(A2-013),
  CSV 가져오기 화면의 동명이인 방어(A2-001), `useCalendarDrag`·`MonthCopyPanel`의 240h 리터럴(A2-024).

**A6 화면**
- `HouseCoachRosterPanel`·`CoachAutoRosterPanel`의 입력 범위·적용 순서(A2-003)와 `HouseCoachModal` 오류 문구(A2-042).
- `ClientInlineEditor`·`ClientLimitsEditor`의 시니어·활동지원 한도 입력(A2-004·A2-009), 계정·대상자 CSV 가져오기 화면(A2-044·A2-045).

**A7 scripts·tests·CI**
- 계획 §5의 "`scripts/migrate-*.js` 미러가 원본 계산과 어긋났는지"는 A2에서 하지 못했다. domain/schedule(특히 `workCalculation`·`typeABonusAllocation`)과 대조한다.
- 가산 재배분 보조 함수가 에뮬레이터 통합 테스트에만 있어 `npm test`에서 돌지 않는다(§4). §3의 재현 절차는 회귀 테스트 후보다.

**B1·B3·B5**
- B1 모듈화: 규칙 복제(A2-010·A2-024·A2-039·A2-052), 디렉터리 양방향 의존과 긴 함수(A2-025·A2-040).
- B3 주석: A2-016·A2-027·A2-041·A2-053.
- B5 보안: CSV 수식(A2-022·A2-043), 계정 CSV 평문 비밀번호(A2-044), 감사 로그(A2-050), 익명 행 금액(A2-057), 역할 폴백(A2-059).

**사람(업무 담당자·운영자)에게 확인할 것**
- 업무 규칙: 확장형 차감과 복지부 이월(A2-002), 재원 소진 순서(A2-054), 자정을 걸친 근무의 30분 격자 반올림 단위(A2-018).
- 운영 데이터: 대상자·인력 동명이인 수(A2-001), `serviceLimits.활동지원`만 있는 레거시 대상자 문서 수(A2-009), `시니어SessionLimit`이 설정된 문서 수(A2-004).

**문서 반영(수정 단계에서)**
- CLAUDE.md "근무를 다시 저장하는 경로는 표시를 실어야 한다" 목록에 일괄 수정·바우처 제안 전환을 추가한다(A2-006·A2-007).
- A1-008의 제안에 §3.2의 추가 근거를 붙인다.
