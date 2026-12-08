# 일정 도메인 명세

- 버전: 1.11.1
- 코드: `src/domain/schedule`, `src/server/routes/schedules.ts`, `src/server/routes/schedules/check.ts`, `src/server/schedules/{scheduleSaveReads,scheduleDeleteReads,scheduleWriteAssembly,scheduleTransaction,scheduleRequestGuards,scheduleCacheBumps,clientMonthWriteThrough}.ts`, `src/services/schedule.service.ts`
- 소유 데이터: `schedules`, `scheduleMutationLocks`, `scheduleMutationRateLimits`

서버가 입력 시간·overnight 불변식, 대상자/지원인력 배정, 동일 인력·대상자 겹침, 서비스별 일일 한도,
돌봄코치 연간 한도와 활동지원·자부담 가산 배분을 최종 판정한다. 항목마다 하는 판정은 `scheduleWriteCheck.ts` 하나다(1.3.0). 야간 근무는 자정 기준으로 월·연도에
분할 귀속하며, 보고서 소스 버전은 원본 쓰기와 같은 트랜잭션에서 증가한다.

클라이언트 계산은 빠른 피드백용이며 권한·한도의 신뢰 경계가 아니다. 저장 전 검증 조회는 달력 필터가
아니라 **권한 스코프**(`getValidationClientScope`)를 건다 — Firestore가 목록 쿼리에서 한 문서라도
규칙에 걸리면 쿼리 전체를 거부하기 때문이다. 그래서 사회복지사는 근무자 축을 읽지 못해 볼 수 있는 대상자 전원을 읽어야 했고,
1.9.0(3-4 3-b · 계획 5.3)부터 사회복지사의 근무 창·끌기는 **서버 사전 판정**(POST /api/schedules/check — 저장과 같은 읽기·판정을
읽기 전용으로)을 받는다. 최종 판정은 그대로 저장 트랜잭션이다.

## 구성 (1.2.0에서 분해)

| 파일 | 담당 |
| --- | --- |
| `timeMath.ts` | 시간 산수 단일 출처 — 파싱·겹침·야간대·자정 분할. 급여(`domain/payroll`)와 공유한다 |
| `workCalculation.ts` | 계산 핵심 — 휴게 공제·세그먼트 가산(바우처형·근로기준법)·근무 1건 `calcWork`. 30분 격자(능력표 `usesHalfHourRounding` — 활동지원·자부담)는 **저장값 산출**에 쓰인다 |
| `typeABonusAllocation.ts` | 가산 일 4h 캡 공유 배분(`allocateTypeADayBonusMinutes`·근무 창 미리보기 `applyTypeADayBonusContext`)과 저장·삭제 트랜잭션의 (근무자\|날짜) 그룹 키·형제 조회 범위·형제 재배분(`reallocateTypeASiblings` — 두 경로가 같은 함수) — 같은 그룹 키 하나를 쓴다 |
| `dailyLimit.ts` / `dailyLimitWarning.ts` | 일일 한도 합산 축(`matchesDailyLimitScope` — 방문형은 근무자, 기관형은 대상자)과 넘는지 판정(`findDailyLimitExcess` — 공백 제외, 저장 판정·일괄 경로의 하드 한도 사전 검사가 같은 함수, 3-2) / 일괄 경로의 소프트 한도 경고(같은 함수 위). 한도 시간·하드 여부는 서비스 능력표 |
| `workHoursDisplay.ts` | 달력 카드 표시 자릿수(`getCalendarDisplayHours` — 30분 격자 서비스는 격자, 그 외 1자리)·계산 라벨 |
| `seniorSessions.ts` | 시니어 회차 집계(시간이 아니라 회차 축) |
| `scheduleMutation.ts` | 브라우저·서버 공용 상한 값(배치 150건·기간 45일·트랜잭션 쓰기 480)과 날짜·시각 형식·시간 방향 검사. 상한 **검사**·락 id·레이트리밋·오류 상태는 서버 전용이라 `server/`에 있다(아래) |
| `scheduleWriteCheck.ts` | 근무 저장 판정 정본(1.3.0, 3-2) — `checkScheduleWrite`(한 건: 대상자 활성 → 인력 → staff 담당 → 인력 축 겹침(겸직 주거코치 근무 포함) → 대상자 축 겹침(2인 지원·정원) → 일일 한도 → 돌봄코치 연간 한도, 오류 **코드**와 세부를 돌려준다)와 `checkScheduleWriteBatch`(같은 요청을 순서대로 — 통과한 근무를 다음 항목의 풀에 넣고, 고치는 근무는 그 차례에 뺀다). 서버 저장 루프가 첫 소비처이고, 근무 창·끌기가 `scheduleSaveValidation.ts`로(1.4.0), 일괄 작성·수정이 `bulkSchedulePlan.ts`로(1.5.0) 같은 함수를 쓴다. 연간 누계 풀이 null이면(화면이 읽지 않음) 넘침은 서버가 판정한다. 배정 판정은 `scheduleAssignmentIssue`로 내보내 시나리오 반영 확인(`domain/scenario/scenarioPromote.ts`의 `findPromoteAssignmentIssues`)도 같은 것을 쓴다. `invalidAssignment: "warn"`(시나리오 편집만, 1.7.0)이면 배정 실패를 통과 결과의 `assignmentIssue`로 싣고 뒤 판정을 잇는다 — 막는 모드의 통과 결과는 예전과 같은 모양이다 |
| `scheduleSaveValidation.ts` | 화면 저장 판정(1.4.0, 3-2) — `validateScheduleSave`가 `checkScheduleWriteBatch`를 화면 데이터(검증 조회·대상자·인력 목록)로 돌려 **서버와 같은 오류 코드**와 화면 문구(일일·연간 한도·배정 이유)를 낸다. 2인 지원 짝을 먼저 판정해 보낼 순서까지 정하고, 짝에서 막히면 그 근무를 말한다(A5-020). 근무 창(`useScheduleSave`)·끌기(`useCalendarDrag`)가 쓴다. 시나리오 편집만 `invalidAssignment: "warn"`(1.7.0, 사용자 결정 2026-11-18) — 배정할 수 없는 인력은 막지 않고 뒤 판정을 이어 `assignmentWarnings`("시나리오에 넣었습니다. 다만 …")를 돌려준다. 서버는 이 값을 넘기지 않는다(`schedules.saveRules.test.ts`가 본문으로 닿지 않음·server/에서 쓰지 않음을 고정). 1.9.0부터 보낼 묶음(`planScheduleSave` — 2인 짝 먼저) → 판정 → 문구(`describeScheduleSave`)로 나뉘어(나누기 전 사본과 무작위 4,000회 같음), 서버 사전 판정 응답도 같은 문구 길을 탄다(`validateScheduleSaveOnServer` — 사회복지사의 실제 근무표. 요청이 실패하거나 응답 모양이 어긋나면 **막지 않고** 판정 없이 보낸다 — `uncheckedScheduleSave`) |
| `scheduleCheckOutcome.ts` | 판정 결과의 화면용 모양(1.9.0, 3-4 3-b) — 서버 사전 판정의 응답이자 화면 판정이 문구를 만들기 전에 거치는 중간 결과. 코드·겹친 시각(겹침·2인 정원 문구)·일일·연간 한도 시간·배정 불가 이유만 골라 옮긴다 — 대상자 id·이름·메모·문서 id는 없다(담당 밖 근무와 겹쳐도 시각만). 화면은 응답을 엄격히 읽어(`readScheduleCheckOutcome`) 항목 수가 다르거나 모르는 코드면 판정 없이 보낸다 |
| `bulkSchedulePlan.ts` | 일괄 작성·수정 계획(1.5.0, 3-2) — 근무마다 `checkScheduleWrite`를 화면 데이터(검증 조회·대상자·인력 목록·저장하는 사람)로 서버가 받는 순서대로 돌려, 막힐 근무는 이유(`conflict`·`dailyLimit`·`assignment`·`annualLimit`·`pairSupport`)와 함께 그 날짜만 건너뛴다. 일괄 수정은 다시 저장이라 2인 표시를 싣고, 표시된 근무를 2인 지원이 없는 서비스로 바꾸는 변경은 건너뛴다(A2-007) |
| `scheduleWriteInput.ts` | 화면이 보내는 쓰기 계약 — 새 근무(`newScheduleWriteInput` — 2인 표시 없음: 끌기 복사·지난달 복사·패턴·CSV·일괄 작성)와 다시 저장(`resavedScheduleWriteInput` — 표시 유지: 끌기 이동·짝·삭제 되돌리기·일괄 수정), 서비스 전환(`serviceChangedWriteInput` — 바꿀 서비스도 2인 지원일 때만 표시: 바우처 제안). 일괄 패널이 예전에 `Omit<Schedule, "id">`로 만들던 이름·시간·가산·작성자(서버가 버린다)를 더는 보내지 않는다(A5-053) |
| `careCoachLimit.ts` | 돌봄코치 연간 한도 정본 — 기본 240h·귀속 연도·누계·저장 판정(서버·근무 창·끌기 복사·지난달 복사가 같은 `findCareCoachAnnualOverflow`/`careCoachAnnualOverflowInYear`) |
| `scheduleValidation.ts` / `scheduleFormValidation.ts` | 서버 입력 거부 / 화면 필드 오류 전체 표시 |
| `workerMonthStats.ts` | 근무자 월 실적(시작일 귀속 — 대상자 한도와 축이 다르다) |
| `monthlyAttribution.ts` / `monthlyUsage.ts` | 자정·월 경계 귀속 |
| `calendarFilter.ts` | 달력 화면 필터 3축 술어 — 화면 목록(인쇄·CSV)·이달 삭제·지난달 복사가 같이 쓴다(시나리오 복제는 대상자 축만) |
| `bulkSaveOrder.ts` | 일괄 저장의 보내는 순서(1.8.0, 3-4 3-a · B4-001) — `groupedChunkOrder`가 150건 넘는 새 근무를 **대상자 묶음별**로 모은 후보를 만든다(대상자 사이 "먼저 보내야 하는" 관계로 묶고 — 서로 엇갈리면 한 묶음 — 묶음 사이 위상 순서, 묶음 안은 원래 순서, 1.8.1부터 고를 수 있는 묶음 중 지금 채우는 청크의 인력과 많이 겹치는 것부터). 서로의 판정에 영향을 줄 수 있는 두 근무(`mayAffectWriteCheck` — 같은 대상자, 같은 실제 인력의 같은 날·자정 넘김 이웃 날)의 앞뒤는 그대로라 항목마다 서버 판정이 같다. `planChunkedSave`(1.8.1, 리뷰 반영)가 받은 순서와 후보의 청크별 서버 읽기·쓰기를 셈해 **읽기가 늘지 않을 때만** 후보를 고르고(받은 순서만 쓰기 상한에 걸리면 후보), 쓰기 상한에 걸릴 청크(`overWriteCapChunks`)를 함께 돌려준다 — 묶음순 청크는 근무자 축도 인력의 한 달을 읽어, 여러 대상자를 다른 날 맡는 인력이 여러 청크에 걸치면 더 비싸다. `saveSchedulesBatch`가 `orderForChunkedSave`로, 일괄 패널이 안내(`useChunkedSavePlan`)로 같은 계획을 쓴다. 150건 이하·수정이 섞인 묶음은 그대로 |
| `chunkedSaveCost.ts` | 정해진 순서로 150건씩 보낼 때 청크마다의 서버 읽기·락·커밋 전 쓰기(1.8.1) — `simulateChunkedSave`가 저장 트랜잭션의 읽기(고정 4·대상자·인력 문서·락·두 축 `in` 쿼리마다 max(1, 문서)·코치 근무 쿼리·돌봄코치 연간, 1.10.0부터 (대상자, 달)이 8 이하인 청크의 대상자-월 캐시 문서 — 캐시는 없다고 본다)를 그대로 센다. 기존 근무를 다 넘기면 가짜 DB로 잰 실제 라우트 읽기와 같고(`server/schedules/bulkSaveReads.test.ts`), 락·쓰기 수는 라우트 함수와 같다(`server/schedules/scheduleCacheBumps.test.ts`) |
| `bulkOperationCost.ts` | 일괄 작업 예상 읽기·쓰기(화면 안내·`measure:read-budget` 공용, 평균으로) — 저장 청크는 `order`로 대상자 묶음별(기본)·날짜순(서로 얽힌 센터)을 센다(1.8.1). 가짜 DB 계측과 대조(묶음순 쓰기 ±5%·삭제 ±15%·읽기는 공유 인력 몫을 빼 20~30% 적다, 날짜순 쓰기 ±5%·읽기 60~100%) |

라우트(`server/routes/schedules.ts`)는 단계를 **조립만** 한다(1.6.0, 3-3 / B1 3-B) — 입구 → 읽기(저장 `scheduleSaveReads.ts`의
`readScheduleSaveContext`, 삭제 `scheduleDeleteReads.ts`의 `readScheduleDeleteContext` — 1.11.0부터 의존 단계마다 함께 보낸다, 아래) → 판정(`checkScheduleWriteBatch`, 저장만)
→ 가산 재배분(`scheduleWriteAssembly.ts`의 `allocateSavedTypeABonus`, 삭제는 `reallocateTypeASiblings`) → 캐시 계획 → 대상자-월 캐시 write-through 읽기
(`clientMonthWriteThrough.ts`, 1.10.0) → 커밋 전 쓰기 수 검사(식은 POST·DELETE 핸들러에 따로 — A3-022, 고친 캐시 1건씩 포함) → 쓰기(`stageScheduleSaves`·
`stageScheduleDeletes` — 감사 로그 포함, `applySiblingBonusUpdates`, 락 해제, 캐시 무효화, 고친 대상자-월 캐시).
`server/schedules/scheduleTransaction.ts`는 트랜잭션 조각을 담는다. Firestore는 **모든 읽기가
모든 쓰기보다 앞서야** 하므로 함수 이름이 호출 순서를 드러낸다(`read*`/`acquire*` vs `apply*`).
락 id(`collectScheduleLockIds`)도 락을 잡는 함수 옆에 있다.
**읽기 단계**(1.11.0, 3-4 3-c · B4 P14 · A3-036) — 서로 기대지 않는 트랜잭션 읽기는 `readConcurrently`(같은 파일)로 함께 보낸다. 저장은 ① 수정 대상 → ② 날짜·연간 락
→ ③ 대상자·인력 문서·검증 조회(근무자 축·대상자 축 `in` 청크)·겸직 주거코치 근무·공휴일 색인·돌봄코치 연간(조각 색인이면 날짜별 원본이 한 단계 뒤) → 대상자-월 캐시,
삭제는 ① 지울 근무 → ② 대상자·락 → ③ 형제(근무자 축 청크)·공휴일 → 캐시. ⚠️ 락은 검증 조회보다 **앞 단계**다 — 함께 보내면 조회가 락보다 먼저 처리되는 틈에
다른 저장이 커밋해 겹침 판정이 경합한다. 읽는 문서·조회 조건은 그대로(읽기 집합 지문), 결과는 넘긴 순서로 모으고, 실패하면 모든 읽기가 끝난 뒤 단계 순서
(단계 안은 넘긴 순서)의 첫 오류를 던진다(SDK 재시도 판단이 도착 순서에 달리지 않는다). 왕복(가짜 DB): 새 근무 8 → 3, 수정 9 → 4, 사전 판정 6 → 2, 삭제 4~6 → 3~4,
30명 일괄 청크 15~18 → 2. 락 입도는 바꾸지 않았다(설계 메모 `docs/firestore-read-reduction-plan-2026-10-15.md` 5.6). 입구 검사(배치 크기·기간·쓰기 상한)는
`server/schedules/scheduleRequestGuards.ts`(대상자 활성은 항목 판정이라 `scheduleWriteCheck.ts`), 레이트리밋 창은 `server/security/rateLimit.ts`, 오류 코드 → HTTP 상태는
`server/http/scheduleMutationErrorStatus.ts`다(B1-004 — 서버만 쓰는 판정을 domain에서 옮겼다).
**사전 판정**(1.9.0, 3-4 3-b · 계획 5.3 · B4 P03) `server/routes/schedules/check.ts`(POST /api/schedules/check)는 저장과 같은 인증(`requireScheduleEditor` —
임시 비밀번호·사용 중지·점검 중 포함)·같은 본문 검사(`parseScheduleSaveItems` — 저장도 이것을 쓴다, 항목은 근무 창이 보내는 만큼 10건까지)·같은 읽기
(`readScheduleSaveContext(…, "check")` — 락만 읽지 않는다)·같은 판정(`checkScheduleWriteBatch`)을 **읽기 전용 트랜잭션**으로 돌려 `scheduleCheckOutcome` 모양만
돌려준다. 근무·감사 로그·락·캐시 게이트·달력 신호를 쓰지 않고, 쓰는 것은 자기 레이트리밋 버킷(`schedule-check-{uid}`, 60초 30회 — 저장 버킷과 따로) 1건뿐이다.
사회복지사의 근무 창·끌기만 쓴다(`ScheduleEditorApi.serverCheck` — 검증 스코프가 있는 실제 근무표). 관리자는 두 축 D±1 조회가 더 싸고(≈6 vs ≈17~21),
시나리오는 스냅샷으로 판정하므로 보내지 않는다. 화면은 2인 동시 지원 표시를 붙이거나 뗄 때만 저장할 대상자의 그날을 읽는다(짝 찾기·표시 풀기 안내).
⚠️ 미리보기의 출처일 뿐이다 — 최종 판정은 저장 트랜잭션이고, 사전 판정 요청이 실패하면(네트워크·5xx·429·모르는 응답) 막지 않고 저장으로 넘어간다.
근무를 바꾼 쓰기가 같은 커밋에 올리는 캐시 무효화(조직 월 게이트·근무자/대상자 월 게이트·달력 신호)는
`server/schedules/scheduleCacheBumps.ts`의 계획(`planScheduleCacheBumps`)과 실행(`queueScheduleCacheBumps`) 한 벌이다 —
저장·삭제·마이그레이션(`commitScheduleUpdates` — 근무 갱신과 같은 배치)이 같은 함수를 쓰고, 계획의 항목 수가 곧 쓰기 수라 커밋 전 쓰기 상한 검사에 그대로 더한다(A3-040·A3-022).
**대상자-월 캐시 write-through**(1.10.0, 3-4 3-b ② · 계획 5.5 · B4 P03) `server/schedules/clientMonthWriteThrough.ts` — 저장·삭제하는 근무와 수정 전 문서의
(대상자, 시작일의 달)이 8(`WRITE_THROUGH_MAX_CLIENT_MONTHS`) 이하면 트랜잭션이 마지막 읽기로 그 대상자-월 캐시 문서와(있으면) 게이트(전월·당월·익월)를 읽고,
찍힌 값 = 지금 게이트인 캐시만 커밋 뒤 모습(`committedScheduleStates` — 저장 문서 그대로, 형제는 가산·수정자·시각 반영, 지운 근무는 빠짐)으로 고쳐 커밋 뒤 게이트
값(읽은 값 + 이 커밋이 올리면 1)으로 찍는다. 문서 모양은 빌더와 같은 `clientMonthCachePayload`(`server/cache/reportCache.ts`). 없는 캐시·낡은 캐시(다른 쓰기가 게이트를
올림)·256 KiB 넘는 목록·쓰기 몫 부족은 지금처럼 무효화만 한다(write-through 때문에 409가 새로 나지 않는다). 다른 대상자의 형제(가산만 바뀜)는 후보가 아니다.
저장자 달력의 재요청이 미스(그 대상자 한 달) 대신 히트가 되고 트랜잭션은 캐시 1 + 게이트 3을 더 읽는다(계측 `server/schedules/saveRefetchReads.test.ts` —
새로 넣기 끝에서 끝 58.5 → 27.5). 근무자-월 캐시는 하지 않는다(저장 직후 다시 받는 화면이 없어 저장마다 읽기만 는다). 마이그레이션은 무효화만.

주요 회귀 테스트: `timeMath.test.ts`, `workCalculation.test.ts`, `workCalculationGolden.test.ts`(분리 전후 같은 결과 지문), `typeADayBonusCap.test.ts`,
`typeABonusAllocation.test.ts`, `dailyLimit.test.ts`, `workHoursDisplay.test.ts`,
`scheduleValidation.test.ts`, `scheduleFormValidation.test.ts`, `scheduleMutation.test.ts`, `careCoachLimit.test.ts`,
`scheduleWriteCheck.test.ts`·`scheduleWriteCheck.equivalence.test.ts`(옮기기 전 라우트 루프 사본과 무작위 4,000회 대조),
`scheduleSaveValidation.test.ts`(같은 입력 → 서버와 같은 코드 표·짝 먼저·짝 실패 문구)·`scheduleSaveValidation.split.test.ts`(나누기 전 사본과 무작위 대조), `scheduleWriteInput.test.ts`,
`server/routes/schedules/check.test.ts`(사전 판정 — 무작위 저장 400건의 읽기 기록 = 저장 − 락·같은 코드, 쓰지 않음, 응답에 담당 밖 정보 없음, 입구가 저장과 같음)·
`tests/integration/scheduleCheck.route.test.ts`(에뮬레이터 — 아무것도 쓰지 않음·담당 밖 겹침은 시각만·버킷 분리),
`server/schedules/scheduleCheckMessages.test.ts`(화면 판정과 사전 판정의 상황별 코드·문구 표가 같음, 의도한 차이 — 화면이 모르던 담당 밖·겸직 주거코치·이듬해 연간),
`server/schedules/scheduleCheckReads.test.ts`(사회복지사 단건 저장 사전 검증 읽기 계측 — 담당 15·25·40명)·`features/calendar/modals/ScheduleModal.serverCheck.test.tsx`(사회복지사 근무 창·끌기가 넓은 조회 대신 사전 판정, 실패하면 저장으로),
`bulkSchedulePlan.writeCheck.test.ts`(2인 짝 일괄 수정·담당 판정·보낼 항목이 서버 배치 판정을 통과)·`features/calendar/components/BulkSchedulePanel.test.tsx`,
`features/calendar/modals/ScheduleModal.saveFlow.test.tsx`·`features/calendar/components/useCalendarDrag.saveFlow.test.tsx`(옮기기 전에 고정한 화면 저장 흐름),
`features/calendar/modals/ScheduleModal.behaviour.test.tsx`(근무 창을 훅으로 나누기 전에 고정한 초기값·오류 지우기·삭제와 되돌리기·자동 추천·미리보기),
`features/calendar/components/UnifiedCalendar.{behaviour,panels}.test.tsx`(근무표 화면을 나누기 전에 고정한 구독 인자·창을 여는 값·실행 취소·
인쇄/CSV 목록·이달 채우기·범위 선택·이달 삭제·시나리오 차단·`?open=`),
`features/calendar/components/UnifiedCalendar.drag.test.tsx`(1.11.1, 3-4 3-d — 실제 dnd-kit 센서·칸·카드를 마우스로 움직여 놓은 칸의 날짜·옮기기/복사·제자리 놓기,
끄는 동안 다시 그리는 양 U04: 화면 상태 변경에 칸·카드 0, 놓을 칸이 바뀔 때 카드 다시 만들기 0 — e2e "근무 카드를 옆 날짜로 끌어 놓으면 그 날로 옮겨진다"가 실제 브라우저로),
`server/routes/schedules.saveRules.test.ts`(실제 라우트 — 판정 표·무작위 요청 지문),
`server/routes/schedules.mutationTrace.test.ts`(읽기 단계·단계마다의 읽기 집합·조회 조건·커밋 전 쓰기 수와 삭제 결과 지문, 읽기 집합은 함께 보내기 전 값 그대로, 락 → 검증 조회 불변식 —
가짜 DB `server/schedules/scheduleRouteFakeDb.ts`, 왕복 시계)·`server/schedules/transactionReadRounds.test.ts`(대표 동작의 왕복·락을 쥔 왕복 직렬 → 지금, 읽기 실패 때 던지는 오류,
무작위 저장·삭제에서 실패하는 읽기 둘의 도착 순서를 바꿔도 같은 응답),
`server/schedules/{scheduleRequestGuards,scheduleTransaction,scheduleMutationGolden,scheduleCacheBumps}.test.ts`,
`bulkSaveOrder.test.ts`(영향 술어가 실제 판정을 덮는지 3,000쌍 · 원래 순서와 묶음순의 항목별 판정 대조 200묶음 — 겹침·2인 정원·일일·연간·공백·배정·staff 담당),
`server/schedules/bulkSaveOrder.route.test.ts`(실제 라우트에 날짜순·묶음순으로 150건씩 — 다 통과하면 근무 문서 전체가 같고, 실패가 섞이면 멈춘 코드가 그 순서의 첫 실패 판정),
`server/schedules/bulkSaveReads.test.ts`(일괄 1회 계측 — 날짜순 고정과 묶음순 상한: 30명 × 1달 서버 읽기 ≤ 1,200, 달력이 그 달을 열어 둔 채면 재요청 1,312 → 151),
`server/schedules/clientMonthWriteThrough.{test,route.test}.ts`(write-through 단위 — 고친 목록·찍는 값·건너뛰는 경우, 무작위 저장·삭제 150판 × 6 뒤 빌더 결과 = 원본 재계산·
맞던 후보 캐시는 맞게·낡은 캐시는 낡게)·`server/schedules/saveRefetchReads.test.ts`(단건 저장 끝에서 끝 계측)·`tests/integration/clientMonthWriteThrough.route.test.ts`(에뮬레이터 — 히트·미스·낡은 캐시·동시 저장),
`monthlyAttribution.test.ts`, `workerMonthStats.test.ts`, `tests/integration/schedules.route.test.ts`.
