# 모듈화 리팩토링 · 오류 검토 계획

> **기록(2026-12-08) — 고치지 않는다.** 부록 C의 남은 셋(`MatrixView` 가상화·`Modal` 포커스 트랩·실행 취소 동시 편집)은 `CLAUDE.md` '남은 과제'로 옮겼고, 공휴일 가산 재계산은 관리 › 데이터 '근무 다시 계산'으로 풀렸다. 지금 구조는 `docs/module-index.md`다.

> vibecoding 배정: 🗂️ 관리인 `/모듈`(점검) + 🕵️ 감사관 `/코드리뷰`(보고만) + 🧹 정리담당 `/리팩토링`(계획만)
> 브랜치: `claude/vibecoding-modularization-review-jqnvts` · 기준: `3b953a0`

## 진행 상황

| 단계 | 상태 | 비고 |
| --- | --- | --- |
| 1단계 — P0 버그 수정 | ✅ 완료 | 커밋 6건. staff 저장 차단·가산 계산 3건·배치 상한 2건·시나리오 권한·화면 5건 |
| 2단계 — 안전망 | ✅ 완료 | CI 신설, 테스트 설정 분리, 훅 테스트 환경, 경계 규칙 6종 → 2026-11 2-8에서 레이어 허용표·domain 층·슬라이스 방향·패키지 정책으로 넓힘(구조 테스트 `it` 15개 + 문서 경로 2개) |
| 3단계 — 저위험 모듈 분해 | ✅ 완료 | 커밋 4건. timeMath 추출, csv-parser 743줄 → 6모듈, auditLog 775줄 분리·봉투 공통화, 잔여 중복 정리. 아래 "3·4단계 남은 항목"의 분해 항목은 2026-11 3-1·3-3에서 채웠다(2026-11-18 재측정). 남은 `@types/react` 버전 정렬은 분해가 아니라 의존성 과제다 |
| 4단계 — 핵심 계산·화면 분해 | ✅ 완료 | 커밋 5건. 현황 규칙·대상자 한도 규칙 domain화(+테스트 29), schedules 트랜잭션 조각화, UnifiedCalendar 997→641(이후 624). 완료 조건 둘은 2026-11 3-3에서 채웠다 — POST ≤ 200줄(82줄), `UnifiedCalendar` ≤ 450줄(357줄, 600줄 래칫 예외 목록이 비었다). 같은 3-3에서 §4.4의 근무 창·주거코치 근무표와 계정 관리도 나눴고, 다시 자라지 않게 **함수 본문 100줄 래칫**을 구조 테스트에 넣었다(아래 표) |
| 5단계 — 문서 단일 원천 | ✅ 완료 | CLAUDE.md 441→현재기준만(+changelog 분리), module-index 실측 갱신, 구동흐름도 재작성, 모듈 명세 3건. 완료 조건의 문서 경로 자동 검사는 2026-11 2-8에서 `src/architecture/document-paths.test.ts`로 생겼다 |

**3·4단계 남은 항목**(종합 분석 B1 §6.1, 2026-11 재측정). 이어서 할 순서는 `docs/종합분석-2026-10-28/B1-모듈화.md` §8 2·3단계다.

| 항목 | 상태 | 이어받는 곳 |
| --- | --- | --- |
| `useCsvImport<T>`(CSV 접힘 블록 3곳) | ✅ 대체 이행 — 접힘 블록은 `CsvImportSection`(2026-11 3-1, A6-074), 파일 → 미리보기 상태는 3.4의 `useCsvPreview<T>`(계정·대상자·패턴). 같은 이름의 훅은 따로 만들지 않았다 | B1 2-E(A6-074) |
| services의 날짜 헬퍼(`previousDate`·`nextDate`) 복제 | ✅ 완료(2026-11 3-1 — 공용 헬퍼 재정의를 걷어 `domain/shared`의 `shiftDate` 하나로, `schedule-queries.service.ts`만 그 위의 얇은 별칭) | B1 2-A(A4-019) |
| `@types/react` ^18 vs react ^19 | 미이행 — 분해가 아니라 의존성 정렬(2026-11-18 재측정: 그대로 ^18) | — |
| `UnifiedCalendar.tsx` ≤ 450줄 | ✅ 완료(2026-11 3-3 — 621 → 357줄. 역할 판정 `useCalendarPermissions`, 누르면 일어나는 일 `useCalendarActions`, 보는 달 `useCalendarMonth`, 떠 있는 창 `CalendarOverlays`, 패널 props는 묶음 객체로. 래칫 예외 목록이 비었다 — 아래 §4.3) | B1 3-D(A5-051 · A7-039) |
| `schedules.ts` POST ≤ 200줄 | ✅ 완료(2026-11 3-3 — 파일 410 → 176줄, POST 82줄. 읽기·조립·쓰기는 `server/schedules/{scheduleSaveReads,scheduleDeleteReads,scheduleWriteAssembly}.ts`) | B1 3-A·3-B |
| `useScheduleEditor`(ScheduleModal 분해)·`useClientEditorForm`·`buildClientUpdate` | ✅ 완료 — ScheduleModal은 2026-11 3-3(304 → 114줄, 아래 §4.4), 대상자 편집은 §4.4 표 | B1 3-C·2-E |
| `useHouseCoachRoster`·`RosterGrid`(HouseCoachRosterPanel 분해) | ✅ 완료(2026-11 3-3 — 436 → 141줄. 데이터·달 이동·칸 메뉴 상태·저장/삭제 `coach/useHouseCoachRoster.ts`, 표 `coach/RosterGrid.tsx`, 칸 메뉴 `coach/RosterCellMenu.tsx`. 아래 §4.4) | B1 3-E |
| `AccountList` 인라인 창·구역 분리 | ✅ 완료(2026-11 3-3 — 384 → 195줄. 새 계정 폼·검색과 역할 필터·가입 승인 대기·비밀번호 재설정 창을 `account/` 아래로. 아래 §4.4) | B1 3-E |
| `auditActions`(§3.3) | ✅ 대체 이행 — 액션 코드 타입은 `domain/audit/auditLog.types.ts` 맨 위에 빌더와 떨어져 있고 봉투는 `auditEnvelope` 하나(3단계 f73364c). 54줄짜리 별도 파일로는 나누지 않았다 | — |
| 함수 길이 경보(B1 3단계 검증) | ✅ 완료(2026-11 3-3 — lint가 경고 0이라 ESLint 경고 대신 구조 테스트 래칫: 함수 본문 100줄 상한, 오늘 넘는 77개는 줄 수 고정·늘면 실패·줄면 숫자를 낮춰야 통과·새로 넘으면 실패·들어오면 목록에서 삭제. 측정 `src/architecture/functionLengths.ts`, 목록 `src/architecture/longFunctions.ts`) | B1 3단계 검증 · C2 §4 |

> 아래 본문은 최초 계획 그대로다(변경 이력은 커밋과 `docs/errors.md`에 있다).
> 2단계에서 계획과 다르게 처리한 것: `npm test`를 `vitest run`으로 바꾸되
> 에뮬레이터가 필요한 테스트는 `vitest.emulator.config.ts`로 분리했다. 그 테스트들은
> 에뮬레이터 없이는 애초에 돌 수 없어, 억지로 기본 명령에 넣는 대신 설정이 사실을
> 말하도록 만드는 편이 맞았다.
>
> 3단계에서 계획에 없던 것을 추가로 처리했다: `자부담`의 표시 30분 격자를 넣다가
> **`자부담` 저장값이 활동지원과 달리 30분 반올림되지 않는다**는 것을 테스트가 잡아냈다
> (CLAUDE.md는 두 서비스 계산이 동일하다고 적고 있다). 저장값은 돈이 걸려 있어 손대지 않고
> 표시 전용 집합을 따로 두었다 — **어느 쪽이 맞는지는 사용자 확인이 필요한 미해결 항목**이다.
> 그 밖에 `lookupUnitPrice`·`roundHours`·`csvCell`·`shiftDate`·`pad2`처럼 계획서에 이름이
> 없던 중복도 같은 커밋에서 단일 출처로 합쳤다.

---

## Context — 왜 이 작업이 필요한가

`smart-schedule-v2`는 2026-07-16 대규모 재구조화(`docs/architecture/refactor-blueprint-2026-07-16.md`)로
`app / features / domain / services / server` 레이어를 이미 세웠습니다. 이번 조사에서 확인한 결과
**그 구조 자체는 건강합니다** — 순환 참조 0건, `domain` 순수성 위반 0건, feature 간 깊은 import 0건,
API 라우트 26개 전부 3줄 어댑터, 도메인 모듈 43개 중 41개가 단위 테스트 동반.

문제는 구조가 아니라 **구조를 지키는 장치와, 구조 밖에 남은 것들**입니다.

1. **자동 검사가 전혀 없다.** `.github/workflows`가 없어 lint·test·build·규칙 테스트가 전부 수동
   로컬 실행입니다. 검증 게이트 스크립트는 15개나 잘 만들어져 있는데 아무도 자동으로 돌리지 않습니다.
2. **경계 테스트가 절반만 지킨다.** `src/architecture/architecture-boundaries.test.ts`는 7개 규칙으로
   `domain`과 `app`은 잘 막지만 `services`·`server`의 **바깥으로 나가는 방향은 규칙이 0개**이고,
   파일 크기 상한도 라우트에만 있습니다. god 파일이 다시 자라도 아무도 막지 않습니다.
3. **실제 운영에 영향을 주는 버그가 남아 있다.** 특히 사회복지사(staff) 계정의 근무 저장이
   구조적으로 막혀 있을 가능성이 큽니다(§1.1). 가산(돈) 계산이 틀어지는 경계도 확인됐습니다.
4. **문서가 코드를 잘못 안내한다.** 루트 `CLAUDE.md`(417줄)가 옛 `src/utils/*` 경로를 20곳 넘게
   가리킵니다. AI 에이전트가 가장 먼저 읽는 문서라 잘못된 파일로 유도합니다.

**목표:** 운영에 피해를 주는 버그를 먼저 없애고, 회귀를 자동으로 막는 안전망을 세운 뒤,
남은 대형 파일을 기능 단위로 쪼개 "고칠 곳을 바로 찾을 수 있는" 상태로 만듭니다.

**사용자 결정 사항 (이 계획의 전제):**
- 우선순위 = **버그 우선** → 1단계가 버그 수정
- 분해 범위 = **핵심 계산·트랜잭션까지 전부** → 4단계 포함
- 포함 항목 = **CI 자동 검사 · 문서 단일 원천 · 경계 자동 차단 · 테스트 공백 보강** (전부)

---

## 조사 방법과 신뢰도 표기

Explore 에이전트 3종(구조 감사 / 백엔드·도메인 / 프론트엔드)을 병렬 투입한 뒤,
보고를 그대로 채택하지 않고 **가장 파급이 큰 주장 8건을 직접 코드로 재확인**했습니다.

| 표기 | 뜻 |
| --- | --- |
| ✅확인 | 이 세션에서 해당 코드를 직접 읽어 사실 확인 |
| 🔶미검증 | 논리적으로 타당하나 재현 테스트로 확정 필요 — 수정 전 재현 테스트부터 작성 |

에이전트가 "버그"라고 보고했으나 **검증 결과 버그가 아니어서 계획에서 제외**한 항목은 §부록 A에 남깁니다.

---

## 1단계 — P0 버그 수정 (운영 피해 차단)

각 항목은 **실패를 재현하는 테스트 → 최소 수정 → 회귀 게이트** 순서로 진행합니다(LLM 4원칙 ④).

### 1.1 사회복지사(staff)의 근무 저장이 막힌다 ✅확인 — 최우선

- **현상:** staff 계정이 근무를 저장·드래그 이동·CSV 가져오기 하면 실패합니다.
- **원인:** `src/services/schedule.service.ts:247` `fetchSchedulesByDateRange`가
  `where("date", ...)`만 걸고 대상자 스코프가 **없습니다**. 그런데 `firestore.rules:97-102`는
  schedules 읽기를 문서 단위로 제한합니다 — staff는 `assignedToClient` 또는 `clientTeamVisible`인
  대상자만. Firestore는 list 쿼리에서 **한 건이라도 규칙에 걸리면 쿼리 전체를 거부**하므로,
  조회 범위에 담당 밖 대상자 근무가 하나라도 있으면 `permission-denied`가 납니다.
- **증상이 호출처마다 다르게 위장됩니다:**
  - `features/calendar/modals/ScheduleModal.tsx:152` → "중복 검사를 위한 근무 데이터를 불러오지 못했습니다"
  - `ScheduleModal.tsx:169`(돌봄코치 경로) → try/catch 없음 + `setIsSaving`은 :244라 **아무 반응 없는 죽은 버튼**
  - `features/calendar/components/useCalendarDrag.ts:65` → "저장 중 오류가 발생했습니다"(원인 은폐)
  - `features/calendar/components/ScheduleImportPanel.tsx:92` → **"CSV 파일을 읽을 수 없습니다"** (완전히 틀린 안내)
- **수정 방향 — 새로 만들지 말고 이미 있는 것을 쓴다:**
  `fetchSchedulesByDateRangeForUser`(`schedule.service.ts:262`)가 **이미 스코프를 적용해 구현돼 있는데
  아무도 호출하지 않습니다**(참조 0건, 사실상 죽은 코드). `liveScheduleEditorApi`(`schedule.service.ts:195`)가
  `user`/`clientScope`를 받도록 시그니처를 넓혀 이 함수를 쓰게 합니다.
  `ScheduleEditorApi` 타입은 시나리오 편집기(`useScenarioEditor.ts`)와 공유되므로 양쪽을 함께 조정합니다.
- **적용 조건 주의:** 모든 staff가 모든 팀에 속한 센터라면 현재도 통과합니다.
  **먼저 재현 테스트(팀이 다른 대상자 1건이 범위에 포함된 staff 시나리오)로 확정한 뒤 고칩니다.**

### 1.2 달력에 `0.9166666666666666h`가 그대로 찍힌다 ✅확인

- **원인:** `src/domain/schedule/workCalculation.ts:29-33` `getCalendarDisplayHours`가
  반올림 규칙을 **활동지원(30분 단위)과 데이케어(소수 1자리) 두 개만** 갖고, 나머지
  (자부담·시니어·주간활동·돌봄코치·방문요양·방문목욕·일용근로)는 원값을 그대로 돌려줍니다.
- **더 나쁜 곳:** `bonusHours`는 **어디에서도** 반올림되지 않습니다 —
  `cards/ScheduleCard.tsx:29`, `AgendaView.tsx:184`, `dashboard/components/cards.tsx:82`
  (마지막은 `getCalendarDisplayHours`조차 거치지 않아 활동지원도 원값).
- **수정 방향:** `getCalendarDisplayHours`의 기본값을 "규칙 없으면 소수 1자리"로 바꾸고,
  `bonusHours`도 같은 함수를 통과시킵니다. 포맷터는 이미 있습니다 —
  `workCalculation.ts:43` `fmtH`, `calendar/components/summary/summaryShared.tsx:57` `fmt`.
  **저장·정산값(`effectiveHours`)은 건드리지 않습니다** — 표시 전용 함수입니다.
- 서비스별 표시 규칙 회귀 테스트를 `workCalculation.test.ts`에 추가합니다.

### 1.3 시나리오(샌드박스) 권한 구멍 ✅확인

세 가지가 겹쳐 있습니다.

1. **소유자 검사 없음(서버):** `src/server/routes/schedule-scenarios.ts:130-138`은 기존 문서에서
   `ownerId`를 읽어 **보존만 하고 `editor.uid`와 비교하지 않습니다**. DELETE(`:166-176`)도
   존재 여부만 봅니다. → staff가 남의 시나리오를 덮어쓰거나 삭제할 수 있습니다.
2. **읽기 스코프 없음(rules):** `firestore.rules`의 `scheduleScenarios`는 `isAdminOrStaff()`만
   봅니다. 스냅샷에는 `clientName`·`workerName`·시간이 그대로 들어 있어(`schedule-scenarios.ts:64-79`)
   담당 밖 대상자 정보가 브라우저까지 내려옵니다.
3. **비교 패널이 필터를 안 탄다:** 달력 본체는 `UnifiedCalendar.tsx:197` `authFilteredSchedules`로
   걸러지지만 `ScenarioComparePanel.tsx:56-69`은 스냅샷 전체를 집계하고,
   이름을 못 찾으면 **Firestore 문서 ID를 그대로 행에 노출**합니다.
- **수정 방향:** 서버 POST/DELETE에 `ownerId === editor.uid || admin` 검사 추가,
  rules에 `resource.data.ownerId == request.auth.uid || isAdmin()` 조건 추가,
  `ScenarioComparePanel`에서 `clients`에 없는 `clientId` 행 제외.
  rules 변경이므로 `tests/firestore/firestore.rules.test.ts`에 허용/차단 케이스를 추가합니다.

### 1.4 데이터 초기화가 항상 실패한다 ✅확인

- **원인:** `src/utils/dataReset.ts:49` `chunkDocumentIds(ids, size = 500)`로 500건을 자른 뒤
  `src/server/routes/admin/data-reset.ts:91-98`이 `batch.delete` 500개 + `batch.update` 1개 =
  **501 writes**를 커밋합니다. Firestore 배치 상한은 500입니다.
- **파급:** 문서가 500건 이상인 컬렉션(운영 `schedules`는 확실히 해당)에서 첫 청크부터 실패 →
  **부분 삭제 후 `failed`**로 끝나고, 재개해도 같은 청크에서 계속 실패합니다.
- **수정 방향:** 청크 기본값을 499로 낮추거나 카운터 업데이트를 배치 밖으로 분리합니다. 한 줄 수정입니다.

### 1.5 근무 저장 배치가 500 writes를 넘긴다 🔶미검증(산술은 ✅확인)

- `MAX_SCHEDULE_BATCH_SIZE = 200`(`domain/schedule/scheduleMutation.ts:4`), 항목당
  `schedules.set` + `auditLogs.set` = **400 writes**가 기본이고, 여기에
  형제 가산 재배분 2 writes/건(`server/routes/schedules.ts:393,400`),
  락 삭제 최대 46(`:412`), 캐시 bump(`:413`)가 더해집니다.
- 형제가 25건을 넘으면 500 초과 → 트랜잭션 전체 실패가 **매핑되지 않은 500 에러**로 나갑니다
  (`getScheduleMutationErrorStatus`는 미매핑 코드를 500으로 돌립니다).
- **재현 조건:** 자부담 근무가 이미 있는 달에 월 단위 활동지원 패턴(약 200건)을 적용.
- **수정 방향:** 배치 상한을 쓰기 수 기준으로 재계산(예: 200 → 150)하거나, 감사 로그를
  같은 트랜잭션 밖의 별도 배치로 분리합니다. **후자는 원자성을 깨므로 전자를 권장합니다.**

### 1.6 자정 분할 대상자의 가산이 잘못 재계산된다 ✅확인(코드), 🔶미검증(파급)

- **A. 공휴일 D−1을 안 읽는다:** `server/routes/schedules.ts:188-193`은 그룹 날짜 `D`와 `D+1`만
  공휴일 조회 대상에 넣습니다. 그런데 형제 조회 범위는 `minDate = D−1`(`:106`)이라,
  **D−1에 시작한 자정 분할 야간 근무가 그룹 `W|D`의 구성원으로 들어옵니다.**
  그 근무의 D−1 구간 공휴일 여부를 모른 채 재계산해 저장된 `bonusHours`를 낮춰 씁니다.
  **DELETE 경로(`:479`)는 `date−1`까지 제대로 읽습니다 — 이 비대칭 자체가 증거입니다.**
- **B. 캡 그룹이 조회 범위 밖으로 새어나간다:** `allocateTypeADayBonusMinutes`는 구성원의
  **모든 세그먼트**로 그룹을 만들므로 `maxDate + 1` 날짜 그룹이 생기는데, 그 그룹은 읽히지 않은
  형제를 빼고 배분됩니다 → 일 4시간 캡이 깨질 수 있습니다.
- **파급:** 자부담 명세서·급여의 가산 시간(=돈)이 틀어집니다. `splitBonusAtMidnight`가 켜진
  대상자에만 해당합니다.
- **수정 방향:** POST의 공휴일 조회 범위를 DELETE와 동일하게 `D−1 … D+1`로 맞추고,
  그룹 수집 범위와 형제 조회 범위가 항상 같은 집합을 덮도록 한 곳(`typeAUnitGroupKeys` 주변)에서
  결정하게 합니다. **`tests/integration/schedules.route.test.ts`에 자정 분할 시나리오를 먼저 추가합니다.**

### 1.7 겸직 계정의 연차·주휴 마커가 근무를 막는다 ✅확인

- `server/routes/schedules.ts:144-163`은 `houseCoachShifts` 문서를 **`dayType` 필터 없이 전부**
  겹침 검사용 슬롯으로 만듭니다. 마커(주휴/연차/교육)는 `startTime`/`endTime`이 `"00:00"`이라
  (`domain/coach/houseCoachValidation.ts:69-76`) 그 날 자정을 지나는 근무와 겹친 것으로 판정됩니다.
- 반대편 `server/routes/house-coach-shifts.ts:159-169`은 `dayType === "work"`만 검사합니다 — 비대칭.
- **증상:** 겸직자에게 연차 마커가 있는 날, **전날 22:00~당일 06:00 근무 저장이
  "지원인력이 00:00~00:00에 이미 배정되어 있습니다"로 거부**됩니다. 같은 날 주간 근무는 통과합니다.
- **수정:** `schedules.ts`의 슬롯 변환에 `dayType === "work"` 필터를 추가합니다(한 줄).

### 1.8 형제 가산 변경이 다른 달 캐시를 무효화하지 않는다 ✅확인

- `server/routes/schedules.ts:77,86`이 만드는 `affectedMonthDates`에는 items와 기존 문서의
  날짜만 들어가고 **형제 문서(`siblingBonusUpdates`)의 날짜는 빠집니다**(`:413`, DELETE는 `:534`).
- **증상:** 2024-12-31 형제의 `bonusHours`가 2025-01-01 저장 때 바뀌면 `schedules-2025-01`만
  bump되어 `monthlyUsage-2024`가 **옛 값으로 무기한 캐시**됩니다. 2024 바우처 잔여가 계속 틀립니다.
- **수정:** `siblingBonusUpdates[].schedule.date`를 `affectedMonthDates`에 합칩니다.

### 1.9 근무 저장 이중 제출 ✅확인

- `ScheduleModal.tsx`: `:120`에서 `isSaving` 가드는 있으나 `setIsSaving(true)`는 **`:244`**이고,
  그 사이 `:153`·`:169`에 네트워크 왕복 두 번이 있습니다. 느린 회선에서 두 번 누르면
  **동일 근무 2건**이 생성될 수 있습니다.
- **대조:** `TodoModal.tsx:196`, `HouseCoachModal.tsx:337`, `MonthCopyPanel.tsx:221`,
  `PatternApplyPanel.tsx:241`, `VoucherAutoFillPanel.tsx:205`는 전부 올바릅니다 — ScheduleModal만 예외.
- **수정:** `setIsSaving(true)`를 핸들러 맨 앞으로 옮깁니다. `ScenarioPanel.tsx:36`의 생성 버튼도 동일.

### 1.10 달력 42셀 memo가 무효화돼 있다 ✅확인 — 한 줄 수정

- `UnifiedCalendar.tsx:812-813`의 `() => {}` 인라인 함수가 **매 렌더 새로 생성**되어
  `CalendarCell`의 `React.memo` 얕은 비교가 항상 실패합니다.
  `canEditCoach`(`:129`)는 admin이 아닌 모든 사용자에게 false이므로 **사회복지사·지원인력 전원 해당**.
- `calendarBuckets.ts:52`가 `EMPTY_BUCKET` 싱글턴까지 만들어 지킨 memo가 이 두 줄로 무너집니다.
- **수정:** 모듈 상수 `const NOOP = () => {};`로 교체.

### 1단계에서 함께 처리할 소규모 항목

| 항목 | 위치 | 내용 |
| --- | --- | --- |
| 드래그 실패 사유 은폐 | `useCalendarDrag.ts:162` | `catch {}`가 서버 사유를 버림. 같은 저장소의 `domain/schedule/scheduleErrorMessage.ts`를 쓰도록(다른 3곳은 이미 사용 중) |
| 시나리오 자동저장 유실 | `useScenarioEditor.ts:78-82` | 700ms 디바운스에 **언마운트 flush가 없음** — 편집 직후 화면 이동 시 마지막 편집 소멸. cleanup에 flush 추가 |
| 시나리오 미저장 폐기 | `useScenarioEditor.ts:111-115` | `exitScenario`가 flush 실패를 삼키고 세션을 버림. 실패 시 이탈 확인 대화 추가 |
| 바우처 적용 부분 실패 | `VoucherAutoFillPanel.tsx:114-120` | 추가 성공 후 삭제 실패 시 롤백 없음. 순서를 삭제→추가로 바꾸거나 실패 사실을 명시 |
| 마이그레이션 스크립트 오작동 | `scripts/migrate-type-a-bonus-cap.js` | 후속 스크립트가 "구버전 로직이라 현재 규칙과 안 맞는다"고 명시(`migrate-recalc-surcharge-break.js:14`)하는데 실행 차단 장치가 없음. 상단 경고 + 실행 거부 가드 |
| uid 형식 미검증 | `server/routes/admin/reset-password.ts:26` | 다른 라우트가 쓰는 `isValidFirestoreDocumentId` 미적용 → 500이 나갈 수 있음 |
| 시나리오 크기 상한 단위 오류 | `server/routes/schedule-scenarios.ts:25` | `.length`(UTF-16)로 800KB 판정 → 한글은 UTF-8 3배라 통과 후 Firestore 1MiB 한계에서 500. `server/http/jsonBody.ts:5`의 `TextEncoder` 방식으로 통일 |
| house-coach DELETE 락 비대칭 | `server/routes/house-coach-shifts.ts:241-257` | POST는 락을 잡는데 DELETE는 안 잡음 → 겸직 교차 검사 중 오탐 가능 |

---

## 2단계 — 안전망 (이후 리팩토링의 전제)

3·4단계에서 대형 파일을 쪼개려면 "동작이 안 변했다"를 증명할 자동 장치가 먼저 있어야 합니다.

### 2.1 CI 도입 — `.github/workflows/ci.yml` 신설

현재 워크플로가 **0개**입니다. PR마다 다음을 자동 실행합니다.

| job | 명령 | 비고 |
| --- | --- | --- |
| lint | `npm run lint` | 경고 0 유지 |
| typecheck | `npx tsc --noEmit` | 기존 6건(테스트 픽스처)은 baseline 처리 |
| unit | `npm test` | §2.2 수정 후 |
| rules | `npm run test:rules` | Java + firebase-tools 필요 → 별도 job |
| integration | `npm run test:integration` | 에뮬레이터 job에 합침 |
| build | `npm run build` | |

원격 자격증명이 필요한 `smoke:remote:*`·`release:verify:*`는 CI에 넣지 않고 수동 게이트로 남깁니다.

### 2.2 `npm test`가 `tests/`를 건너뛰는 문제 ✅확인

`vitest.config.ts:6`의 `include`는 `["src/**/*.test.ts", "tests/**/*.test.ts"]`인데
`package.json:7`은 `vitest run src`입니다. vitest의 위치 인자는 **경로 정규식 필터**라
`tests/` 아래가 매칭되지 않습니다 — 설정의 의도가 스크립트에서 무효화돼 있습니다.
`"test": "vitest run"`으로 바꾸고, 에뮬레이터가 필요한 스펙은 `include`에서 분리합니다.

### 2.3 컴포넌트·훅 테스트 환경 신설

`vitest.config.ts:5`가 `environment: "node"`이고 `@testing-library/*`·`jsdom`이
devDependencies에 없어 **훅·컴포넌트 테스트가 구조적으로 불가능**합니다.
`jsdom` + `@testing-library/react`를 추가하고, 이번에 버그가 나온 곳부터 테스트를 붙입니다.

| 대상 | 검증할 것 |
| --- | --- |
| `useScenarioEditor` | 언마운트 flush, 저장 실패 시 세션 보존 (§1단계 소규모) |
| `useUndoStack` | 동시 편집 덮어쓰기 (§3.4) |
| `ScheduleModal` | 이중 제출 잠금 (§1.9) |
| `useCalendarDrag` | 실패 사유 표면화 (§1단계 소규모) |

`server/routes/**` 19개 모듈은 단위 테스트가 없습니다. 전부 붙이는 대신
**1단계에서 손대는 라우트**(schedules, schedule-scenarios, data-reset, house-coach-shifts)만
통합 테스트 하네스(`tests/integration/`)로 덮습니다 — YAGNI.

### 2.4 경계 자동 차단 강화 — `architecture-boundaries.test.ts`

현행 7개 규칙에 아래를 추가합니다. **추가 전에 현재 코드가 통과하는지부터 확인**하고,
통과하지 못하는 항목(B1·B3)은 3단계에서 정리한 뒤 규칙을 켭니다.

| 추가 규칙 | 근거 |
| --- | --- |
| `services/**`는 `@/features`·`@/components`·`@/app`·`@/server`를 import 금지 | 현재 규칙 0개(오늘은 깨끗) |
| `server/**`는 `@/features`·`@/components` import 금지 | 현재 규칙 0개 |
| 규칙 2의 금지 목록에 `@/utils`·`@/app` 추가 | 현재 `@/utils` 통과 → `domain`이 `localStorage` 코드를 끌어올 수 있음 |
| 순환 참조 0건 검사 | 오늘 0건이라 무료로 통과 |
| 1행 경로 주석이 실제 경로와 일치 | 아래 §5.2, 73개 파일이 옛 경로를 가리킴 |
| 레이어별 파일 줄 수 상한(예: 600줄) | 오늘 초과 파일들을 3·4단계에서 해소한 뒤 켠다 |

> **주의:** `filesUnder()`(`:7`)는 존재 확인 없이 `readdirSync`를 부르므로 디렉터리를 옮기면
> "경계 위반"이 아니라 **테스트가 throw**합니다. 규칙 추가와 함께 방어 코드를 넣습니다.

---

## 3단계 — 저위험 모듈 분해 (순수 함수·중복 제거)

전부 순수 함수라 **기존 테스트가 그대로 회귀 방지선**이 됩니다. 동작 불변 3단 증명(s08) 적용.

### 3.1 시간 계산이 5곳에 복제돼 있다 — 최우선 정리

| 위치 | 중복 함수 |
| --- | --- |
| `domain/schedule/workCalculation.ts:37-115` | `toMin` `nextDayStr` `isSundayDate` `overlap` `calcNightMinutes` `calcBreakMinutes` `splitAtMidnight` |
| `domain/payroll/payroll.ts:73-141` | 같은 7종의 재구현 (약 68줄) |
| `scripts/migrate-recalc-surcharge-break.js:54` | 파일 주석에 `// workCalculation.ts 계산 로직 미러`라고 명시 |
| `scripts/migrate-midnight-split.js:63,72` | `isSundayDate` `splitAtMidnight` |
| `scripts/migrate-type-a-bonus-cap.js:60,69` | 동일 |

**계획:** `domain/schedule/timeMath.ts`를 뽑고 `payroll.ts:73-141`을 삭제해 import로 대체합니다
(**약 68줄 삭제**). `.js` 스크립트는 TS를 import할 수 없어 당장은 미러가 불가피하므로,
스크립트 상단에 "이 블록은 `timeMath.ts`의 미러 — 원본 변경 시 함께 수정" 주석을 명시하고
후속 과제로 `tsx` 러너 도입을 남깁니다(이번 범위 밖).

**잠재 위험 기록:** 세 구현이 날짜 증가를 각각 로컬 `Date`(`workCalculation.ts:48`),
`Date.UTC`(`payroll.ts:78`, `dateHelpers.ts:16`)로 처리합니다. 현재 결과는 같지만 통일 대상입니다.

### 3.2 `domain/shared/csv-parser.ts` (743줄) → 6파일

파서 5종이 헤더/따옴표 처리 코어만 공유합니다. 소비처가 이미 자기 파서만 import하므로 위험 없음.

| 새 파일 | 범위(현재 줄) | 대략 |
| --- | --- | --- |
| `csv/core.ts` | `:5-131` (`ParseError`, `parseCSV`, `generateParseErrorReport`) | 127줄 |
| `csv/accounts.ts` + `csv/clients.ts` | `:133-295` | 162줄 |
| `csv/patterns.ts` | `:296-434` | 138줄 |
| `csv/schedules.ts` | `:435-586` | 151줄 |
| `csv/houseCoachRoster.ts` | `:587-743` | 156줄 |

덤으로 `domain/coach/houseCoachRoster.test.ts`가 **다른 모듈의 함수를 테스트하던 위치 오류**도 정리됩니다.

### 3.3 `domain/audit/auditLog.ts` (775줄) → 타입 분리 + 봉투 공통화

`build*AuditLog` 17개가 `action/actorUid/actorName/actorRole/expireAt/timestamp` 6필드를
**17번 복붙**하고 있습니다(`:272-303`과 `:306-334` 비교).

- `auditActions.ts`(`:3-56`, 54줄) / `auditLog.types.ts`(`:58-270`, 213줄) 분리
- 공통 `buildAuditLog(envelope, {resource, resourceId, summary})` 도입 →
  빌더부 **503줄 → 약 250줄**
- `auditLog.test.ts`(428줄)가 회귀 방지선

### 3.4 그 밖의 저위험 정리

| 대상 | 내용 |
| --- | --- |
| `workCalculation.ts:472-529` | 시니어 회차 계산이 파일 끝에 덧붙어 있고 **`import type`이 :472 파일 중간에** 있음. `seniorSessions.ts`로 분리 — 저장소에서 가장 깨끗한 추출(약 58줄, 위험 0) |
| `domain/payroll/payroll.ts:365-481` | CSV 출력(116줄)은 급여 계산이 아니라 표현 → `payrollCsv.ts` |
| `lookupUnitPrice` 복제 | `domain/voucher/voucherAutoFill.ts:125` 주석에 "`SummaryPanel.lookupUnitPrice`와 동일 규칙"이라고 자백. `summaryShared.tsx:65`와 통합 → `domain/voucher/voucherPricing.ts` |
| `shiftDate` 복제 3곳 | `services/schedule.service.ts:30,36`, `ScheduleImportPanel.tsx:29` → `domain/shared/dateHelpers.ts:16` 사용 |
| `pad2` 4곳 / `roundHours` 3곳 | `domain/shared`로 통합 |
| `src/utils/dataReset.ts` | `server`가 `utils`를 import하는 **유일한 레이어 이탈**(`data-reset.ts:19`). `domain/admin/dataReset.ts`로 이동 |
| `src/utils/*.test.ts` 2개 | `deploymentReadiness.test.ts`·`roleSmokeConfig.test.ts`는 `scripts/*.js`를 테스트하는데 `src/`에 있음 → `tests/scripts/`로 이동 |
| CSV 가져오기 흐름 5중복 | 같은 3상태+3핸들러가 `useClientCsvImport.ts`(훅), `useAccountManagement.ts`(내포), `PatternList.tsx`·`ScheduleImportPanel.tsx`·`HouseCoachRosterImportPanel.tsx`(인라인)에 흩어짐 → 제네릭 `useCsvImport<T>`로 약 200줄 감축 |
| 미사용 의존성 | `clsx`(참조 0건). `read-excel-file`은 `RateTablePanel`의 동적 로드 여부 확인 후 판단. `@types/react`가 `^18`인데 `react`는 `^19` — 버전 불일치 |
| 죽은 코드 | `fetchSchedulesByDateRangeForUser`는 §1.1에서 **되살려 쓰므로 삭제 금지**. 그 외 미참조 export·상수 목록은 §부록 B |

---

## 4단계 — 핵심 계산·화면 분해 (사용자 결정: 핵심까지 전부)

**전제: 2단계 안전망이 녹색이어야 착수합니다.** 여기서부터는 실패 시 돈 계산이 틀어지는 구간입니다.

### 4.1 `ManagerSummaryPanel.tsx` (473줄) 안의 업무 규칙을 도메인으로

`features/calendar/components/summary/ManagerSummaryPanel.tsx:65-207`은 **143줄짜리 `useMemo`**에서
확장형 차감 · 시니어 회차/공휴일 자동 차감 · 활동지원 이월 · 서울시 명절 가산 · 유효 한도 ·
다음달 이월 예상 · 돌봄코치 연간 통계 · 방문요양 건수·금액을 계산합니다.
도메인 함수 7개를 조합하지만 **조합 규칙 자체(=업무 규칙)가 `.tsx` 안에만 있고 테스트가 없습니다.**
이 표는 운영자가 실제로 읽는 현황 표입니다.

- `domain/client/clientMonthSummary.ts`(`:65-207`)와 `domain/schedule/workerMonthStats.ts`(`:208-229`)로
  이동 — **약 165줄이 검증 가능한 코드로 전환**. 컴포넌트는 약 300줄로 축소.
- **이 저장소에서 정확성 측면 효과가 가장 큰 항목입니다.**

### 4.2 `server/routes/schedules.ts` (541줄) POST 분해

POST 하나가 `:63-421` = **359줄**이며 단일 `runTransaction` 안에 있습니다.
Firestore 트랜잭션은 **모든 읽기가 모든 쓰기보다 앞서야** 하므로, 이 순서를 보존하는 방식으로만 나눕니다.

| 추출 대상 | 현재 줄 | 성격 |
| --- | --- | --- |
| 락 수집·해제 | `:76-105`, `:412` | 순수 키 계산 + 트랜잭션 호출 |
| 충돌 검사 스코프 조회 | `:106-163` | 읽기 전용 (근무자·대상자 축 + 주거코치 교차) |
| 가산 그룹 수집 | `:163-200` | 순수 — `domain`으로 이동 가능 |
| 항목별 검증·계산 | `:229-358` | 이미 `domain` 위임 중 |
| 재배분·쓰기·감사 | `:360-413` | 쓰기 단계 |

`DELETE`(`:422-541`)가 락·스코프 패턴을 반복하므로 공용 헬퍼로 묶습니다. **약 180줄 추출 가능.**

- **진행 조건:** `tests/integration/schedules.route.test.ts`를 먼저 확장합니다 —
  자정 분할(§1.6), 겸직 마커(§1.7), 형제 재배분(§1.8), 대형 배치(§1.5) 시나리오.
  **1단계 버그 수정이 이 테스트로 이미 덮여 있어야 합니다.**
- 커밋은 추출 1건씩. 각 커밋마다 통합 테스트 통과를 확인합니다.

### 4.3 `UnifiedCalendar.tsx` (987줄) 분해

이미 훅 5개(`useCalendarData`·`useUndoStack`·`useCalendarPreferences`·`useCalendarFilters`·`useCalendarDrag`)를
뽑았고 렌더도 하위 컴포넌트에 위임했습니다. 남은 것은 상태·파생·명령입니다.

| 순서 | 추출 | 현재 줄 | 대략 |
| --- | --- | --- | --- |
| ① | 시나리오 오케스트레이션 → 기존 `useScenarioEditor.ts`로 흡수 | `:575-641` | 70줄 |
| ② | `useCalendarExport` (CSV·인쇄) | `:533-574` | 45줄 |
| ③ | `useCalendarCommands` (추가/편집/토글/월삭제) | `:404-533` | 130줄 |
| ④ | `useCalendarPanels` (패널 8 + 모달 3 상태) | `:68-94` | 40줄 |
| ⑤ | `useCalendarViewModel` (파생 `useMemo` 약 19개) | `:131-380` | 250줄 |

①부터 시작합니다 — 받을 훅이 이미 존재해 위험이 가장 낮습니다. ⑤가 가장 큰 이득이지만
의존 배열이 얽혀 있어 마지막에 둡니다. **987 → 약 450줄** 예상.

> ✅ 2026-11 3-3에서 끝났다(621 → 357줄). ③은 이름을 `useCalendarActions`로 바꿔 창 열기·안내·시나리오 차단·범위 선택·
> 이달 채우기·주소 바로 가기만 담고, 이달 삭제·내보내기·실행 취소·시나리오 창은 각자 훅에 남겼다. 계획에 없던 것 —
> 역할 판정 `useCalendarPermissions`, 보는 달 `useCalendarMonth`, 떠 있는 창 `CalendarOverlays`(도움말·다른 팀 근무표·날짜 칸 메뉴·
> 편집 창·끌기 미리보기), 다른 팀 근무표·일괄 작성/수정 열림과 시나리오 창 닫기를 `useCalendarPanels`로. `CalendarViews`·
> `CalendarBulkPanels`·`CalendarScenarioPanels`는 낱개 props 30~40개 대신 묶음(그릴 값·핸들러·데이터·필터·시나리오 세션)을 받는다.
> 나누기 전에 옛 코드에서 통과시킨 특성 테스트 42건(`UnifiedCalendar.behaviour.test.tsx`·`UnifiedCalendar.panels.test.tsx`)이 그대로 통과한다.

### 4.4 나머지 대형 파일

| 파일 | 줄 | 계획 |
| --- | --- | --- |
| `ScheduleModal.tsx` | 432 | JSX는 22줄뿐이고 `handleSave`가 157줄. `useScheduleEditor` 훅으로 약 290줄 이동 → 90줄 어댑터. 검증부(`:132-190`)는 `domain/schedule/scheduleValidation.ts`를 호출하도록 교체 — ✅ 완료(114줄): 저장 흐름은 2026-11 3-2에 `useScheduleSave`+`validateScheduleSave`로, 나머지는 2026-11 3-3에 훅 하나 대신 역할별 4개(`useScheduleForm`·`useScheduleCalcPreview`·`useScheduleDelete`·`useWorkerSuggestion`)로 |
| `client/ClientInlineEditor.tsx` | 459 | `useState` 20개가 `Client` 필드를 미러링하고 `handleSave`가 147줄. `useClientEditorForm` + `domain/client`의 `buildClientUpdate`로 분리 — ✅ 완료(2026-11 3-1, 219줄): 폼 상태 `useClientEditorForm`, 초기값 `clientEditorFieldsFromClient`·저장 규칙 `buildClientEditorUpdate` |
| `HouseCoachRosterPanel.tsx` | 470 | `useHouseCoachRoster` 훅(약 160줄) + `RosterGrid.tsx`(약 259줄) — ✅ 완료(2026-11 3-3, 436 → 141줄): 훅 파일 162줄·본문 91줄(보는 달·구독·칸 메뉴 상태·칸 지정 저장과 삭제 — 저장 내용 조립은 파일 수준 함수), 표 `RosterGrid` 126줄, 칸 메뉴는 따로 `RosterCellMenu` 127줄. 나누기 전 특성 테스트 `HouseCoachRosterPanel.behaviour.test.tsx`와 같은 상태 8가지의 DOM이 전후 같다 |
| `voucherAutoFill.ts` | 524 | `voucherPricing.ts`·`voucherUsage.ts` 분리(약 190줄) — ✅ 이행(2026-11-18 재측정 365줄: 사용량은 `domain/voucher/voucherUsage.ts`, 단가는 2-8에서 `domain/service/voucherPricing.ts`로) |
| `MatrixView.tsx` | — | 130행 × 31열 = 4,030 셀을 가상화 없이 렌더. **분해가 아니라 성능 과제**로 별도 기록 |

**의도적으로 건드리지 않을 것(YAGNI):** ~~`AccountList.tsx`(451, JSX 394줄)~~ — 종합 분석 B1 3-E가 인라인 창 분리를 다시 넣어 2026-11 3-3에서
나눴다(384 → 195줄 — `account/{AddAccountForm,AccountFilters,PendingSignupList,ResetPasswordDialog}.tsx`, 특성 테스트 `AccountList.behaviour.test.tsx`) · `ClientList.tsx`(424, 이미 1회 분해) ·
`PatternList.tsx`(434, CSV 중복만 §3.4에서 해소) · `settings.service.ts`(314, 분해가 아니라 이름 바꾸기) ·
`domain/coach/coachAutoRoster.ts`·`clientMutation.ts`·`reportCache.ts` — 전부 단일 책임입니다.

---

## 5단계 — 문서 단일 원천 정리

### 5.1 루트 `CLAUDE.md` (417줄) 재구성

AI 에이전트가 가장 먼저 읽는 문서가 **옛 경로를 20곳 넘게** 가리켜 잘못된 파일로 유도합니다.

| 현재 표기 | 실제 |
| --- | --- |
| `src/utils/roles.ts` (`:78`, `:132`) | `src/domain/access/roles.ts` |
| `utils/workCalculation.ts` (`:121`, `:172`, `:294`) | `src/domain/schedule/workCalculation.ts` |
| `utils/csv-parser.ts` (`:124`, `:240`, `:328`) | `src/domain/shared/csv-parser.ts` |
| `utils/{selfPay,coachPayroll,voucherAutoFill,monthlyAttribution,...}` | `src/domain/{payroll,voucher,schedule}/...` |

구조도 문제입니다 — 문서 전체가 **브랜치 병합 이력의 누적**이라 "지금 어떤 상태인가"를 읽어내기 어렵습니다.

- `CLAUDE.md` = **현재 기준만**(구조·규칙·명령·주의사항). 경로 전수 교정.
- `docs/changelog.md` = 브랜치별 변경 이력 이관 (삭제 아님, 이동).
- Windows 로컬 경로(`C:\Users\...`)와 `npm.cmd` 표기는 이 저장소가 Vercel/CI에서도 돌므로
  `npm run ...`으로 통일하고 로컬 경로 기재는 제거합니다.

### 5.2 파일 1행 경로 주석 73개가 옛 경로 ✅확인

`// src/lib/reportCache.ts`(실제 `server/cache/reportCache.ts`),
`// src/components/settings/CsvErrorList.tsx`(실제 `components/ui/`),
`// src/app/api/holidays/route.ts`(실제 `server/routes/holidays.ts`) 등.
전수 교정하고 §2.4의 자동 검사로 재발을 막습니다.

### 5.3 `docs/module-index.md` 갱신

| 누락/오류 | 실제 |
| --- | --- |
| `domain/scenario`, `domain/team` 미등재 | 도메인 디렉터리는 8개가 아니라 **11개** |
| `domain/shared`에 `inputLimits.ts`·`inQueryChunk.ts` 누락 | |
| `domain/schedule`에 `monthlyUsage`·`typeABonusAllocation`·`vacantWorker`·`scheduleValidation`·`nextShift` 누락 | |
| `api-scenarios`(`server/routes/schedule-scenarios.ts`) 미등재 | |
| `src/utils`·`src/lib`가 현재 레이어 지도에 없음 | 실제로 7개 파일이 남아 4개 레이어에서 참조됨 |
| "58 files / 390 tests" | 실제 **64 files / 437 it()** |

### 5.4 모듈 명세 복원

`docs/modules/`에 명세가 **4개(각 13~16줄)**뿐인데 인덱스는 30여 모듈을 나열합니다.
vibecoding s09는 "모듈 .md가 진실, 인덱스는 거울"인데 진실이 비어 있습니다.
3·4단계에서 **손대는 모듈만** 명세를 쓰고 버전을 올립니다(전수 작성은 YAGNI).

### 5.5 `docs/구동흐름도.md`가 흐름도가 아니다

현재 내용은 릴리스 검증·성능 측정·Playwright 등 **운영 스크립트 시나리오 3건**입니다.
s04가 요구하는 것은 "모듈 사이의 데이터 흐름과 ⚠️ 경계 변환 지점"입니다 —
통합 버그가 나는 공백이 바로 여기입니다. 근무 저장 흐름
(모달 → service → API → 트랜잭션 → 가산 재배분 → 캐시 bump → 구독 갱신)을 그립니다.
§1.6·1.8의 버그가 정확히 이 공백에서 나왔습니다.

### 5.6 저장소 안의 `vibecoding/` 사본

저장소 루트 `vibecoding/`이 전역 스킬(`~/.claude/skills/vibecoding`)과 `.gitignore` 하나 빼고 동일합니다.
스킬의 단일 원천은 스킬 git repo이므로 **앱 저장소에 사본을 두는 것이 의도인지 확인이 필요**합니다.
의도라면 "백업 사본, 편집 금지" 주석을, 아니라면 제거를 권합니다. **이번 계획에서는 건드리지 않습니다.**

---

## 손대지 않을 것 (범위 경계)

- Firestore 문서 스키마 · API 쓰기 계약(`ScheduleWriteInput`) · 공개 URL — 전부 불변
- 기술 스택 · 무료 티어 범위
- 계산식과 화면 동작 — 3·4단계는 **코드 배치만** 바꿉니다 (1단계 버그 수정은 예외)
- 다크모드 (고령 사용자 근거로 의도적 제외 — 기존 결정 유지)
- 마이그레이션 스크립트의 `.js` 미러 제거 (별도 과제)

---

## 검증 방법 (모든 단계 공통)

각 커밋은 아래를 전부 통과해야 완료입니다.

```bash
npm install                  # 현재 node_modules 없음 — 최초 1회
npm run lint                 # 경고 0
npx tsc --noEmit             # 기존 6건(테스트 픽스처) 외 증가 없음
npm test                     # 2.2 수정 후 tests/ 포함
npm run build
npm run test:rules           # rules 변경 시 (Java + firebase-tools 필요)
npm run test:integration     # API 변경 시
npm run test:e2e:emulator    # 달력 동선 변경 시
npm run smoke:http
git diff --check
```

**단계별 완료 조건 (검증 가능한 형태로):**

| 단계 | 완료 조건 |
| --- | --- |
| 1 | 각 P0마다 **수정 전에 실패하고 수정 후 통과하는 테스트**가 저장소에 존재한다. staff 계정으로 근무 생성·이동·CSV 가져오기가 에뮬레이터 e2e에서 성공한다. 자정 분할 대상자의 가산 합이 하루 4시간을 넘지 않는다. 500건 이상 컬렉션의 데이터 초기화가 완주한다. |
| 2 | CI가 PR에서 자동으로 녹색/빨강을 낸다. `npm test`가 `tests/` 스펙을 포함해 실행된다. 훅 테스트가 최소 4개 돈다. 강화된 경계 규칙이 전부 통과한다. |
| 3 | 분해 전후 테스트 수와 결과가 동일하다(동작 불변 증명). `payroll.ts`에서 시간 계산 중복 68줄이 사라진다. |
| 4 | 통합 테스트가 분해 전후 동일하게 통과한다. `UnifiedCalendar.tsx` ≤ 450줄, `schedules.ts` POST ≤ 200줄. |
| 5 | `CLAUDE.md`·`module-index.md`의 모든 경로가 실제 파일과 일치한다(§2.4 자동 검사로 확인). |

배포 전 운영자 게이트(원격 자격증명 필요, 이 환경에서 실행 불가):
`npm run smoke:remote:roles` · `npm run smoke:vercel-readiness:strict` · `npm run measure:schedule-api`

---

## 부록 A — 버그가 아니어서 제외한 항목 (검증 완료)

에이전트 보고 또는 과거 문서가 지적했으나, 코드를 직접 확인한 결과 **현재 문제가 없어** 계획에서 뺀 것들.

| 지적 | 확인 결과 |
| --- | --- |
| 레이트리밋이 인메모리라 서버리스에서 무용 | ❌ `server/security/rateLimit.ts:9-20`은 Firestore 트랜잭션 기반이라 인스턴스 간에 정상 동작 |
| 뮤테이션 락 문서가 무한 증가 | ❌ 같은 트랜잭션에서 read → `delete`(`schedules.ts:412`, `house-coach-shifts.ts:210`). 삭제 자체가 쓰기라 직렬화는 유지되고 누적은 없음 — 잘 설계된 부분 |
| 트랜잭션에 read-after-write 있음 | ❌ 주요 라우트 전부 모든 읽기가 쓰기보다 앞섬 |
| 복합 쿼리에 인덱스 누락 | ❌ `where`+`orderBy` 조합을 `firestore.indexes.json`과 대조 — 전부 존재. `in` 청크도 10개로 제한(`domain/shared/inQueryChunk.ts:5`) |
| 클라이언트와 서버가 계산을 각각 구현 | ❌ 양쪽 다 `domain/schedule/workCalculation`의 같은 함수를 호출. 이 저장소가 잘하고 있는 패턴 |
| 주거코치 편집이 버튼만 숨긴 권한 | ❌ UI + 서버(`requireAdmin`) + 탭 `adminOnly` + 핸들러 재검사로 3중 방어 |
| `onSnapshot` 에러 콜백 누락 | ❌ 서비스 계층 전수 확인 결과 누락 0건, cleanup도 전부 반환 |
| 리스트 key에 배열 인덱스 사용 | ❌ 전부 `id`/`date` 기반 |
| 순환 참조 | ❌ 0건 |
| `alert()` 잔재 | ❌ 0건. 파괴적 동작은 확인 대화 + 문구 타이핑 |
| 대상자·단가·시급 수정 시 캐시 미갱신 | ❌ 집계 함수들이 그 값을 입력으로 받지 않음 — bump 불필요가 맞음 |

## 부록 B — 정리 후보 (삭제 아님, 기록만)

LLM 4원칙 ③에 따라 **요청 범위 밖의 죽은 코드는 삭제하지 않고 기록만** 합니다.

- 미참조 export 상수: `PASSWORD_MAX_LENGTH`·`NAME_MAX_LENGTH`(`domain/access/signup.ts:10-11`),
  `MAX_CLIENT_BATCH_SIZE`(`domain/client/clientMutation.ts:7`),
  `TYPE_A_DAILY_BONUS_CAP_MINUTES`(`workCalculation.ts:10`),
  `CARE_COACH_MONTHLY_CAP_HOURS`(`voucherAutoFill.ts:38`), `AUDIT_LOG_RETENTION_DAYS`(`auditLog.ts:56`) 등
- 자기 모듈 안에서만 쓰이는데 export된 심볼 12건 (`services/pattern.service.ts:115,135` 등)
- 미참조 `interface`/`type` 약 55건 — §3.3의 타입 분리 후 자연히 정리됨
- 미사용 의존성 `clsx`

## 부록 C — 후속 과제 (이번 범위 밖)

진행(2026-11 재측정): 완료 3(2·4·5번) · 미착수 4.

| # | 항목 | 상태 |
| ---: | --- | --- |
| 1 | `MatrixView` 가상화 | 미착수 |
| 2 | 마이그레이션 `tsx` 러너 | ✅ 완료 — `tsx scripts/migrate-*.ts`가 `domain`을 직접 import한다 |
| 3 | 공휴일 변경 시 `bonusHours` 재계산 경로 | 미착수(절차는 문서화) |
| 4 | `HelpTip`·`InfoTip` 통합 | ✅ 완료(2026-11 3-1) — `components/ui/InfoTip` 하나가 용어집 항목과 자유 문구(`text`)를 모두 받는다. 바깥 닫기는 `components/ui/useDismissable` |
| 5 | 내비게이션 이중 정의 | ✅ 해소(2026-11 2-8) — 모바일 하단 탭도 `features/app-shell/navigation.ts`의 `buildBottomTabs`가 왼쪽 메뉴 정의에서 만든다 |
| 6 | `Modal` 포커스 트랩·스크롤 잠금 | 미착수 |
| 7 | 실행 취소 스택 동시 편집 덮어쓰기 | 미착수(설계상 한계로 문서화) |

아래는 처음 적은 그대로다.

- `MatrixView` 가상화 (130행 × 31열 = 4,030셀)
- 마이그레이션 스크립트를 `tsx` 러너로 전환해 `domain` 직접 import (§3.1 미러 해소)
- 공휴일 추가/삭제 시 기존 `bonusHours` 재계산 경로 부재 — 날짜 단위로 자동 재계산하는 경로는 여전히 없다.
  수단은 둘이다: 그 날짜 근무를 근무 창에서 다시 저장(서버가 지금 공휴일로 다시 계산)하거나,
  `npm run migrate:recalc-surcharge-break`(`.ts`, 전 기간 전체 재계산, 방문요양·방문목욕 제외)를 돌린다.
  공휴일 화면과 토스트가 이 사실을 안내하고, 절차는 `docs/development/operations-scenarios.md` 시나리오 6(2026-11, A6-006)
- `HelpTip` / `InfoTip` 2계열 통합 (기존 문서가 후속 과제로 남긴 항목)
- 데스크톱·모바일 내비게이션 정책 2중 정의 (`utils/navigation.ts` vs `features/app-shell/navigation.ts`)
- `Modal` 포커스 트랩·초기 포커스·스크롤 잠금 (접근성)
- 실행취소 스택의 동시 편집 덮어쓰기 (`useUndoStack.ts:35` — 버전 비교 없음, 설계상 한계로 문서화돼 있음)
