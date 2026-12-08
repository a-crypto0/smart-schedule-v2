# A5 calendar

> **기록(2026-10-29) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`와 `docs/설계-체계/`가, 발견 id의 처리는 `docs/종합분석-2026-10-28/발견사항-목록.md`가 정본이다.

> 측정: 2026-10-29 · 기준 커밋 `c27127a`(앱 코드는 master `35a8ee4`와 같음)
> 구성: 읽기 4묶음(에이전트 4명, Sonnet — 절감 모드: ① 보기·명령줄·일괄 패널 ② UnifiedCalendar·표 보기·시나리오·가져오기 ③ 훅(오케스트레이션)·바우처 제안·근무자 보기 ④ 하위 폴더·모달·도움말·루트) + 검증 1명 + 정리 1명
> 읽은 방식: `src/features/calendar` 소스 85개(11,453줄)를 모두 **정독**했다. 테스트 31개는 **제목만** 봤다(Grep).
> 재현은 저장소 밖 세션 임시 폴더(`scratchpad/a5/g1/`)에서 한 건만 했다 — 상단 메뉴의 "바깥 누르면 닫힘" 막 크기를 같은 CSS 구조의 최소 페이지로 Chromium에서 쟀다. 앱은 인증·에뮬레이터가 필요해 띄우지 않았고 나머지는 코드 읽기와 grep으로 확인했다. 저장소 파일은 고치지 않았다.
> 검증: Critical 후보가 0건이라 Critical 전용 검증은 대상이 없었다. Important 후보 27건(네 묶음 합)은 확정 3 · 하향 12(전부 Minor) · 중복 11 · 기각 1로 판정됐다.
> Minor·Info는 읽기 담당의 판정이고 검증을 거치지 않았다. 네 묶음이 같은 문제를 따로 적은 것은 하나로 합쳤고, 앞 단계 발견과 같은 것은 그쪽 ID로 넘겼다(§3 기각·중복).

## 1. 범위와 읽은 방식

| 묶음 | 범위 | 소스 파일 | 줄 | 테스트 파일(제목만) | 재현 |
| --- | --- | ---: | ---: | ---: | --- |
| ① 보기·명령줄·일괄 패널 | `components/` AgendaView · AiRosterRequestBox · AssignedClientFilterBar · AutoRosterPanel · BulkSchedulePanel · CalendarBulkPanels · CalendarCell · CalendarCommandBar · CalendarCommandMenus · CalendarEditModals · CalendarFilterBar · CalendarPrintHeader · CalendarScenarioPanels · CalendarSelectionBar · CalendarSummaryDock · CalendarViews | 16 | 2,924 | 3 | Chromium 최소 재현 1건(메뉴 막 크기) |
| ② UnifiedCalendar·표 보기·시나리오·가져오기 | `components/` UnifiedCalendar · MatrixView · DateActionMenu · DragHintBar · EmptyMonthBanner · MonthCopyPanel · MultiSelectFilter · PatternApplyPanel · ScenarioApplyModal · ScenarioBanner · ScenarioComparePanel · ScenarioPanel · ScheduleImportPanel · ServiceLegend · SummaryPanel | 15 | 2,741 | 2 | — |
| ③ 훅·바우처 제안·근무자 보기 | `components/` 훅 20개(`use*.ts(x)`) · VoucherAutoFillPanel · WorkerLegend · WorkerMonthSummaryView · WorkerScheduleViewer · scenarioPromotionRecovery | 25 | 2,725 | 11 | — |
| ④ 하위 폴더·모달·도움말·루트 | 루트 4(CalendarWorkspace · CalendarViewSwitch · CalendarMenuItem · calendarLaunch) · `modals/` 3 · `help/` 1 · `components/cards/` 4 · `components/helpers/` 14 · `components/summary/` 3 | 29 | 3,063 | 15 | — |
| **합계** | | **85** | **11,453** | **31** | |

- **읽지 못한 범위 소스 파일: 없음.** 85개를 네 묶음이 빠짐없이 끝까지 읽었다. 계획 §4 집계(85 / 11,453, 테스트 31)와 같다.
- **테스트는 제목만 봤다.** 본문은 열지 않았고 vitest·에뮬레이터 테스트는 이 단계에서 다시 돌리지 않았다. 테스트 공백은 제목과 import grep으로 판단했다.
- **재현**: ①이 `backdrop-filter`가 걸린 조상 안의 `fixed inset-0` 버튼 크기를 Chromium 1243으로 쟀다(조상에 backdrop-filter가 있으면 1000×60 = 상단 줄 크기, 없으면 1000×800 = 뷰포트). 검증자가 같은 스크립트를 다시 돌려 같은 값을 얻었다(A5-011).
- **범위 밖 부분 읽기**(호출 계약 확인용): domain(`scheduleExport`·`shared/csv/core`·`scenarioPromote`·`scenarioDiff`·`pairSupport`·`overlap`·`bulkSchedulePlan`·`aiRosterAdjustment`·`clientMonthSummary`·`scheduleFormValidation`·`access/permissions`·`roles`·`serviceRegistry`),
  services(`schedule`·`schedule-queries`·`todo`·`unit-price`·`ai-roster`·`settings`), server(`routes/schedules.ts`·`schedule-scenarios.ts`·`reports/monthly-usage.ts` 일부), `AppShell.tsx`, `globals.css`, `tests/e2e/calendar.emulator.spec.js`·`a11y.spec.js`.
- **읽지 않은 것**: `components/ui/Modal`(포커스 가두기·복귀·Esc — 모달의 포커스 관리는 확인하지 못했다), domain 계산 본문(carryover·summaryAggregation·workerMonthStats·monthlyAttribution, voucherAutoFill 255행 이후),
  서버 저장 트랜잭션 본문(A3 범위), `client-month-schedules.service.ts` 본문과 rules의 scheduleVersions 절(A4 범위).
- **이미 기록돼 다시 올리지 않은 것**: A1-008, A2-006·007·012·013·022·043, A3-003·023, A4-008·014·015. 화면 쪽에서 새로 확인한 사실은 §3 기각·중복과 §5에 보강으로 적었다.

## 2. 영역별 평가

점수는 읽기 담당이 매긴 10점 만점이다. 묶음마다 매긴 사람이 달라 영역 간 비교는 참고용이다.
검증에서 하향된 내용(A5-004~015, Important → Minor)은 점수에 반영돼 있지 않다. 칸 안의 ID는 정리 단계에서 최종 ID로 바꿔 적었다.

| 영역 | 설계 | 정확성 | 성능 | 테스트 | 점수/10 |
| --- | --- | --- | --- | --- | ---: |
| ① 보기 (`AgendaView`·`CalendarCell`·`CalendarViews`) | 자체 구독 없이 목록·버킷을 props로 받고 셀 memo·안정 핸들러·빈 버킷 공유로 리렌더를 줄인다. CalendarViews는 약 40개 props 중계(A5-051) | 월·목록 모두 공휴일 세션을 빼고 2인·미배정·조정 표시를 그린다. 목록의 오늘 스크롤·강조 카드·미선택 안내에 결함(A5-030~032) | 셀 memo는 유효하나 Set identity가 바뀌면 42칸이 함께 다시 그려진다. 표 보기 memo 무력(A5-037) | 컴포넌트 테스트 0건. 끌기 래퍼 중첩·날짜 칸 키보드 불가·체크박스 이름 없음(A5-045~047) | 6.5 |
| ① 명령줄·필터 (`CalendarCommandBar`·`CommandMenus`·`FilterBar`·`SelectionBar`·`AssignedClientFilterBar`) | 목적별 메뉴와 모드 토글을 메뉴 밖에 둔 구성이 깔끔하고 모바일 숨김이 `md:` 클래스로 일관된다. 팀 = 대상자 선택기 원칙을 지킨다 | 메뉴 바깥 클릭 막이 상단 줄 크기(A5-011), 현황 단추가 역할 무관(A3-003), 팀 단추가 선택을 덮어씀(A5-022), 선택 바 문구(A5-029) | 렌더 비용 문제 없음. 열린 메뉴가 keydown 리스너를 매 렌더 다시 단다(A5-044) | CalendarFilterBar만(팀 단독). 명령줄·메뉴·선택 바 0건, e2e는 Escape·표시 여부만 | 6 |
| ① 일괄·자동 생성 패널 (`BulkSchedulePanel`·`AutoRosterPanel`·`AiRosterRequestBox`·`CalendarBulkPanels`) | 조건 마운트 + dynamic import로 읽기 예산을 지키고 계획은 domain, AI·자동 생성은 시나리오로만 보낸다(C-062). 검증 조회 키를 내용 기반으로 고정 | 대상자 변경 뒤 지원인력 잔존(A5-006), 일괄 수정의 짝 표시 누락(A2-007), 이월 실패 차단은 있으나 재시도 없음(A5-009). 자동 생성은 원본 근무로 만들어 필터와 무관하게 정확 | contextKey 매 렌더 직렬화(A5-038), 관리자의 인력 선택마다 재조회(A5-039). 그 외 실행 시점·30초 캐시로 절제 | AutoRosterPanel·AiRosterRequestBox는 있으나 실패 분기 누락, BulkSchedulePanel 0건. 서랍 접근성 부재(A5-041) | 6 |
| ① 래퍼 (`CalendarScenarioPanels`·`CalendarEditModals`·`CalendarSummaryDock`·`CalendarPrintHeader`) | 얇은 조립 컴포넌트, 현황은 열릴 때만 마운트. PanelBackdrop 3벌·props 중계로 상태 소유는 UnifiedCalendar에 남는다(A5-051) | 읽기 담당은 문제 없음으로 봤다(미리보기 범위·주석 불일치만, A5-025). 다른 묶음이 현황 독에 `historicalLoading`이 빠진 것을 찾았다(A5-008). 인쇄 헤더의 `data-pdf-show`는 calendar-print.ts가 아직 쓴다 | 문제 없음 | 0건이나 로직이 적다 | 7.5 |
| ② UnifiedCalendar 오케스트레이션 (+`SummaryPanel`·`EmptyMonthBanner`) | 훅·뷰모델·패널 묶음 분리, 구독 스코프 키 고정. 624줄·import 50줄로 상한에 닿았고 props 중계가 크다(A5-051) | 2인 표시 전달·`?open=`·빈 달 안내·미선택 안내는 규칙대로. 현황 역할 무게이트(A3-003), 레이어를 무시하는 삭제·내보내기(A5-004), URL 대상자 무검증(A5-010) | 선택 전 근무 0·코치 레이어 게이트·포커스 재요청 없음을 지킨다. 시나리오 목록 상시 구독·무선택 이력 요청(A5-035) | UnifiedCalendar·useMonthDelete·useScenarioActions·useCalendarExport 0건. e2e는 렌더·2인 저장·전환만 | 6.5 |
| ② 표 보기 (`MatrixView`·`helpers/matrix`) | 빌더와 렌더가 분리돼 있고 저장된 축을 try/catch로 복원한다 | 공휴일 세션 미제외·읽기 전용에도 "눌러 수정" 안내(A5-024) | 비가상화에 더해 memo가 무력(A5-037) | 빌더 테스트만. 접근성(A5-048) | 5.5 |
| ② 시나리오 (`ScenarioPanel`·`Compare`·`Banner`·`ApplyModal` + `useScenarioActions`·`useScenarioWindows`) | 삭제 우선 diff 반영, 삭제 확인 서명, 중단 뒤 원본 복구, 팝업을 저장 전에 여는 처리 — 방어가 가장 촘촘한 구역 | 반영 경로는 짝 표시를 싣고 순서에 기대지 않는다. 복제가 대상자 축만 쓰는 점이 문서와 다르고(A5-007) 비교 패널은 선택 밖 대상자를 원본 0으로 비교(A5-026) | 목록 구독이 스냅샷 전체를 미리 받는다(A5-035) | ApplyModal·editor·recovery만. 오케스트레이션 0건 | 7.5 |
| ② 가져오기·일괄 채우기 (`MonthCopyPanel`·`PatternApplyPanel`·`ScheduleImportPanel`) | 계산은 domain 계획 함수, 검증 조회 축을 좁혔다. 한도 사전 검사·쓰기 payload·저장 코드가 세 곳에 복제(A5-053) | 새로 만드는 경로는 2인 표시를 만들지 않아 규칙에 맞다. 150건 초과 부분 반영(**A5-002**), 공백 겹침 오판(**A5-003**), CP949(A5-012), 조회 실패 폴백(A5-019) | 지난달 복사는 대상자 축으로 좁혀 읽는다. 무선택 패턴 적용의 전체 축은 의도(§3 기각) | 계획 함수 테스트만. 패널·청크 경계·인코딩 0건 | 5.5 |
| ② 공용 소컴포넌트 (`MultiSelectFilter`·`DateActionMenu`·`DragHintBar`·`ServiceLegend`) | 검색형 다중 선택이 서버 검색·팀 지름길을 한 컴포넌트로 묶고 입력이 멈춘 뒤에만 요청한다. 범례는 색 + 약어 글자 | 기능 문제 없음. DragHintBar 문구가 모바일에서 숨겨지는 모순(A5-055) | 디바운스·취소 정상 | MultiSelectFilter만(검색·초성·접근성 이름). Esc·`aria-controls` 약함(A5-044) | 7 |
| ③ 데이터 구독 훅 (`useCalendarData`·`useCoachClientLookup`·`useValidationClientScope`) | 스코프 내용 키로 identity 고정, 구독별 effect 분리, 레이어·소비처 열림 게이팅이 주석과 함께 명확하다 | 읽기 예산 규칙이 코드로 지켜진다. 이월 실패 후 재시도 불가(A5-009), 역할 무관 이월 요청(A3-003), 겸직 검증 스코프 `[]`(A2-012), sessionStorage try 밖(A4-014) | 의존성이 좁고 재구독 증폭 없음. 활성 패턴 전량 구독(A5-035) | 읽기 예산 6건 고정. 실패·역할 게이트·저장소 차단 공백 | 7 |
| ③ 뷰모델·필터·설정 훅 (`useCalendarViewModel`·`Filters`·`Preferences`·`Panels`·`Selection`·`BulkActions`·`LaunchAction`·`useCopyModifierKey`) | 그릴 값과 실행을 분리하고 개명 반영을 한 곳에서 처리한다. matchMedia는 effect 안 2곳뿐. 술어 복제(A5-007)·역할 필터 중복(A5-054)·죽은 플래그(A5-055) | 3축 정의가 정확하고 팀은 선택기로만 동작한다. 미선택 관리자의 패널 열림(A5-018), `?open=add` 미완료(A5-027), 사용자 구분 없는 저장값(A3-003 보강), `?clients=` 미검증(A5-010) | useMemo 의존성이 대체로 적절, 렌더 병목 없음 | viewModel·filters·selection은 있음. preferences·launchAction·bulkActions·소비처 계약 없음 | 7 |
| ③ 편집 훅 (`useCalendarDrag`·`useUndoStack`·`useMonthDelete`·`useCalendarExport`) | 쓰기 계약 필드만 보내고 서버가 재산출. 이동은 표시를 싣고 복사는 만들지 않는 규칙이 정확히 반영됐다 | 2인 표시 보존(이동·되돌리기·삭제 복구)은 정확. 이달 삭제 레이어(A5-004)·부분 실패(A5-005), 실행 취소(A5-016), 연간 한도 연도(A5-017), CSV 수식(A2-022) | 드래그 검증 조회를 날짜 ±1로 좁히고 api를 memo로 고정 | useUndoStack만. 드래그·이달 삭제·내보내기 0건 — 가장 큰 공백 | 6 |
| ③ 시나리오 훅 (`useScenarioEditor`·`useScenarioActions`·`useScenarioWindows`·`useInitialScenario`·`useAutoRosterScenario`·`scenarioPromotionRecovery`) | 편집(스냅샷·디바운스)과 반영을 분리했고 diff·삭제 먼저·서명·중단 차단·원본 복구까지 안전장치가 촘촘하다 | 달 전환 저장이 이전 달 스냅샷을 새 달로 쓴다(**A5-001**). 메모만 바꾼 편집 미반영(A2-013). 2인 표시는 복제·편집·반영·복구 모두 보존 | promoteScope가 갱신마다 diff를 다시 계산(O(n), 규모 작음). 반환 객체가 매 렌더 새 참조(A5-035) | editor 5·autoRoster 4·initial 1·recovery 3·ApplyModal 3. useScenarioActions·Windows·달 전환 공백 | 7 |
| ③ 바우처 조정 제안 (`VoucherAutoFillPanel`) | 입력 검증을 삭제보다 먼저, 삭제 → 저장 순서. 미선택 폴백(전체)과 접근성 구조가 자동 생성 패널보다 거칠다 | 전환 쓰기의 pairSupport 누락(A2-006), 미선택 시 전원 잔여 표시(A5-018), 실패 안내와 실제 동작 불일치(A5-009) | plan useMemo 적절 | 5건. 2인 표시·미선택 없음 | 5 |
| ③ 지원인력 근무표 열람 (`WorkerScheduleViewer`·`WorkerMonthSummaryView`·`WorkerLegend`) | 인력을 고르기 전에 읽지 않고 한 사람·한 달씩, 창이 열린 동안 재사용. 요청 키로 깜빡임을 막고 익명화는 서버가 한다 | 월·인력 전환 경합을 처리하고 오류·재시도·빈 상태가 있다 | 선택 전 0, 포커스 재요청 없음 | 2건. 초점 가두기·작은 글자(A5-041·A5-043)·오류 경로 공백 | 7 |
| ④ modals (`ScheduleModal`·`ScheduleForm`·`TodoModal`) | ScheduleForm(표시)·ScheduleModal(저장) 분리. 190줄 저장 흐름이 컴포넌트 안에 있고 끌기와 복제됐다(A5-052) | 짝 먼저 보내기·표시 해제 안내·공백 예외·이중 제출 잠금은 정확. 잔존 workerId(A5-006), 연간 한도 예외 미처리(A5-021), 담당 없는 대상자(A5-020), TodoModal(A5-013) | 검증 조회는 필요한 축만, 미리보기는 받은 근무로 계산 | ScheduleForm 2인 4건뿐. ScheduleModal·TodoModal 0건(e2e 1건) | 6 |
| ④ helpers (14개) | 순수 함수로 잘 분리됐다. 팀 선택기 파생·빈 달 안내·범위 선택·버킷 참조 안정. 필터 술어 공유는 없다 | 인쇄 이스케이프·월 경계·주차 매핑은 견고. monthCopy 공백 겹침 오판(**A5-003**) | 빈 버킷 공유로 memo 친화적. monthCopy O(n²)(A5-040) | 14개 중 12개. calendar-print·scenarioWindow·공백 케이스 없음 | 7 |
| ④ cards (4개) | memo + 얇은 카드, PairSupportBadge 공용. 팔레트가 카드 파일에 있다(A5-060) | 2인·2인?·익일·공백·조정됨 표시가 일관. 체크박스 이름 없음(A5-047) | 세 카드 모두 memo | 0건 | 7 |
| ④ summary (현황 패널) | Worker/Manager 분리와 VoucherTable 공유. ManagerSummaryPanel 324줄·IIFE·구독 직접·memo 없음(A5-036·A5-060) | 열 정의·합계 필터는 맞다(C-056). 시니어 하위 행 단위(A5-014), 로딩 중 부풀림(A5-008), 역할 무관 열림(A3-003) | 단가표를 접속마다 실시간 구독(A5-036) | 0건 | 5 |
| ④ help·루트 (`CalendarWorkspace`·`ViewSwitch`·`MenuItem`·`calendarLaunch`·`GlossaryModal`) | 분기는 `md:`와 matchMedia 2곳뿐, 하이드레이션은 AppShell의 인증 게이트로 안전. calendarLaunch는 만드는 쪽·읽는 쪽이 한 파일 | `?open=` 파싱·잘못된 날짜 방어는 정확. 중복 clients·summary 가드·open 정리 누락(A5-010·A5-027·A3-003). 용어집은 SERVICES 전체를 덮고 두명지원 용어가 현행과 일치 | 읽기 없음 | calendarLaunch·ViewSwitch 있음 | 8 |

## 3. 발견

Critical 0 · Important 3 · Minor 52 · Info 5 (합 60). 검증에서 하향된 12건은 상태 칸에 "하향"으로 적었다. 같은 심각도 안에서는 하향 건을 먼저, 나머지는 영향 순으로 놓았다.

| ID | 심각도 | 태그 | 위치 | 요약 | 제안 | 상태 |
| --- | --- | --- | --- | --- | --- | --- |
| A5-001 | Important | 정확성·테스트 | `src/features/calendar/components/useScenarioEditor.ts:64-78, 93-99` · `src/server/routes/schedule-scenarios.ts:190-196` | 시나리오를 편집한 직후(자동 저장 700ms 안)나 자동 저장이 실패한 상태에서 달을 넘기면, 대기 중이던 이전 달 스냅샷이 새 달의 year·month로 저장돼 시나리오가 다른 달로 옮겨진다. 그 달에서 열어 반영하면 선택 대상자의 그 달 실제 근무 전부가 삭제 후보가 된다(확인 체크박스 한 번으로 통과) | 세션에 year·month를 담아(열기·만들기 시점 값) flush가 세션의 달로 저장하고 달 전환 effect의 eslint-disable을 걷어낸다. 서버는 갱신 때 요청의 year·month가 기존 문서와 다르면 거부. 회귀 테스트: 편집 직후 다음 달로 rerender, 저장 실패 뒤 달 이동에서 saveScenario가 원래 달로 불리는지 | 확정(검증) · C-061 |
| A5-002 | Important | 정확성 | `src/features/calendar/components/MonthCopyPanel.tsx:227-238` · `PatternApplyPanel.tsx:213-226` · `ScheduleImportPanel.tsx:228-238` · `src/services/schedule.service.ts:279-302` | 지난달 복사·패턴 적용·CSV 가져오기가 150건을 넘는 계획을 그대로 `saveSchedulesBatch`에 넘긴다. 150건 청크마다 독립 요청이라 중간에 실패하면 앞 청크만 반영되고, 패널은 검증 조회를 다시 하지 않아 재시도가 이미 반영된 첫 청크와 겹쳐 거부된다. 안내는 오류 토스트 한 줄이다. 일괄 작성만 150건 초과를 미리 막는다 | 실패 때 `onProgress`로 반영된 건수를 알리고, 검증 조회를 다시 돌려 계획을 재계산한 뒤 이어서 적용(이미 들어간 것은 겹침으로 건너뜀). 150건을 넘으면 적용 전에 나눠 저장함을 알린다. 151건 경계·중간 청크 실패 테스트 | 확정(검증) · A3-049·A4-004 관련 |
| A5-003 | Important | 정확성·테스트 | `src/features/calendar/components/helpers/monthCopy.ts:116` · `src/domain/schedule/overlap.ts:92-101` (같은 방식: `domain/schedule/bulkSchedulePlan.ts:134` · `patternApply.ts:135` · `patternBudgetPlan.ts:194` · `domain/voucher/voucherAutoFill.ts:323` · `features/calendar/components/ScheduleImportPanel.tsx:129` · `useCalendarDrag.ts:102`) | 계획 단계의 근무자 겹침 검사가 공백(미배정, `workerId === "vacant"`) 근무를 예외로 두지 않는다. 서버(`schedules.ts:245`)와 근무 창(`ScheduleModal.tsx:270`)은 공백끼리의 겹침을 허용하므로, 서로 다른 대상자의 같은 시간 공백 근무가 지난달 복사·일괄 작성·패턴 적용·바우처 제안·CSV 가져오기·끌기에서 "겹침 N건 건너뜀"으로 조용히 빠진다 | 공백이면 근무자 축 검사를 건너뛰는 규칙(대상자 축은 유지)을 한 함수로 묶어 서버·근무 창·계획 함수가 공유. monthCopy·bulkSchedulePlan·patternApply 테스트에 "다른 대상자의 같은 시간 공백 2건이 모두 계획된다" 추가 | 확정(검증) · domain 계획 함수 포함(A2 범위 보강) |
| A5-004 | Minor | 정확성·문서 | `src/features/calendar/components/useMonthDelete.tsx:11-27, 64-71, 84-89` · `CalendarCommandMenus.tsx:219` · `useCalendarExport.ts:33-35, 52, 66` | 이달 삭제는 '근무'·'할 일' 표시 레이어를 보지 않는다. 레이어를 꺼서 화면에 없는 근무·할 일도 삭제 대상이 되고, 메뉴 설명("지금 화면에 보이는 근무만 지웁니다")과 달리 할 일도 지운다. 엑셀식 인쇄·CSV도 근무 레이어를 무시한다(주거코치 레이어만 반영). 레거시 시니어 공휴일 카운트 문서(`isPublicHolidaySession`)도 대상에 들고 되돌리기는 그 표시 없이 되살린다 | 이달 삭제·내보내기가 대상자·인력·바우처에 레이어까지 보는 공통 판정을 쓰거나, 꺼진 레이어의 건수를 확인창에 "화면에 안 보이는 N건 포함"으로 따로 적는다. 메뉴 문구를 실제 동작에 맞춘다. 필터 조합·레이어 단위 테스트 | 확정 · 하향(Important→Minor) · C-058 |
| A5-005 | Minor | 정확성 | `src/features/calendar/components/useMonthDelete.tsx:96-127` · `src/services/schedule.service.ts:272-277, 309-331` | 이달 삭제는 150건 청크마다 독립 요청인데, 중간에 실패하면 "삭제 중 오류가 발생했습니다."만 띄우고 되돌리기 스냅샷을 버린다. 몇 건이 지워졌는지 알리지 않고(`onProgress` 미사용), 진행 중 다시 누르는 것도 막지 않는다 | 실패 때도 지워진 건의 되돌리기를 남기고 "N건 삭제됨"을 알린다. 진행 중 잠금 | 확정 · 하향(Important→Minor) |
| A5-006 | Minor | 정확성 | `src/features/calendar/components/BulkSchedulePanel.tsx:149-160, 227-236, 310` · `src/features/calendar/modals/ScheduleModal.tsx:430-439, 448-458` | 일괄 작성과 근무 창에서 지원인력을 고른 뒤 대상자를 바꾸면, 새 대상자의 담당 목록에 없는 이전 지원인력 id가 상태에 남는다. 드롭다운은 "선택"으로 보이는데 저장 단추가 켜지고, 서버가 `invalid-assignment`로 거부해 "비활성 계정이거나 지원인력 역할이 없음"이라는 사실과 다른 문구가 뜬다. 잘못된 근무가 만들어지지는 않는다 | 대상자가 바뀌면 새 목록에 없는 `workerId`를 비우고(공백 제외), 저장 전 검증에 "배정 가능한 인력인지"를 넣는다. 대상자 A→B 변경 테스트 | 확정 · 하향(Important→Minor) |
| A5-007 | Minor | 모듈화·문서·주석 | `src/features/calendar/components/useMonthDelete.tsx:16-17, 64-67` · `MonthCopyPanel.tsx:92-99` · `useScenarioActions.ts:58-76` · `useCalendarFilters.ts:26-28` · `CLAUDE.md:288-296` | CLAUDE.md의 "인쇄·CSV·이달 삭제·시나리오 복제·지난달 복사가 `filteredSchedules`를 그대로 쓴다"가 코드와 다르다. 그대로 쓰는 것은 인쇄·CSV(와 일괄 수정 대상)이고, 이달 삭제·지난달 복사는 같은 3축 술어를 각자 복제했으며, 시나리오 복제는 대상자 축만 쓴다(반영이 대상자-월 전체를 대체하므로 의도). 지금 결과는 같지만 4번째 축을 넣으면 한 곳이 빠지기 쉽고 이를 잡는 테스트가 없다. 주석 두 곳("권한 필터까지 반영", "시나리오 복제·지난달 복사도 같은 값")도 틀렸다 | 순수 술어 `matchesCalendarFilter(schedule, {clientIds, workerIds, services})`를 두고 뷰모델·이달 삭제·지난달 복사가 함께 쓴다. 소비처 동치 테스트. CLAUDE.md를 소비처별로 고치고 시나리오 복제 예외를 적는다(§4.1 표) | 확정 · 하향(Important→Minor) · C-058 · 문서 |
| A5-008 | Minor | 정확성 | `src/features/calendar/components/CalendarSummaryDock.tsx:4-26` · `UnifiedCalendar.tsx:120, 547-559` · `useCalendarData.ts:184-219` · `summary/ManagerSummaryPanel.tsx:197-212` | 현황 패널에는 `historicalLoading`이 전달되지 않는다. 이월 이력을 받는 동안(초기 `[]`, 달을 바꾸면 이전 달 이력이 남음) 현황은 이력 없이 계산한 부풀린 배정·잔여를 경고 없이 보여 준다. CLAUDE.md가 실패에 대해 경고한 현상이 로딩 구간에 일시적으로 나온다 | `historicalLoading`을 현황 패널까지 넘겨 로딩 중에는 이월 포함 값을 "계산 중"으로 가리고, 키가 바뀌면 이전 이력을 쓰지 않는다 | 확정 · 하향(Important→Minor) · C-057 |
| A5-009 | Minor | 정확성·테스트 | `src/features/calendar/components/useCalendarData.ts:185, 207-217` · `VoucherAutoFillPanel.tsx:162` · `src/utils/scheduleHistoryCache.ts:97-102` | 이월 이력 조회가 한 번 실패하면 같은 키를 "받음"으로 표시해, 패널을 닫았다 열어도 다시 받지 않는다. 바우처 제안의 안내("패널을 닫고 다시 열어주세요")가 동작하지 않고, 저장 뒤 무효화 이벤트도 지운 캐시가 있을 때만 나가 깨우지 못한다. 달 이동·새로고침으로만 풀린다 | 실패 때는 키를 비워 다음 열기에서 재시도(같은 키 연속 실패는 백오프)하거나 소비처에 "다시 시도"를 준다. 안내 문구를 실제 동작에 맞춘다. 실패 후 재시도 테스트 | 확정 · 하향(Important→Minor) · C-057 |
| A5-010 | Minor | 정확성·보안 | `src/features/calendar/calendarLaunch.ts:25` · `components/useCalendarFilters.ts:26` · `src/domain/access/permissions.ts:183-193` · `components/useScenarioWindows.ts:16-22, 36-42` | 주소의 `?clients=`(시나리오 새 창 주소 포함)가 로드된 대상자 목록과 대조되지 않고 곧장 선택·구독 범위가 된다. 개수 상한·중복 제거도 없다. 담당 밖 id가 섞이면 쓰기가 이유 없이 막히고(`canWriteSelectedClient` false) 신호 청크가 거부될 수 있다. 화면 선택으로는 담당 밖 대상자를 고를 수 없어 A4-008이 재현되는 유일한 경로다. by-clients는 걸러 내고 "선택 해제"로 풀린다 | 대상자 목록이 로드된 뒤 `filterClients`를 열람 가능 대상자와 교집합으로 한 번 정리하고 알린다(주거코치 단독은 예외). 주소 파라미터는 중복 제거·상한 | 확정(교차 검사 없음) · 하향(Important→Minor) · A4-008 · B5 |
| A5-011 | Minor | 정확성·접근성·테스트 | `src/features/calendar/components/CalendarCommandMenus.tsx:93` · `CalendarCommandBar.tsx:106` · `tests/e2e/calendar.emulator.spec.js:89-117` | 근무표 상단 메뉴 4종(이달 채우기·인쇄 형식·⋯·모바일 더보기)의 "바깥을 누르면 닫힘" 막(`fixed inset-0`)이 `backdrop-blur-xl` 조상 안에 있어 상단 줄 크기로만 깔린다. 달력을 눌러서는 메뉴가 닫히지 않고 그 클릭은 날짜 칸·카드에 그대로 간다. Escape·같은 단추·상단 줄 빈 곳으로만 닫힌다 | 막을 포털(document.body)로 그리거나 메뉴가 열린 동안 document `pointerdown`으로 닫는다(또는 상단 줄의 backdrop-blur 제거). 바깥 클릭 Playwright 시험 | 확정(최소 재현) · 하향(Important→Minor) · A7 |
| A5-012 | Minor | 정확성 | `src/features/calendar/components/ScheduleImportPanel.tsx:81, 276` (같은 방식: `src/features/settings/components/HouseCoachRosterImportPanel.tsx:77` · `src/features/settings/hooks/useCsvPreview.ts:46`) | CSV 가져오기 세 곳이 `file.text()`(UTF-8)만 읽는다. 한국어 엑셀의 "CSV (쉼표로 분리)"(CP949)로 저장하면 머리글부터 깨져 "필수 열이 없습니다"로 전체가 거부되고, 원인(인코딩)은 안내되지 않는다. 내려받은 템플릿은 BOM UTF-8이다 | `TextDecoder("utf-8", {fatal: true})`가 실패하면 `euc-kr`로 다시 읽는 공통 헬퍼. 안내문에 "CSV UTF-8로 저장"을 적고 깨진 머리글이면 인코딩 힌트 | 확정(코드) · 하향(Important→Minor) · 사용자 영향 추정 · A6 |
| A5-013 | Minor | 정확성 | `src/features/calendar/modals/TodoModal.tsx:64-66, 144-150` · `components/UnifiedCalendar.tsx:250` | 사회복지사가 대상자를 2명 이상 고른 상태에서 할 일을 추가하면, 목록에는 첫 대상자가 선택돼 보이지만 상태는 빈 값이라 저장하면 "대상자를 선택해주세요."가 난다(빈 값 옵션은 관리자에게만 있다). 라벨은 "대상자 (선택)"이다 | 비관리자에게도 "선택" 자리표시 옵션을 두거나 1명이면 자동 선택. 라벨을 역할별로. TodoModal 테스트 | 확정 · 하향(Important→Minor) |
| A5-014 | Minor | 정확성·테스트 | `src/features/calendar/components/summary/summaryShared.tsx:91, 111-121` · `helpers/voucherTable.ts:56-63, 89` · `src/domain/client/clientMonthSummary.ts:110, 198` | 현황 표의 시니어 행은 단위가 "회"인데 그 아래 지원인력 하위 행(시간)에도 같은 단위를 붙여 12시간이 "12회"로 보인다. 금액·한도·잔여(상위 행)는 맞다 | 하위 행에 단위를 따로 두거나(시니어 하위 행은 h) 시니어는 하위 행을 숨긴다. VoucherTable 렌더 테스트(합계 필터·시니어 하위 행) | 확정 · 하향(Important→Minor) · C-056 |
| A5-015 | Minor | 테스트 | `src/features/calendar/components/`(useCalendarDrag·useMonthDelete·useCalendarExport·useScenarioActions·useScenarioWindows·useCalendarLaunchAction·useCalendarPreferences·BulkSchedulePanel·MonthCopyPanel·PatternApplyPanel·ScheduleImportPanel·EmptyMonthBanner·MatrixView·CalendarCommandBar·CalendarCommandMenus·CalendarCell·AgendaView·CalendarViews) · `modals/ScheduleModal.tsx` · `modals/TodoModal.tsx` · `components/summary/*` | 저장·삭제·반영을 하는 훅, 대량 쓰기 패널, 근무 창에 테스트가 없다(test·spec의 import 0건). 끌기·실행 취소·이달 삭제 되돌리기·근무 창 짝 먼저 전송의 2인 표시 처리, 이달 삭제·지난달 복사의 필터 동치, 세 패널의 151건 경계, 자동 생성 패널의 `historicalLoadFailed=true` 분기가 시험 밖이다. e2e도 이달 삭제·일괄 작성/수정·시나리오 반영·가져오기를 다루지 않는다. 소스 85개 중 테스트가 있는 것은 31개(helpers는 14개 중 12개)다 | §6 순서로: useMonthDelete → BulkSchedulePanel → useCalendarDrag·useUndoStack 페이로드 → useScenarioActions → 근무 창 저장 흐름(A5-052로 분리한 뒤) → 필터 소비처 계약 → AutoRosterPanel 실패 분기 | 확정 · 하향(Important→Minor) · A7 |
| A5-016 | Minor | 정확성 | `src/features/calendar/components/useUndoStack.ts:42-50, 62-63` · `modals/ScheduleModal.tsx:314-334, 377` | 실행 취소의 세 문제: ① 근무 창이 짝에 표시를 함께 건 편집은 편집한 근무의 이전 값만 쌓아, 되돌리면 짝이 혼자 표시된 채 남는다 ② 영구 실패(삭제됨·겹침) 항목을 맨 위에 되돌려 놓아 그 아래 항목에 닿을 수 없다 ③ 단축키 가드가 근무·할 일·코치 모달 3개뿐이라 현황·바우처·자동 생성 패널·근무표 열람 창 위에서도 Ctrl+Z가 서버에 되돌려 쓴다(그 사이 다른 사람의 수정도 덮음). 근무 창 삭제 확인문은 짝이 남는다는 말이 없다 | 짝의 이전 값도 같은 항목으로 묶어 복원, 영구 오류 항목은 버리거나 건너뛰기, 단축키는 열린 서랍·창이 없고 달력에 초점이 있을 때만 | 확정 |
| A5-017 | Minor | 정확성 | `src/features/calendar/components/useCalendarDrag.ts:133-149` | 돌봄코치 끌기 복사의 연간 한도 검사가 도착 날짜가 아니라 화면 연도를 쓴다. 12월 화면에서 이웃 칸(1월)으로 복사하면 다음 해 근무를 올해 한도로 판정한다. 이동은 연간 검사를 하지 않는다 | `Number(targetDate.slice(0, 4))`로 판정하고 연도가 바뀌는 이동에도 검사. 근무 창과 같은 함수로(A5-052) | 확정 |
| A5-018 | Minor | 정확성·테스트 | `src/features/calendar/components/VoucherAutoFillPanel.tsx:71-74` · `useCalendarBulkActions.ts:33-43` · `UnifiedCalendar.tsx:136-139` | 대상자를 고르지 않은 관리자가 바우처 조정 제안을 열면 패널이 전체 대상자를 대상으로 삼는데, 근무는 구독되지 않아 전원이 "잔여 = 월 배정 전체"로 보인다. 쓰기 항목은 생기지 않는다. 지난달 복사만 대상자 미선택을 막는다 | 미선택이면 패널을 "대상자를 먼저 선택" 안내로 대체(자동 생성 패널과 같게). VoucherAutoFillPanel 테스트 | 확정 |
| A5-019 | Minor | 정확성 | `src/features/calendar/components/MonthCopyPanel.tsx:42-44, 73-86, 291-293` · `helpers/monthCopy.ts:60-65` | 지난달 복사는 충돌 검증 조회가 실패해도 빈 목록으로 계획해 "겹침 0건"처럼 보이고 복사 단추가 열린다(패턴 패널은 화면 근무로 폴백). 2인 동시 지원 짝의 두 번째 근무는 표시가 지워져 이유 설명 없이 "겹침 건너뜀"으로만 집계된다. 저장은 서버가 다시 판정한다 | 조회 실패 시 경고하고 복사를 막거나 확인을 요구. 건너뛴 근무 중 원본이 2인 표시인 건수를 따로 적는다 | 확정 |
| A5-020 | Minor | 정확성 | `src/features/calendar/modals/ScheduleModal.tsx:296-331, 448-458` · `src/server/routes/schedules.ts:210-211` | 대상자에 `assignedStaffIds`가 없으면 근무 창은 전체 인력(자동 추천 포함)을 보여 주지만 서버는 비공백 인력을 모두 거부한다. 2인 지원으로 표시를 함께 거는 짝의 인력이 비활성·담당 제외면 고른 인력과 무관하게 묶음 전체가 "배정할 수 없습니다"로 실패하고 원인을 말하지 않는다 | 담당 없음을 화면에서 같은 규칙으로 안내하고, 짝 표시 실패는 "함께 지원하는 ○○ 근무를 표시하지 못했습니다"로 | 확정 · A3-023 관련 |
| A5-021 | Minor | 정확성 | `src/features/calendar/modals/ScheduleModal.tsx:200-217, 352-360` | 근무 창의 돌봄코치 연간 한도 조회(`fetchCareCoachAnnualSchedules`)가 try 밖이라 실패하면 오류 표시 없이 저장 단추만 풀린다(같은 단계의 검증 조회는 오류를 띄운다) | 같은 방식으로 catch해 폼 오류로 보이고 `handleSave`에 catch | 확정 |
| A5-022 | Minor | 정확성·테스트 | `src/features/calendar/components/CalendarFilterBar.tsx:76-80` · `helpers/teamGroups.ts` | 팀 단추가 대상자 선택 전체를 "완전히 선택된 팀들의 합집합"으로 덮어쓴다. 팀 A 전원 + 다른 팀의 개별 대상자를 고른 상태에서 팀 A를 풀면 개별 선택까지 사라지고, 팀이 없는 대상자는 어떤 팀 클릭에서도 사라진다. 테스트 6건은 팀만 고르는 경우뿐이다 | 토글한 팀의 대상자만 더하거나 빼고 나머지 선택은 보존. 혼합 선택 테스트 | 확정 |
| A5-023 | Minor | 정확성 | `src/features/calendar/components/useMonthDelete.tsx:62-76` · `UnifiedCalendar.tsx:314-318` · `useCalendarData.ts:81-92` | 이달 삭제가 로드 상태를 보지 않는다. 할 일은 월 필터 없이 거르므로 달을 바꾼 직후 이전 달 구독 결과가 섞일 수 있고, 근무가 아직 오지 않았으면 "근무 0건" 확인창과 "삭제 완료 · 되돌리기"가 나온다 | `schedulesLoaded`를 받아 로드 전에는 막고 할 일도 월 접두사로 거른다. 0건이면 확인창 없이 알림 | 추정 |
| A5-024 | Minor | 정확성 | `src/features/calendar/components/helpers/matrix.ts:34-52` · `MatrixView.tsx:84, 120-143` | 표 보기는 시니어 공휴일 자동 카운트 문서(`isPublicHolidaySession`)를 거르지 않아 월 달력·목록과 달리 시간 칸·합계에 섞이고(옛 데이터 한정), 읽기 전용 사용자에게도 "시간을 누르면 수정할 수 있습니다"를 보여 준다 | `buildScheduleMatrix`에서 제외 + 테스트, 읽기 전용이면 안내 문구 변경 | 확정 · A2-030 관련 |
| A5-025 | Minor | 정확성·주석 | `src/features/calendar/components/CalendarEditModals.tsx:23-24, 43-50` · `modals/ScheduleModal.tsx:43, 99-151, 223` · `components/useCalendarViewModel.ts:91` | 근무 창의 가산 일 4h 캡·2인 짝·시니어 회차 미리보기가 달력이 구독한 선택 대상자의 이번 달 근무만 본다. 같은 지원인력의 선택 밖 대상자 근무는 반영되지 않아 미리보기가 실제(서버 재배분)와 다를 수 있다. prop 주석도 두 곳이 다르다("가산 4h 캡 미리보기" vs "돌봄코치 연간 합산용") | 미리보기 근거가 "화면에 불러온 근무"임을 폼에 밝히거나 선택 밖 대상자를 고르면 미리보기를 끈다. 주석 통일 | 확정(범위) · 사용자 영향 추정 |
| A5-026 | Minor | 정확성 | `src/features/calendar/components/ScenarioComparePanel.tsx:48-72` · `UnifiedCalendar.tsx:604` · `useScenarioActions.ts:101-106` | 시나리오 비교 패널은 현재 선택 밖의 시나리오 대상자를 "원본 0 → 시나리오 N"으로 비교해 추가 건수가 부풀어 보인다. 반영 모달은 같은 상황을 `missingClients`로 막는데 비교 패널에는 경고가 없다 | 비교 패널에도 `missingClients` 경고를 띄우거나 스냅샷 대상자 기준으로 원본을 읽는다 | 추정 |
| A5-027 | Minor | 정확성 | `src/features/calendar/components/useCalendarLaunchAction.ts:46-64` · `calendarLaunch.ts:34-41` | `?open=add`로 들어왔는데 고른 대상자가 담당이 아니면 효과가 끝나지 않고 주소의 `open=add`도 남아, 나중에 선택을 담당 대상자로 바꾸는 순간 근무 추가 창이 갑자기 열린다 | 대상자 목록이 도착한 뒤 한 번 평가해 열지 못하면 `finish()`로 주소를 정리 | 추정 |
| A5-028 | Minor | 정확성 | `src/features/calendar/components/ScheduleImportPanel.tsx:73-181, 193-208, 284` · `src/domain/schedule/scheduleExport.ts:10` | CSV 가져오기의 잔손질: ① "기존 근무와 겹쳐 제외"가 파일 안 앞 행과의 겹침도 포함 ② 검사 중에도 파일 입력이 열려 있어 연달아 고르면 앞 결과가 뒤를 덮을 수 있음 ③ 하드 일일 한도 사전 검사가 기존 근무를 넣지 않음(시니어만 해당, 서버가 거부) ④ 내보낸 CSV의 "2인지원" 열을 읽지 않아 되가져오면 짝의 두 번째가 겹침으로 빠지고 설명이 없음 | 문구 수정, 검사 중 입력 비활성, 한도 사전 검사에 기존 근무 포함, 2인 짝 행은 따로 분류해 안내 | 확정 |
| A5-029 | Minor | 정확성 | `src/features/calendar/components/CalendarSelectionBar.tsx:38-42` · `BulkSchedulePanel.tsx:277, 379` · `UnifiedCalendar.tsx:196, 205, 209-213` · `useCalendarSelection.ts:105-120` | 근무 카드만 골랐을 때 일괄 패널 머리글이 "0일 선택"이고, 선택 바의 "일괄 수정 (고른 N건)"의 N은 필터로 가려진 카드까지 센 수라 실제 수정 대상 수와 다르며, Ctrl+Enter는 카드만 골라도 저장할 수 없는 빈 "일괄 작성"을 연다. 2인 짝을 건너뛸 때는 "기존 근무와 겹쳐 N건 건너뜀"이라고만 말한다(A2-007) | 카드 선택이면 머리글을 "고른 근무 N건"으로, 라벨은 실제 대상 수로, 단축키는 카드만 골랐으면 수정 패널을 연다 | 확정 |
| A5-030 | Minor | 정확성 | `src/features/calendar/components/AgendaView.tsx:74-81, 107-125` | 지원인력 강조 카드가 다른 달을 보면 오늘 근무가 있어도 "오늘 근무 0건·이번 달 남은 근무가 없습니다"라고 말하고, "다음 근무"는 현재 시각이 의존성에 없어 탭을 열어 둔 채 시간이 지나도 끝난 근무로 남는다 | 보는 달이 현재 달일 때만 카드를 보이고, 현재 시각을 분 단위 상태로 올려 의존성에 넣는다 | 확정 |
| A5-031 | Minor | 정확성 | `src/features/calendar/components/AgendaView.tsx:84-86, 93-102` · `CalendarViews.tsx:110` · `useCalendarPreferences.ts:114-124` | 목록 보기의 "오늘로 스크롤"이 로딩 중에 마운트되면 동작하지 않고(의존성 `[monthPrefix]`뿐), 오늘이 없는 달로 가면 이전 달의 스크롤 위치가 남는다. 지원인력의 기본 보기가 목록이라 첫 진입이 대개 로딩 중이다 | 의존성에 `isLoading`을 더하고 오늘 섹션이 없으면 맨 위로 | 확정 |
| A5-032 | Minor | 정확성 | `src/features/calendar/components/AgendaView.tsx:127-134` · `CalendarViews.tsx:108-135, 174-186` · `MatrixView.tsx:91` | 사회복지사·관리자가 대상자를 고르기 전 목록 보기를 열면 "표시할 일정이 없습니다"만 나온다. 월 보기는 "먼저 대상자를 선택하세요"와 단추를, 표 보기는 "대상자 필터를 확인해주세요"를 보여 준다 | AgendaView에도 `showClientPicker` 안내를 넘긴다 | 확정 |
| A5-033 | Minor | 정확성·주석 | `src/features/calendar/components/useCalendarPreferences.ts:84-97` · `summary/summaryShared.tsx:31-33` · `CalendarSummaryDock.tsx:27` | 현황 패널은 md(768px)부터 사회복지사에게 자동으로 열리지만 오른쪽 도킹은 xl(1280px)부터라, 768~1279px 화면에서는 첫 방문마다 달력을 덮는 오버레이로 열린다(자동 열림은 저장되지 않아 반복) | 자동 열림 기준을 xl로 올리거나 md~xl에서는 열지 않는다. 주석 정정 | 확정 |
| A5-034 | Minor | 보안 | `src/features/calendar/components/AiRosterRequestBox.tsx:35-36, 61-66` · `src/services/ai-roster.service.ts:25` | AI 조정 요청은 지원인력이 200명 이하이면 관련 인력이 아니라 활성 지원인력 전원의 이름·id를 Gemini로 보낸다. 200명 초과 분기(관련 인력만)는 따로 있는 30명 제한 때문에 사실상 도달하지 않는다. 화면 문구가 "지원인력 후보의 이름"을 밝히고, 응답은 후보 id로 검증하며 직접 저장은 없다 | 항상 관련 인력 ∪ 요청문에 이름이 나온 인력만 보낸다(분기 삭제) | 확정 · A4-027 · B5 |
| A5-035 | Minor | 최적화 | `src/features/calendar/components/useScenarioEditor.ts:86-91` · `UnifiedCalendar.tsx:124` · `useCalendarData.ts:137-150, 178-219` · `useScenarioActions.ts:76, 119, 153` | 그리기 전에 걸리는 구독·요청: 시나리오 목록(스냅샷 전체 포함)은 편집자에게 패널을 열기 전부터 월마다 구독되고, 현황이 기본 열림인 사회복지사는 대상자를 고르기 전에도 이월 이력을 요청하며, 활성 패턴은 선택과 무관하게 구독된다. 할 일 레이어 구독(A4-015)도 같은 성격이다. 문서 수가 적어 읽기 예산 영향은 작다. `useScenarioEditor` 반환 객체가 매 렌더 새 참조라 그것에 기대는 useCallback이 무의미하다 | 시나리오 목록은 패널을 열거나 `initialScenarioId`가 있을 때만, 목록은 건수 요약만. `loadHistorical`에 대상자 선택 조건. 패턴은 선택 대상자·패널 기준. 반환 객체 useMemo | 확정(구독 조건) · 영향 추정 · A4-015 · B4 |
| A5-036 | Minor | 최적화·모듈화 | `src/features/calendar/components/summary/ManagerSummaryPanel.tsx:40-43, 139-278` · `src/services/unit-price.service.ts:12-25` · `components/UnifiedCalendar.tsx:548-559` | 현황 패널이 열릴 때마다 전원이 같은 단가표를 실시간 리스너로 읽는다(사회복지사는 기본 열림이라 접속마다, 장기요양이 없어도). 읽기 예산 규칙 3("전원이 똑같이 읽는 데이터는 1건으로")과 다르다. 패널·카드에 memo가 없고 `onClose`가 매 렌더 새 함수라, 대상자를 많이 펼치면 부모 렌더마다 카드 전체가 다시 그려진다 | 단가표를 연 1문서 파생 요약이나 1회 조회 + 세션 캐시로. 대상자 카드 memo 분리, onClose useCallback, 구독은 훅으로 | 추정 · B4 |
| A5-037 | Minor | 최적화 | `src/features/calendar/components/CalendarViews.tsx:143` · `MatrixView.tsx:28-46, 111-153` | 표 보기에 매 렌더 새 배열(`schedules.filter(...)`)을 넘겨 MatrixView의 useMemo가 늘 무효이고 MatrixView는 memo도 아니라, 메뉴 열기·모달·선택 등 UnifiedCalendar의 모든 리렌더에 130행 × 31열을 다시 계산·렌더한다(가상화 이전의 문제) | 월로 자른 목록을 뷰모델 useMemo로 만들거나(`buildScheduleMatrix`가 이미 월로 거름) `.filter`를 지우고, MatrixView를 memo로 | 확정 · CLAUDE.md 남은 과제 3 · B4 |
| A5-038 | Minor | 최적화 | `src/features/calendar/components/AutoRosterPanel.tsx:111` | `contextKey`가 useMemo 없이 매 렌더 근무·인력·대상자·이력 전체를 `JSON.stringify`한다(담당 15명 월 ≈900건이면 수백 KB). 패널이 열린 동안 UnifiedCalendar가 리렌더될 때마다 반복되고 AiRosterRequestBox effect의 의존성이 된다 | 참조에 의존하는 세대 카운터 effect로 바꾸거나 키를 useMemo로 | 확정 · B4 |
| A5-039 | Minor | 최적화 | `src/features/calendar/components/BulkSchedulePanel.tsx:100-139` | 검증 스코프가 없는 관리자는 일괄 작성에서 지원인력을 바꿀 때마다 같은 구간의 대상자 축·인력 축을 처음부터 다시 읽는다(`axesKey`에 `form.workerId`). 사회복지사는 스코프 키가 고정이라 재조회가 없다(의도). 관리자 수가 적어 급하지 않다 | 인력 축만 새로 읽어 합치거나 (인력, 구간) 단위로 캐시 | 확정 · B4 |
| A5-040 | Minor | 최적화 | `src/features/calendar/components/helpers/monthCopy.ts:97-106` · `MonthCopyPanel.tsx:100-111` | 지난달 복사 계획이 원본 한 건마다 계획 전체를 다시 slots로 map해 O(n²) 객체를 만들고, 공휴일 건너뛰기·필터를 바꿀 때마다 다시 돈다. 관리자가 전 대상자를 고르면 수천만 객체가 될 수 있다(실측 없음) | slots를 한 번 만들고 새 계획을 push로 증분 갱신 | 추정 · B4 |
| A5-041 | Minor | 접근성 | `src/features/calendar/components/BulkSchedulePanel.tsx:274-280, 390` · `AutoRosterPanel.tsx:215-219` · `PatternApplyPanel.tsx:233` · `CalendarBulkPanels.tsx:56-58` · `CalendarScenarioPanels.tsx:45-50` · `VoucherAutoFillPanel.tsx:149-230` · `WorkerScheduleViewer.tsx:72-76, 109-181` | 오른쪽 서랍 패널 8종(일괄·자동 생성·가져오기·복사·패턴·바우처·시나리오·비교)에 dialog 역할·Escape 닫기·열 때 초점 이동·닫을 때 복귀가 없어 Tab이 뒤 달력으로 샌다. 닫기 단추는 패널마다 다르고 일괄·패턴의 `×`는 이름·44px 영역이 없다. 저장 중에도 막·×로 닫힌다. 근무표 열람 창은 dialog 역할은 있지만 초점 가두기·복귀가 없다 | 공용 Drawer/Dialog 껍데기(role=dialog·aria-modal·Escape·초점 이동/복귀·44px 닫기)로 통일하고 PanelBackdrop 3벌을 합친다 | 확정 · A6 |
| A5-042 | Minor | 접근성 | `src/features/calendar/components/summary/summaryShared.tsx:68, 74` · `summary/ManagerSummaryPanel.tsx:152, 182-209` · `summary/WorkerSummaryPanel.tsx:43, 62` · `cards/TodoCard.tsx:8-19` · `WorkerMonthSummaryView.tsx:23` · `ScenarioComparePanel.tsx:114, 137` · `VoucherAutoFillPanel.tsx` · `AutoRosterPanel.tsx` | 12px 안팎 글자를 AA(4.5:1) 미만 대비로 그리는 곳이 많다: 잔여·가산·이월·금액 수치(green-600 약 3.3:1, amber-600 약 3.2:1, indigo-400 약 3.0:1 등), 회색 400 안내문(약 2.5:1), 할 일 카드 시간(lime 약 3.0:1). 핵심 수치(남은 시간)가 여기에 든다. 색만으로 구분하지는 않는다 | 수치는 -700 계열이나 대비가 검증된 토큰, 안내문은 `text-muted-foreground`·12px 이상 | 확정 · A6 |
| A5-043 | Minor | 접근성 | `src/app/globals.css:196-275` · `src/features/calendar/components/WorkerScheduleViewer.tsx:166-172` | 모바일 7열 월 그리드(칸 약 45~50px)에서 컨테이너 쿼리가 근무 카드 글자를 8~10px까지 줄인다. 지원인력은 기본이 목록 보기라 덜하지만 사회복지사 모바일과 월 보기를 저장한 사용자는 이 화면을 본다. 근무표 열람 창의 모바일 칸도 10px이고 대상자를 색 점·툴팁으로만 구분한다 | 모바일 월 보기는 건수 점 + 고른 날 목록 방식이나 최소 12px. 칸에 대상자 약어를 글자로 | 추정 · A6 |
| A5-044 | Minor | 접근성 | `src/features/calendar/components/CalendarCommandMenus.tsx:72-103` · `DateActionMenu.tsx:57-63, 74-95` · `MultiSelectFilter.tsx:61, 100-107, 131-135, 183` | 메뉴 계열의 키보드 계약이 약하다: 상단 메뉴는 `role="menu"`/`menuitem`을 쓰면서 화살표 이동·열 때 초점·닫을 때 복귀가 없고(keydown 리스너를 매 렌더 다시 단다), 날짜 메뉴·다중 선택은 Escape로 닫히지 않고 `aria-haspopup`·`aria-controls`가 없다(`useId`로 만든 `listId`는 아무도 참조하지 않음). 목록 단추 높이는 32px다 | 상단 메뉴는 disclosure(aria-expanded)로 단순화하거나 roving tabindex 구현. Escape·초점 관리·`aria-controls` 연결, onClose는 useCallback | 확정 |
| A5-045 | Minor | 접근성 | `src/features/calendar/components/CalendarCell.tsx:60-76` · `UnifiedCalendar.tsx:100-103` | 끌기 카드 래퍼가 dnd-kit 속성으로 `role=button tabIndex=0`이 되는데 안쪽 카드도 `<button>`이라 조작 요소가 중첩되고 카드마다 탭이 두 번 걸린다. 키보드 센서가 없어 첫 정지에서 Enter·Space는 아무 일도 하지 않는데, 스크린리더에는 "스페이스바로 집어 들 수 있다"는 기본 안내가 읽힌다 | 래퍼의 role·tabIndex를 덮어쓰고 안내문을 비우거나 KeyboardSensor를 켠다 | 확정 |
| A5-046 | Minor | 접근성 | `src/features/calendar/components/CalendarCell.tsx:96-102, 133-143` | 날짜 칸은 클릭만 되는 div이고 역할 없는 요소에 `aria-selected`가 붙어 있다. 키보드로는 초점 때 나타나는 `+`(근무 추가)만 쓸 수 있고 날짜 메뉴(할 일·주거코치 추가)와 범위 선택에 닿을 수 없다 | `role="gridcell"`·tabIndex·Enter/Space 처리, 또는 aria-selected를 빼고 선택 상태를 aria-pressed 단추로 | 확정 |
| A5-047 | Minor | 접근성 | `src/features/calendar/components/AgendaView.tsx:195-197, 213-220` · `cards/TodoCard.tsx:68-76` · `cards/ScheduleCard.tsx:45, 66-68` · `src/features/calendar/CalendarViewSwitch.tsx:28-35` | 할 일 완료 체크박스(목록·카드)에 접근성 이름이 없고 카드 쪽은 12px다. 경고 배지 "!"는 기호뿐이고, 근무 카드의 "조정됨"·"짝 없음"은 테두리·툴팁에만 있으며 모달을 여는 단추가 `aria-pressed`를 쓴다. 보기 전환의 `aria-label`은 role 없는 div에 걸려 있고 모바일 전환 단추는 32px다. 읽기 전용(지원인력)의 근무 단추는 `disabled`라 키보드로 건너뛴다 | 체크박스 `aria-label`·최소 24px, 배지 `aria-label`, 상태는 sr-only 글자, 전환 그룹 `role="group"`·44px, 읽기 전용은 `aria-disabled` | 확정 |
| A5-048 | Minor | 접근성 | `src/features/calendar/components/MatrixView.tsx:67-82, 94-109, 126-143` | 표 보기의 축 전환 단추에 선택 상태(aria-pressed)가 없고, 근무 칩의 대상자·인력·미배정·조정됨이 title과 테두리에만 있으며, 사람이 130행인데 날짜 머리글이 세로 스크롤에서 고정되지 않는다. table에 caption·scope가 없다 | aria-pressed, 칩 aria-label, 미배정 글자 병기, thead sticky, caption | 확정 |
| A5-049 | Minor | 접근성 | `src/features/calendar/components/useMonthDelete.tsx:103-124` | 이달 삭제의 되돌리기가 10초짜리 토스트 안의 작은 밑줄 글씨 하나뿐이고, 토스트가 사라지면 스냅샷도 사라진다. 수백 건 삭제의 유일한 복구 수단치고 고령 사용자에게 짧고 작다 | 달력 위 고정 바에 "방금 삭제한 N건 되돌리기"를 닫을 때까지(최소 60초) 두고 단추 규격 사용 | 확정 |
| A5-050 | Minor | 접근성·청소 | `src/features/calendar/components/AutoRosterPanel.tsx:264-279, 283, 295, 303, 372` · `AiRosterRequestBox.tsx:115-117` | 자동 생성 패널의 1안/2안 선택이 테두리·배경 색으로만 구분되고(aria-pressed 없음), "시나리오 새 창에서 검토" 단추가 서로 다른 일(자동 생성 안 / AI 안)을 하는 두 곳에 같은 이름으로 있다 | aria-pressed와 체크 표시, 단추 이름을 "자동 생성 안으로…"/"AI 안으로…"로 구분 | 확정 |
| A5-051 | Minor | 모듈화·청소 | `src/features/calendar/components/UnifiedCalendar.tsx:3-54, 60-624` · `CalendarBulkPanels.tsx:56-58` · `CalendarScenarioPanels.tsx:45-47` · `CalendarSummaryDock.tsx:30` · `CalendarViews.tsx:18-65` · `src/architecture/architecture-boundaries.test.ts:269` | UnifiedCalendar가 624줄·import 50줄로 화이트리스트 상한 625에 한 줄 남았다. 분리 컴포넌트는 props 중계에 그친다(CalendarViews 약 40, CalendarBulkPanels·CalendarScenarioPanels 약 30, CalendarCommandBar 28). PanelBackdrop이 3벌(미묘하게 다름)이고, `user`와 `userUid`, `filterClients`와 그 별칭을 함께 넘기며, `showWorkerSchedule`·`bulkMode`·`copyToggle`이 `useCalendarPanels` 밖에 있다. 훅 20개가 `components/`에 섞여 있다 | 패널 열림·인자를 패널별 객체로 묶는 훅(useCalendarPanels 확장)과 렌더 셸로 나누고 훅은 `hooks/`로. PanelBackdrop은 `components/ui` 한 벌. 줄 수 상한을 낮추는 쪽으로 래칫 | 확정 · A7 |
| A5-052 | Minor | 모듈화·테스트 | `src/features/calendar/modals/ScheduleModal.tsx:155-346` · `components/useCalendarDrag.ts:130-148` | 근무 창의 저장 검증 흐름(연간 한도·시니어·일일 한도·겹침·짝 계획·묶음 저장)이 컴포넌트 안 190줄 함수이고, 같은 규칙이 끌기에 따로 복제돼 문구가 이미 갈라졌다("연간 한도 N시간을 초과합니다. (남은 시간 …)" vs "연간 한도 Nh를 초과합니다."). 이 흐름의 단위 테스트는 없다(2인 지원은 에뮬레이터 e2e 1건) | 순수 `validateScheduleSave` + `useScheduleSave` 훅으로 나눠 근무 창·끌기가 공유하고, 짝 먼저 전송·되돌리기·한도 분기를 단위 테스트로 고정 | 확정 · C-060 |
| A5-053 | Minor | 모듈화·청소 | `src/features/calendar/components/MonthCopyPanel.tsx:161, 170-224` · `PatternApplyPanel.tsx:192-211` · `ScheduleImportPanel.tsx:109-165, 187-227` · `src/types/schedule.ts:30-40` · `src/services/schedule.service.ts:264-265` | 세 패널이 쓰기 계약(`ScheduleWriteInput`)에 없는 필드(이름·시간·가산·`createdBy` 등)를 만들어 보내고 `Omit<Schedule,"id">` 타입으로 가린다(`createdBy`는 서버가 무시해 동작하지 않는 코드). 일일 한도 사전 검사도 `workerId` 축으로만 세 곳에 복제돼, 기관 서비스의 대상자 축 규칙(`matchesDailyLimitScope`)과 갈라질 자리다 | 세 패널이 `ScheduleWriteInput`만 만들고, 한도 사전 검사는 domain 공용 함수로, 저장·토스트·청크 처리는 훅 하나로(A5-002와 함께) | 확정 |
| A5-054 | Minor | 모듈화 | `src/features/calendar/components/useCalendarViewModel.ts:97-108` · `useScenarioActions.ts:58-70` | 역할별 가시 근무 필터(admin 전체 / 순수 지원인력 본인 / 그 외 열람 가능 대상자)가 두 곳에 같은 분기로 복사돼 있다. 한쪽만 고치면 화면과 시나리오 복제 범위가 어긋난다 | domain/access에 `filterSchedulesForUser`를 두고 공유(A2-012 수정과 함께) | 확정 |
| A5-055 | Minor | 주석·청소 | `src/features/calendar/components/DragHintBar.tsx:7, 11` · `ScenarioPanel.tsx:44-47, 77` · `useCalendarExport.ts:19` · `useCalendarViewModel.ts:100, 114, 183` · `useMonthDelete.tsx` · `useValidationClientScope.ts:14` · `SummaryPanel.tsx:11-16` · `summary/WorkerSummaryPanel.tsx:97-98` · 1행 경로 주석이 없는 5개 파일 | 낡은 문구·주석과 죽은 코드: DragHintBar는 `hidden md:flex`인데 "휴대폰은 카드를 길게 누른 뒤 이동"이라 말하고, 시나리오 이름 예시에 한자 "案"이 있으며, 시나리오 만들기가 실패해도 입력한 이름을 지운다. `printTimeOnly`(실제는 지원인력 1명일 때인데 "대상자 1명"), "admin/coach: 모든 일정"(coach는 해당 없음), "null은 admin·coach"(coach는 `[]`), SummaryPanel의 "주거코치도 관리 뷰"가 사실과 다르다. 상수 `todoColorByClient = true`가 19곳에 전달되고, `useMonthDelete`에는 같은 배열이 두 이름으로 넘어가며, WorkerSummaryPanel 끝에 고아 주석이 있다. scenarioPromotionRecovery·WorkerScheduleViewer·useAutoRosterScenario·useInitialScenario·useScenarioWindows에 1행 경로 주석이 없다 | 문구·주석을 사실에 맞추고 이름 초기화는 성공 때만, 죽은 플래그·중복 인자 삭제, 경로 주석 추가 | 확정 |
| A5-056 | Info | 문서·정확성 | `src/features/calendar/components/UnifiedCalendar.tsx:101-104, 194` · `CalendarSelectionBar.tsx` · `useInitialScenario.ts` · `ScenarioBanner.tsx:47-51` · `DragHintBar.tsx:11` | 모바일 숨김은 진입점의 CSS(`md:`)뿐이다. 선택 바·일괄 패널은 폭 조건이 없어 좁힌 창에서 Shift+클릭으로 열리고, `?scenario=` 주소로는 폭과 무관하게 시나리오가 열리며 배너의 "실제로 적용"에 `md:` 숨김이 없다. 단건 끌기 이동(터치 길게 누르기 250ms)은 모바일에서도 켜져 있는데 CLAUDE.md는 이를 적지 않는다 | 의도라면 CLAUDE.md에 "단건 끌기는 모바일에서도 가능, 일괄 작업·시나리오 적용은 md 이상"을 적고, 배너의 적용 단추를 `hidden md:inline-flex`로 | 추정 · 문서 |
| A5-057 | Info | 청소 | `src/types/schedule.ts:21` · `src/features/calendar/components/AgendaView.tsx:79` · `CalendarCell.tsx:93` 외 17곳 | 시니어 공휴일 자동 카운트 표시(`isPublicHolidaySession`)를 만드는 코드가 src에 없는데 읽는 곳은 17곳 이상이다. 옛 데이터가 남아 있을 수 있어 운영 DB를 확인한 뒤 정리해야 한다 | DB 점검 → 없으면 소비처 정리, 있으면 마이그레이션 후 제거 | 추정 · A2-010·A2-030 |
| A5-058 | Info | 정확성 | `src/features/calendar/components/summary/summaryShared.tsx:37-39` · `summary/ManagerSummaryPanel.tsx:171-176, 233-246` | 현황 표시의 사소한 점: `fmt`가 소수 1자리로 줄여 30분 격자가 아닌 서비스의 1.25h가 "1.3h"로 보이고, 이월 실패 때 활동지원은 각주 제목만 남으며, 금액 서식이 기본 로케일에 의존한다 | 비격자 서비스는 소수 2자리(또는 분 단위), noteRows에 실패 조건 반영, `toLocaleString("ko-KR")` | 추정 |
| A5-059 | Info | 정확성 | `src/features/calendar/components/helpers/calendar-print.ts:47, 95-182` · `helpers/calendar-legacy-print.ts:6-10, 71-86` | 인쇄 경로 점검: 엑셀식 인쇄는 사용자 문자열을 모두 escapeHtml로 감싸고(테스트 있음) 달력형 인쇄의 innerHTML 복제는 React가 이스케이프한 DOM이라 안전하다. 다만 달력형 인쇄가 화면 스타일을 바꾼 뒤 `await` rAF 두 번을 try/finally 밖에서 기다려, 백그라운드 탭에서 rAF가 멈추면 복원 코드에 닿지 못할 수 있다 | 스타일 변경 이후 전체를 try/finally로 감싸고 calendar-print.ts에 jsdom 테스트 | 추정 |
| A5-060 | Info | 모듈화·청소 | `src/features/calendar/components/cards/TodoCard.tsx:7-40` · `helpers/workerColors.ts:39-45` · `summary/ManagerSummaryPanel.tsx:227-274` | 색 팔레트(`CLIENT_COLORS`·`buildTodoClientColorMap`)가 카드 파일에 있어 훅(useCalendarViewModel)과 다른 컴포넌트가 카드 파일을 import하고, 같은 문자열 해시가 두 벌이며, 현황 패널(324줄)에 요양급여 합산 IIFE와 단가 구독이 들어 있다 | 팔레트·해시를 `helpers/colors.ts`로, 합산은 소컴포넌트로, 구독은 훅으로 | 확정 |

### Important 근거·재현·영향

**A5-001 (Important) — 달을 넘길 때 시나리오가 다른 달로 저장된다**
- 근거: `flush`는 `useCallback([year, month])`이고 `saveScenario({id, name, year, month, snapshot})`에 클로저의 달을 쓴다(`useScenarioEditor.ts:64-77`). 달 전환 effect(:93-99, eslint-disable)는 바뀐 렌더의 새 flush를 불러 `pendingRef`에 남은 이전 달 세션을 저장한다.
  `pendingRef`가 남는 경우는 편집 직후 700ms 디바운스 안의 달 이동과, 자동 저장이 실패한 뒤(:75가 재시도용으로 보존)의 달 이동이다. 시나리오 모드에서도 달 이동은 막히지 않고(`UnifiedCalendar.tsx:309-310, 351-352`), 서버 갱신(`schedule-scenarios.ts:190-196`)은 요청의 year·month를 기존 문서와 대조하지 않고 그대로 쓴다.
- 재현(코드 읽기): 3월 시나리오에서 근무 하나를 옮기고 0.7초 안에 "다음 달"을 누르면 3월 스냅샷이 4월 문서로 저장돼 4월 목록에 나타난다. 4월에 열면 `snapMonth`가 비어(`useScenarioActions.ts:91`) 선택 대상자의 4월 실제 근무 전부가 diff의 removed가 되고, baseline이 3월 id라 모두 "시나리오를 만든 뒤 생긴 근무"(reason `added`)로 분류돼 삭제 확인 체크박스가 걸린다. 체크 한 번이면 그 달 전체 삭제 계획이 된다. 앱으로 실행하지는 않았다.
- 영향: 시나리오가 원래 달에서 사라지고, 잘못 반영하면 한 달 치 근무가 삭제된다. 확인 단계가 막아 주지만 한 번의 체크로 통과한다. `useScenarioEditor.test.tsx`의 5건에 달 전환이 없다. 도달 조건이 좁아 읽기 담당이 Important로 올렸고 검증자가 확정했다.

**A5-002 (Important) — 150건 넘는 일괄 채우기의 부분 반영과 막힌 재시도**
- 근거: 세 패널 모두 `await saveSchedulesBatch(items)` 뒤 catch에서 토스트만 내고 닫거나 다시 조회하지 않는다(`MonthCopyPanel.tsx:227-238`, `PatternApplyPanel.tsx:213-226`, `ScheduleImportPanel.tsx:228-238`). `saveSchedulesBatch`는 150건(`MAX_SCHEDULE_BATCH_SIZE`) 청크마다 독립 POST, 즉 독립 트랜잭션이다(`schedule.service.ts:279-302`).
  지난달 복사 검증 조회 effect의 의존성 `[prevPrefix, year, month, user, validationScope, copyScopeKey, clientCount]`에는 저장이 없다. 일괄 작성만 150건 초과를 미리 막는다(`BulkSchedulePanel.tsx:221, 248`). "배치 전체가 거부되기 전에 사전 검사" 주석(`MonthCopyPanel.tsx:181`)은 150건 이하에서만 맞다.
- 재현(코드 읽기): 담당 15명 × 월 약 60건의 지난달 복사는 약 900건 = 6청크다. 4번째 청크에서 실패하면 450건이 반영된 채 패널이 열려 있고, 다시 누르면 같은 계획의 첫 청크가 서버 `checkClientOverlap`(`schedules.ts:248-251`)에 걸려 `schedule-overlap`으로 거부된다.
  일시 오류만이 아니다 — 클라이언트 계획이 보지 않는 서버 전용 거부(`invalid-assignment`, 겸직자의 주거코치 근무 겹침 :245)가 있으면 같은 청크에서 늘 재현된다(검증자 보탬).
- 영향: 월 단위 일괄 채우기가 "일부만 들어간 달력"을 남기고 사용자는 토스트 한 줄만 본다. 남은 청크는 패널을 닫았다 다시 열어야 새 계획으로 이어 넣을 수 있다. 같은 위험을 시나리오 반영은 `promotionInterrupted`·`restoreMissingOriginals`로 다뤘지만(`docs/schedule-auto-roster-plan-2026-08-31.md:281`) 이 세 패널에는 대응이 없다. 이월 세션 캐시 무효화도 건너뛴다(A3-049).

**A5-003 (Important) — 공백(미배정) 근무를 근무자 겹침으로 오판**
- 근거: `buildMonthCopyPlan`(`monthCopy.ts:116`)이 `checkWorkerOverlap(slot, slots)`를 공백 여부와 무관하게 부르고, `checkWorkerOverlap`(`overlap.ts:92-101`)은 workerId 일치만 본다. 서버(`schedules.ts:245` `if (!isVacant && checkWorkerOverlap…)`)와 근무 창(`ScheduleModal.tsx:270` `if (!isVacant)`, 주석 "공백끼리는 겹쳐도 무방")만 공백을 뺀다.
  검증자가 같은 예외가 없는 호출처를 더 찾았다: `bulkSchedulePlan.ts:134`(일괄 작성에 '공백 (미배정)' 선택지가 있다), `patternApply.ts:135`, `patternBudgetPlan.ts:194`, `voucherAutoFill.ts:323`, `ScheduleImportPanel.tsx:129`, `useCalendarDrag.ts:102`. 지난달 복사 패널의 하드 일일 한도 사전 검사(`MonthCopyPanel.tsx:181-188`)도 공백 예외가 없다(서버는 공백의 일일 한도를 건너뛴다).
- 재현(코드 읽기): 평일 09–12시 공백 근무를 대상자 10명에게 깔아 둔 달을 복사하면 첫 건만 계획되고, 나머지 9건은 대상자가 서로 다른데도 "겹침 N건 건너뜀"으로 빠진다. `monthCopy.test.ts`의 10개 케이스에 공백이 없다.
- 영향: 미배정 자리를 미리 깔아 두는 운영 방식에서 복사·일괄 작성·패턴·CSV가 근무를 조용히 빠뜨린다. 데이터는 손상되지 않지만 사용자는 이유를 알기 어렵다. 앞 단계(A2·A3) 목록에 없던 새 사실이고 검증자가 확정했다. 계획 함수 4곳은 domain이라 A2 범위의 보강이기도 하다.

### 검증에서 하향된 후보

| ID | 읽기 판정 | 검증 판정 | 이유 |
| --- | --- | --- | --- |
| A5-004 | Important | Minor | 레이어 미반영·메뉴 문구와 확인창 불일치는 맞다. 그러나 레이어는 저장되지 않는 기본 켜짐(`useCalendarFilters.ts:24`)이라 사용자가 직접 꺼야 하고, 동작 이름이 "근무 삭제"이며, 확인창이 종류별 건수를 보이고 10초 되돌리기가 있다. 레거시 공휴일 세션 문서는 만드는 경로가 없어(A5-057) 옛 데이터에만 해당한다. ①·②·④의 같은 후보 3건을 여기에 합쳤다 |
| A5-005 | Important | Minor | 청크 비원자·고정 문구·스냅샷 폐기는 맞다. 그러나 사용자가 건수를 보고 확인한 삭제라 "데이터 손실"은 과장이다. 실패하면 일부가 남을 뿐이고 다시 이달 삭제를 하면 남은 것만 대상이 된다. 잃는 것은 이미 지운 부분의 10초 되돌리기다. 레이트리밋(30회/분)에는 6청크로 걸리지 않아 실패 조건은 주로 일시 오류다 |
| A5-006 | Important | Minor | 상태가 남는 것은 맞다. 그러나 "저장하면 B의 근무가 W 이름으로 N건 생성된다"는 틀렸다 — 드롭다운에서 W가 사라지는 경우는 W가 B의 담당이 아닐 때뿐이고, 그때는 서버(`schedules.ts:211`)가 `invalid-assignment`로 청크 전체를 거부한다. 잘못된 데이터는 생기지 않는다. 근무 창(④ Minor)도 같은 서버 검사로 막힌다 |
| A5-007 | Important | Minor | 술어 복제·시나리오 복제의 대상자 축 한정·틀린 주석은 맞다. 그러나 지금 동작상 오차가 없다(staff는 `canWriteSelectedClient`가 선택 대상자 전원 담당을 요구해 권한 필터와 결과가 같다). 현재 결함이 아니라 재발 위험·문서 문제다 |
| A5-008 | Important | Minor | 전달 누락과 이전 달 이력 잔존은 맞다. 그러나 로딩 구간에만 보이는 일시적 값이다 — 세션 캐시가 있으면 바로 바뀌고 콜드여도 서버 집계 요청 1회 동안이며, 이월 시작월이 설정된 대상자에게만 해당한다 |
| A5-009 | Important | Minor | 같은 키 재요청 차단과 안내 문구 불일치는 맞다. 그러나 실패는 `historicalLoadFailed`로 드러나 부풀린 값을 보여 주지 않는 안전한 쪽이고 달 이동·새로고침으로 풀린다 |
| A5-010 | Important | Minor | 교차 검사가 없는 것은 맞다. 그러나 앱이 만드는 링크(홈 바로 가기·대상자 카드)는 볼 수 있는 대상자뿐이라 도달 경로가 오래된 링크·시나리오 창·남이 공유한 링크로 드물고, by-clients는 거부하지 않고 걸러 내며(`by-clients.ts:70-99`) 쓰기는 막힐 뿐 잘못 쓰이지 않는다 |
| A5-011 | Important | Minor | 재현값이 맞다(검증자 재실행: backdrop-filter 있음 1000×60, 없음 1000×800). 그러나 데이터 영향이 없는 UX 문제이고 Escape·같은 단추·상단 줄 클릭으로 닫힌다 |
| A5-012 | Important | Minor | UTF-8 외 경로가 없는 것은 확정이다. 그러나 실패 모습이 서술과 다르다 — CP949면 머리글부터 깨져 `domain/shared/csv/schedules.ts:62-72`의 "필수 열이 없습니다: 날짜, 대상자, …"가 깨진 머리글과 함께 보인다. 조용한 행별 오류가 아니라 눈에 보이는 전체 실패이고, 다시 저장하면 된다 |
| A5-013 | Important | Minor | 빈 값 옵션이 관리자에게만 있어 비관리자 상태가 `''`인 것은 맞다. 데이터 영향이 없는 UX 마찰이다(다른 항목을 골랐다 돌아오면 풀린다) |
| A5-014 | Important | Minor | 하위 행 단위 오표기는 맞다(`clientMonthSummary.ts:110`은 시간, `:198`은 회차). 시니어 대상자의 하위 행 표시 단위에 한정되고 상위 행의 금액·한도·잔여 계산에는 영향이 없다 |
| A5-015 | Important | Minor | 테스트 0건은 확정이다(src·tests의 test/spec grep). 앞 단계의 같은 성격(A4-018·A2-028)에 맞춰 Minor로 둔다 — 서버(A3-005~008)와 달리 서버가 다시 검증하는 클라이언트 계층이다. ①·②·④의 테스트 공백 후보를 여기에 합쳤다 |

### 기각·중복

기각은 1건이다. 아래는 싣지 않았거나 다른 항목에 합친 것이다.

| 원래 후보 | 묶음 · 원래 심각도 | 처리 | 이유 |
| --- | --- | --- | --- |
| 관리자가 대상자를 고르지 않고 '반복 패턴 적용'을 열면 센터 전체 패턴 기준으로 검증 조회·적용 대상이 된다(`PatternApplyPanel.tsx:55-59, 67-97`) | ② · Important | **기각** | 의도된 동작이다. `PatternApplyPanel.tsx:55` 주석이 "고르지 않았으면 전부"를 명시하고, 관리자가 대상자를 전부 고른 경우와 같다. 읽기 비용은 `docs/firestore-read-reduction-plan-2026-10-15.md` §1-3에서 이미 다뤄 축이 40% 이상이면 범위 1회 조회(`prefersWholeRange`)로 약 6,200건에 그친다(후보가 말한 약 12,000건은 구현 뒤 나오지 않는다). 체크박스(:111)로 적용 패턴을 고를 수 있다 |
| 근무표 CSV 내보내기의 수식 주입(`=`·`+`·`-`·`@`) | ② ③ ④ · Important 각 1 | **중복 → A2-022 · A2-043** | `scheduleExport.ts`의 `quote()`(A2-022)와 `csvCell`(A2-043, 자가 가입 이름 경로 포함)에 이미 있다. 보강: 서버가 `note`를 그대로 저장한다(`server/routes/schedules.ts:321`), "+82…"·"-보호자 요청"처럼 `+`·`-`로 시작하는 정상 메모도 엑셀에서 깨진다, 방어·테스트 모두 없다 |
| 현황을 열면 역할과 무관하게 이월 조회가 나가 지원인력·주거코치가 403과 오류 토스트를 본다 | ② ④ · Important 각 1, ③ · Minor(저장값) | **중복 → A3-003** | A3-003이 화면 쪽 위치(`CalendarCommandBar.tsx:268-278, 298`·`useCalendarData.ts:179-219`)까지 적었다. 보강: 열림 상태 localStorage(`calendarSummaryOpen` 등)가 사용자·역할 구분 없이 복원되고(`useCalendarPreferences.ts:86-103`, 공유 PC에서 증폭), `?open=summary`(`useCalendarLaunchAction.ts:46-49`)와 설명서 링크(`manualLessons.ts:134`)에도 가드가 없으며, `SummaryPanel.tsx:15` 주석이 주거코치를 관리 뷰 대상으로 적어 낡았다. 주거코치 단독은 빈 현황 + 빨간 이월 경고 배너를 본다(§4.5) |
| coach+staff 겸직의 검증 조회 스코프가 `[]`라 끌기·근무 창의 사전 판정이 빈 목록으로 돈다 | ③ · Important | **중복 → A2-012** | 근본 원인(`permissions.ts:206-211`의 coach 우선 판정)이 같다. 보강: 끌기(`useCalendarDrag`)·근무 창이 빈 목록으로 판정하고(`schedule-queries.service.ts:106, 290`), 근무 창의 2인 동시 지원은 짝 표시를 붙이지 못해 서버가 겹침으로 거부한다 — A2-012의 하향 근거("결과는 미리보기 불일치와 409뿐")를 다시 볼 만하다. 지난달 복사는 원인과 다른 "지난달에 선택한 대상자의 근무가 없습니다"를 보인다(`MonthCopyPanel.tsx:64-66`) |
| `useCalendarData.ts:187`의 `sessionStorage` 읽기가 try 밖 | ③ · Minor | **중복 → A4-014** | 같은 줄, 같은 사실 |
| 메모만 바꾼 시나리오 편집이 반영되지 않는다(`scenarioDiff.ts:16-27`) | ③ · Minor | **중복 → A2-013** | 같은 사실. 화면에서 반영 모달이 성공으로 보인다는 점만 보탠다 |
| 할 일 레이어를 꺼도 todos를 구독한다 | ② · Minor 일부 | **중복 → A4-015** | A5-035의 나머지(시나리오 목록·이월·패턴)만 새로 싣는다. ②는 센터 공통 할 일을 그려야 해서 부분적으로만 불필요하다고 봤다 |
| 이달 삭제가 레이어를 무시한다 | ① ② ④ · Important 각 1 | A5-004에 합침 | 같은 훅·같은 원인 |
| 화면 필터 술어가 이달 삭제·지난달 복사에 복제되고 문서가 틀렸다 | ② ④ · Important, ① ③ · Minor | A5-007에 합침 | 같은 사실 |
| 이달 삭제 청크 중간 실패 | ② · Important, ③ · Minor | A5-005에 합침 | 같은 함수 |
| 대상자 변경 뒤 지원인력 잔존 | ① · Important(일괄 작성), ④ · Minor(근무 창) | A5-006에 합침 | 같은 패턴, 같은 서버 거부 |
| 핵심 훅·패널·근무 창 테스트 공백 | ① ② ③ · Important, ④ · Minor, ① · Minor(자동 생성 실패 분기) | A5-015에 합침 | 같은 성격 |
| `?clients=` 무검증 | ③ · Important, ② ④ · Minor | A5-010에 합침 | 같은 경로(④의 중복 제거 지적 포함) |
| 표 보기 memo 무력 | ① ② · Minor | A5-037에 합침 | 같은 줄 |
| 서랍 접근성 / 대비 | ① ② ③ · Minor / ① ② ③ ④ · Minor | A5-041 / A5-042에 합침 | 같은 공용 껍데기·토큰으로 풀린다 |
| 메뉴 키보드 / 체크박스·카드 접근성 | ① ② · Minor / ① ④ · Minor | A5-044 / A5-047에 합침 | 같은 유형 |
| 근무 창 미리보기 범위 | ① ④ · Minor | A5-025에 합침 | 같은 prop |
| UnifiedCalendar 크기·props 중계·PanelBackdrop | ① ② · Minor | A5-051에 합침 | 같은 구조 문제 |
| 실행 취소의 짝 미복원 | ③ · Minor, ④ · Info | A5-016에 합침 | 같은 훅 |
| `?open=add` 미완료 | ③ · Minor, ④ · Minor 일부 | A5-027에 합침 | 같은 효과 |
| 그리기 전 구독(시나리오 목록·패턴) | ② · Minor, ③ · Info | A5-035에 합침 | 같은 규칙 1 경계 사례 |
| 낡은 문구·주석 | ② ③ ④ · Minor | A5-055에 합침(필터 관련 주석은 A5-007) | 같은 청소 거리 |
| 모바일 숨김이 CSS뿐 / `?scenario=` | ① ② · Info | A5-056에 합침 | 같은 분기 |

검증에서 정정된 서술:
- A5-006: 읽기 담당의 "저장하면 다른 지원인력 이름으로 N건 생성"은 성립하지 않는다 — 서버가 `invalid-assignment`로 거부한다. 남는 문제는 화면과 상태의 불일치와 사실과 다른 오류 문구다.
- A5-012: "행마다 '대상자를 찾을 수 없음'"이 아니라 머리글부터 깨져 "필수 열이 없습니다"로 전체가 눈에 보이게 실패한다.
- A5-004: 읽기 담당이 적은 줄 번호(:75-81)는 실제 64-71이다. 되돌리기가 pairSupport를 싣는 것은 88행에서 확인됐다.
- A5-003: 읽기 담당은 지난달 복사만 적었으나 검증자가 같은 예외가 없는 계획 함수·패널 6곳을 더 찾았다.
- A5-002: 일시 오류뿐 아니라 서버 전용 거부가 있으면 같은 청크에서 늘 재현된다는 점은 검증자가 보탰다.
- A5-039: 읽기 담당은 "관리자·코치"라 적었으나 `getValidationClientScope`가 null을 주는 것은 admin뿐이다(coach는 `[]`, `permissions.ts:206-211`). 정리 단계에서 "관리자"로 고쳤다.
- A5-051: A1 메모·읽기 담당의 "훅 17개"는 실제 20개(`components/use*.ts(x)`)다. import는 50줄이다(A1 메모의 46개가 아님).

## 4. 읽기 담당이 만든 표

네 묶음이 각자 만든 표를 하나로 합쳤다. 근거 줄 번호는 읽기 담당이 적은 값이다.

### 4.1 화면 필터와 근무 소비처 (C-058)

| 소비처 | 입력 목록 | 대상자 | 지원인력 | 바우처 | 근무·할 일 레이어 | 공휴일 세션 | 판정 | 근거 |
| --- | --- | :---: | :---: | :---: | --- | --- | --- | --- |
| 화면(월·목록) | `filteredSchedules` → 날짜 버킷 | ✓ | ✓ | ✓ | 셀·목록이 거름 | 제외 | 정본 | `useCalendarViewModel.ts:132-144` · `CalendarViews.tsx:199` · `agenda.ts:30` |
| 표 보기 | `filteredSchedules` ∩ 월 | ✓ | ✓ | ✓ | 무시(레이어 props 없음) | **포함**(A5-024) | 일치 | `CalendarViews.tsx:143` |
| 인쇄 — 달력형 | 화면 DOM(`#calendar-printable`) 복제 | ✓ | ✓ | ✓ | 화면 그대로 | 제외 | 일치(월 보기에서만) | `useCalendarExport.ts:69` · `calendar-print.ts` |
| 인쇄 — 엑셀식 | `filteredSchedules` | ✓ | ✓ | ✓ | **무시**(A5-004) | 제외 | 그대로 사용 | `useCalendarExport.ts:52, 66` · `calendar-legacy-print.ts:26` |
| CSV | `filteredSchedules` ∩ 월 (+ 코치 근무는 레이어 켤 때) | ✓ | ✓ | ✓ | 근무 레이어 **무시**, 코치만 반영 | 포함 | 그대로 사용(수식은 A2-022) | `useCalendarExport.ts:32-41` |
| 일괄 수정 대상 | `filteredSchedules` ∩ 고른 날짜/카드 | ✓ | ✓ | ✓ | 무시 | 날짜 선택 시 제외 | 그대로 사용(짝 표시 누락 A2-007) | `UnifiedCalendar.tsx:209-213` |
| 이달 삭제 | `monthlySchedules`(권한 필터 없음) + 3축 술어 복제 | ✓ | ✓ | ✓ | **무시**(A5-004) | **포함** | 별도 구현, 지금은 동치(A5-007) | `useMonthDelete.tsx:64-71` |
| 지난달 복사 | 따로 읽은 지난달 근무 + 3축 술어 복제 | ✓ | ✓ | ✓ | 해당 없음 | 제외 | 별도 구현(데이터가 달라 불가피) | `MonthCopyPanel.tsx:92-99` · `monthCopy.ts:81` |
| 시나리오 복제 | 원본 ∩ 월 ∩ 선택 대상자(권한 필터 포함) | ✓ | **무시** | **무시** | 해당 없음 | 포함 | 의도(반영이 대상자-월 전체를 대체) — CLAUDE.md·주석과 다름 | `useScenarioActions.ts:58-76` |
| 자동 생성·바우처 제안·패턴 적용 | 원본 ∩ 선택 대상자 | ✓ | 무시 | 무시 | 무시 | 제외 | 의도(바우처 회계는 화면 필터와 무관) | `UnifiedCalendar.tsx:583` · `CalendarBulkPanels.tsx:108, 114, 120` |
| 빈 달 안내 | 원본 | 선택 대상자 기준 | 무관 | 무관 | 무관 | — | 의도(대상자별로 비었는지) | `EmptyMonthBanner.tsx:53-62` |
| 팀 | 4번째 축이 아니라 `filterClients`를 채우는 선택기, 눌림은 파생 | — | — | — | — | — | 일치(선택 덮어쓰기는 A5-022) | `CalendarFilterBar.tsx:76-80` · `teamGroups.ts` |

### 4.2 2인 동시 지원(pairSupport) 표시 경로 (C-059 · C-060)

| 경로 | 구분 | 표시 처리 | 판정 | 근거 |
| --- | --- | --- | --- | --- |
| 근무 창 저장 | 다시 저장 | 표시 없는 짝에 표시를 함께 붙여 **짝 먼저**, 본 근무 나중, 한 요청 | ✓ (단위 테스트 없음 — A5-052) | `ScheduleModal.tsx:274-292, 314-335` |
| 근무 창 삭제 되돌리기 | 다시 저장 | 싣는다 | ✓ | `ScheduleModal.tsx:389` |
| 끌기 이동 | 다시 저장 | `!copy && item.pairSupport`면 싣는다(날짜 이동 시 안내 토스트) | ✓ | `useCalendarDrag.ts:89, 99, 163` |
| 끌기 복사 | 새로 만듦 | 만들지 않음 + 안내 토스트 | ✓ | `useCalendarDrag.ts:89, 165-172` |
| 실행 취소 | 다시 저장 | 이전 값의 표시를 싣는다. 짝에 함께 건 표시는 되돌리지 않음 | ✓ (A5-016) | `useUndoStack.ts:48` |
| 이달 삭제 되돌리기 | 다시 저장 | 싣는다(짝 양쪽 모두라 순서 무관) | ✓ | `useMonthDelete.tsx:88` |
| 시나리오 편집 저장 | 다시 저장(스냅샷) | 싣는다 | ✓ | `useScenarioEditor.ts:207` |
| 시나리오 복제(만들기) | 복제 | `...s`로 보존, baseline 지문에도 포함 | ✓ | `useScenarioEditor.ts:132` |
| 시나리오 반영 | 다시 저장 | `toScheduleWriteInput`이 싣는다. 자연 키에도 표시 포함 | ✓ | `scenarioPromote.ts:41` · `scenarioDiff.ts:25` |
| 반영 실패 복구 | 다시 저장 | 같은 함수 재사용 | ✓ | `scenarioPromotionRecovery.ts:12` |
| 시나리오 스냅샷 정규화 | 다시 저장 | 보존(A1 확인) | ✓ | `server/routes/schedule-scenarios.ts:80` |
| AI 조정 | 다시 저장(시나리오) | `...before` 복제로 유지 | ✓ | `aiRosterAdjustment.ts:105` |
| 자동 생성 | 기존 유지 / 새로 만듦 | 기존 근무는 객체 그대로, 새 근무는 표시 없음 | ✓ | `AutoRosterPanel.tsx:188-211` · `useAutoRosterScenario.ts:32-37` |
| 지난달 복사 | 새로 만듦 | `pairSupport: undefined` — 짝 두 번째는 겹침으로 건너뜀(이유 안내 없음, A5-019) | ✓ | `monthCopy.ts:63` · `MonthCopyPanel.tsx:215-228` |
| 일괄 작성 | 새로 만듦 | 템플릿에 필드 없음 | ✓ | `BulkSchedulePanel.tsx:189-205` |
| 패턴 적용 | 새로 만듦 | 만들지 않음 | ✓ | `PatternApplyPanel.tsx:194-211` |
| CSV 가져오기 | 새로 만듦 | 만들지 않음, 내보낸 "2인지원" 열은 읽지 않음(A5-028) | ✓ | `ScheduleImportPanel.tsx:209-226` |
| 바우처 제안 — 추가 | 새로 만듦 | 만들지 않음 | ✓ | `plan.additions` |
| **일괄 수정** | 다시 저장 | **✗ 싣지 않음** → 짝은 충돌로 건너뜀, 짝 없는 표시는 사라짐 | 결함(A2-007) | `bulkSchedulePlan.ts`(A2-007 위치) |
| **바우처 제안 — 서비스 전환** | 다시 저장(같은 id) | **✗ 싣지 않음** | 결함(A2-006) | `VoucherAutoFillPanel.tsx:112-122` |

### 4.3 구독·재요청 (읽기 예산)

| 대상 | 위치 | 걸리는 조건 | 재요청·재구독 | 판정 |
| --- | --- | --- | --- | --- |
| 월 근무·할 일 | `useCalendarData.ts:81-97` | `visibleClientScope`(내용 키)가 비면 근무 읽기 0. 순수 지원인력은 본인 캐시 | `[year, month, user, scopeKey]` | ✓ 할 일은 레이어 무관(A4-015) |
| 주거코치 근무 | `:99-107` | 코치 레이어 켬 + 센터 열람자 | 레이어 토글 | ✓ |
| 코치 설정·인력 디렉터리·공휴일 색인 | `:108-169` | 각 문서 1건 | user·year | ✓ |
| 활성 패턴 | `:137-150` | admin 전체 / staff 담당 청크, 선택 무관 | 담당 id 내용 키 | A5-035 |
| 이월 요약(서버 1건) | `:178-219` | 현황·바우처·자동 생성·패턴 패널이 열렸을 때 | 같은 키는 sessionStorage 캐시. 실패 뒤 재시도 없음 | 역할 게이트 없음(A3-003), 대상자 선택 게이트 없음(A5-035), 재시도(A5-009), 로딩 중 표시(A5-008) |
| 시나리오 목록 | `useScenarioEditor.ts:86-91` | `canWrite`이면 상시(스냅샷 포함) | 월 전환마다 | A5-035 |
| 단가표 | `ManagerSummaryPanel.tsx:40-43` | 현황 패널 마운트마다(사회복지사는 기본 열림) | year | A5-036 |
| 현황 패널 | `CalendarSummaryDock` | 열림일 때만 마운트 | — | ✓ |
| 서랍 패널 6종 | `CalendarBulkPanels.tsx:10-15, 93-139` | dynamic import + 서랍 열림 + 쓰기 권한 | 닫으면 언마운트 | ✓ |
| 일괄 작성 검증 조회 | `BulkSchedulePanel.tsx:100-139` | 열림 + 대상자 선택 후 | 관리자는 지원인력 선택마다(A5-039), 사회복지사는 스코프 키 고정 | 부분 |
| 지난달 복사 검증 조회 | `MonthCopyPanel.tsx:53-89` | 열림 + 선택 대상자 있음 | 저장 뒤 재조회 없음(A5-002) | 부분 |
| 패턴 적용 검증 조회 | `PatternApplyPanel.tsx:75-97` | 열림. 선택이 없으면 전 패턴 축 | `[year, month, user, scope, patternAxesKey, clientCount]` | 의도(§3 기각) |
| CSV 가져오기 검증 조회 | `ScheduleImportPanel.tsx:104` | 파일 선택 시 1회 | — | ✓ |
| 자동 생성 | `AutoRosterPanel.tsx:136-149` | '자동 생성 실행' 클릭 — 인력별 3개월 + 가용성 + 단가 | 30초 axisCache, contextKey가 바뀌면 비움 | ✓ |
| AI 조정 | `AiRosterRequestBox` | 마운트 때 설정 확인 GET 1회, 요청 클릭 때 POST | 컨텍스트가 바뀌면 응답 폐기 | ✓ |
| 근무 창 검증 조회·자동 추천 | `ScheduleModal` | 저장 버튼 / 자동 추천 버튼을 누를 때만 | — | ✓ 대상자·근무자 축만 |
| 지원인력 근무표 열람 | `WorkerScheduleViewer.tsx:29-42, 78-93` | 인력 선택 후 한 사람·한 달 | 창 안 Map 재사용 | ✓ |
| 창 포커스·탭 복귀 | 범위 전체 grep | 리스너 없음 | 재요청 없음 | ✓ |

### 4.4 모바일(md 미만) 분기 점검

| 대상 | 숨김·분기 방법 | 판정 |
| --- | --- | --- |
| 근무 추가·이달 채우기·실행 취소·끌기 토글·범위 선택·인쇄·⋯·현황(상단 줄) | `hidden md:…`(`CalendarCommandBar.tsx:123-278`) | ✓ 근무 추가·현황·실행 취소·인쇄·엑셀 저장은 '더보기'(:296-303)에 있다 |
| 빈 달 안내 · 날짜 칸 `+` · 끌기 안내 바 | `hidden … md:flex` / `md:inline-flex` | ✓ (끌기 안내 문구는 A5-055) |
| 대상자 줄(내 담당) | 평소 `hidden`, 필터 패널이 열릴 때만 | ✓ |
| 선택 바·일괄 패널 | 폭 조건 없음(진입점만 숨김) | 부분(A5-056) |
| 시나리오 | 메뉴 진입점은 데스크톱 전용, `?scenario=`·배너 "실제로 적용"은 폭 무관 | 부분(A5-056) |
| 단건 끌기 이동 | TouchSensor 250ms 상시 등록(`UnifiedCalendar.tsx:101-104`) | CLAUDE.md에 없음(A5-056) |
| `matchMedia` | `useCalendarPreferences.ts` 2곳(범례·현황 기본값), effect 안 | ✓ 하이드레이션 안전(AppShell이 user 확정 전 로딩만 그림) |
| `isMobile`·`innerWidth` 분기 | 없음(`DateActionMenu`의 innerWidth는 클릭 뒤 위치 보정) | ✓ |
| 현황 자동 열림 | md(768px)부터, 도킹은 xl(1280px)부터 | 어긋남(A5-033) |

### 4.5 현황 진입 경로 × 역할 (A3-003 화면 쪽)

| 역할 | 현황 단추 | 그려지는 패널 | 이월 이력 조회 | 결과 |
| --- | --- | --- | --- | --- |
| admin | 보임 | ManagerSummaryPanel | 200 | 정상 |
| staff | 보임(데스크톱 기본 열림) | ManagerSummaryPanel | 200(담당 ∪ 팀) | 정상. 로딩 중 부풀린 이월(A5-008) |
| worker 단독 | 보임(가드 없음) | WorkerSummaryPanel(의도, 이력 미사용) | 403 `editor-required` | 오류 토스트 + 실패 플래그. 패널 자체는 정상 |
| coach 단독 | 보임(가드 없음) | ManagerSummaryPanel(빈 상태) | 403 `editor-required` | 오류 토스트 + 빨간 이월 경고 배너 |
| 공용 PC(앞 사람이 열어 둠) | `calendarSummaryOpen=1`이 사용자 구분 없이 복원 | 위와 같음 | 위와 같음 | 접속마다 반복 |

## 5. 앞 단계에서 넘어온 확인 거리

| ID | 결과 | 근거 |
| --- | --- | --- |
| A3-003 | **확인(화면 쪽 원인 확정)** — 네 묶음 모두 같은 결론 | 현황 단추(`CalendarCommandBar.tsx:268-278` 데스크톱, :298 모바일 더보기)에 역할 게이트가 없고, `loadHistorical = showSummaryPanel ∨ …`(`UnifiedCalendar.tsx:121-125`)도 역할을 보지 않아 `useCalendarData.ts:179-219`가 `/api/reports/monthly-usage`를 부르며 라우트가 admin·staff 외를 거부한다(`monthly-usage.ts:38`). 열림 저장값은 역할·사용자 구분 없이 복원되고(`useCalendarPreferences.ts:86-103`), `?open=summary`(`useCalendarLaunchAction.ts:46-48`)는 worker-schedule과 달리 가드가 없다. 지원인력의 WorkerSummaryPanel은 이력을 쓰지 않는다. 실패 뒤 재시도도 없다(A5-009). 해결 위치는 화면 쪽 `loadHistorical`을 admin·staff로 한정하고 현황 단추·저장값 복원·launch에 역할 확인을 두는 것. 새 ID는 만들지 않고 A3-003 보강으로 넘긴다(§3 기각·중복, §4.5) |
| A3-023 | **확인 — 클라이언트는 짝을 먼저 보낸다** | `ScheduleModal.tsx:314-335`가 `[...partnersToFlag, 본 근무]` 순서로 `api.saveSchedules`에 넘기고, `createLiveScheduleEditorApi`(`schedule.service.ts:257`)가 순서를 보존해 `saveSchedulesBatch`로 보낸다(2~3건이라 한 요청·한 트랜잭션). 다른 다건 재저장(이달 삭제 되돌리기·시나리오 반영·복구)은 짝 양쪽에 표시를 싣는 항목이라 순서와 무관하고, 시나리오 편집기는 적용 뒤 한 번에 재계산한다(`useScenarioEditor.ts:219-227`). 일괄 수정은 "같은 값 덮어쓰기"라 두 근무의 시간·인력 교환이 불가능해 순서 의존 문제를 겪지 않는다(대신 표시 누락 — A2-007). 150건을 넘는 배치는 청크가 나뉘어 "한 요청" 보장이 깨지지만 근무 창 경로는 해당하지 않는다. 짝 인력이 담당 제외·비활성이면 원인 없는 실패 문구가 뜬다(A5-020). 클라이언트 순서를 고정하는 단위 테스트는 없다(A5-052) |
| A4-008 | **부분 확인(추정 유지)** | 화면의 대상자 선택기는 `clients`(staff 범위 `subscribeScopedClients`)만 보여 주고, 주거코치 검색(`useCoachClientLookup.ts:32`)은 `isCoachOnlyUser`에게만 켜져 coach+staff는 화면에서 담당 밖 대상자를 고를 수 없다. 담당 밖 id가 들어오는 길은 `?clients=`와 시나리오 창 주소뿐이며 이것은 겸직이 아니어도 staff 전반에 해당한다 → A5-010. 겸직자 자신의 확정 결함은 검증 스코프 `[]`(A2-012, §3 보강). 합집합 원칙상 겸직자에게도 주거코치 검색이 있어야 하는지는 정책 확인 거리다. `subscribeClientsForUser`의 겸직 범위 본문은 읽지 않았다 |
| A1-008 | **확인** | `lockedScheduleIds`를 채우는 곳이 `features/calendar` 안에 0건이다(grep). `AutoRosterPanel.tsx:55`의 `locked: "확정된 근무라 건드리지 않음"`은 `Record<SkipReason, string>` 때문에 강제된 문구이고, `loadInput`(:153-160)이 잠금 id를 넘기지 않아 같은 입력을 쓰는 AiRosterRequestBox도 `aiRosterAdjustment.ts:85`의 잠금 분기에 닿지 못한다. 잠금 입력의 유일한 호출처는 `autoRosterPlan.test.ts:101`이고 근무 카드에 잠금 토글도 없다. A1-008의 제안(삭제 또는 구현)에 이 화면 두 곳(:55 문구, 패널 문구)을 덧붙인다 |
| A2-006 | **확인(화면 쪽에도 방어 없음)** | `VoucherAutoFillPanel.tsx:112-122`의 `conversionWrites`는 id·날짜·대상자·서비스·인력·시간·메모·익일만 싣고 `pairSupport`가 없다. `CalendarBulkPanels.tsx:108`이 원본 `schedules`(짝 포함, 필터 이전)를 `currentSchedules`로 넘긴다. 쓰기 순서가 삭제(removals) → 저장(:129-133)이라 축소가 반영된 뒤 저장 청크가 거부될 수 있고, 같은 계획이 다시 계산돼 재시도도 같은 이유로 실패한다(③). 축소는 짝 한쪽을 지워 혼자 표시된 근무를 남긴다. `VoucherAutoFillPanel.test.tsx`에 이 경우가 없다 |
| A2-007 | **확인(화면 쪽 사실 추가)** | `BulkSchedulePanel.tsx`·`bulkSchedulePlan.ts`에 `pairSupport` 참조가 0건이고 저장은 `plan.items`를 그대로 보낸다(:254). 수정 대상 `bulkEditTargets`(`UnifiedCalendar.tsx:209-214`)는 짝을 그대로 포함하고 선택 바 라벨의 N에도 짝이 들어간다. 계획은 짝을 충돌로 건너뛰고 패널은 "기존 근무와 겹쳐 N건 건너뜀"(:379)이라고만 말해 이유가 보이지 않는다(A5-029). 일괄 작성이 표시를 만들지 않는 것은 규칙에 맞다. CLAUDE.md의 "표시를 실어야 하는 경로" 목록에 일괄 수정·바우처 제안이 없다는 A2의 지적도 유효하다 |

그 밖에 앞 단계가 A5로 넘긴 것:
- **확인됨**: A2-012(소비처 — §3 보강), A2-013(→ §3 중복), A4-014(`useCalendarData.ts:187`, ③ 확인), A4-015(할 일 구독이 `layers.todo`를 모름, ② 확인 — 센터 공통 할 일 때문에 부분적으로만 불필요).
- **이번 읽기에서 따로 확인하지 않음**: A2-001(CSV 가져오기 화면의 동명이인 방어), A2-004(`ScheduleModal`의 시니어 한도 키), A2-005·A2-017(자동 생성의 축 전달·다음 달 가용성), A2-014(뷰모델 할 일 필터), A2-024(`useCalendarDrag`·`MonthCopyPanel`의 240h 리터럴), A2-038(패턴 패널의 이월 실패 가드 — ②는 `role="alert"` 경고(`PatternApplyPanel.tsx:238`)만 확인), A4-004(이달 삭제 되돌리기의 할 일 200건). A8 정리 때 남은 확인 거리로 둔다.

## 6. 테스트 공백

**파괴적·대량 쓰기 (A5-002·A5-004·A5-005·A5-006·A5-015)**
- `useMonthDelete`: 3축 조합, 레이어 꺼짐, 공휴일 세션, 로드 전·0건, 할 일 월 필터, 부분 실패(청크 중간), 되돌리기의 pairSupport(짝이 청크 경계로 갈라지는 경우 포함).
- `BulkSchedulePanel`(일괄 작성·수정): 대상자 변경 시 지원인력 초기화, 짝 표시(A2-007), 검증 조회 축·재조회 조건, 건너뜀·소프트 한도 문구, 150건 초과, 저장 중 닫기, "0일 선택" 머리글.
- `MonthCopyPanel`·`PatternApplyPanel`·`ScheduleImportPanel`의 `handleApply`: 151건 경계, 중간 청크 실패, 검증 조회 실패 폴백, 공백 근무(A5-003), CP949.
- `VoucherAutoFillPanel`: 2인 표시 근무의 전환 payload, 대상자 미선택, 적용 실패 후 재시도.

**편집·저장 (A5-016·A5-017·A5-021·A5-052)**
- `useCalendarDrag`: 이동 시 표시 유지·복사 시 제거, 겹침·일일 한도 거부, 돌봄코치 연간 한도(연도 경계), 시나리오 모드의 할 일·코치 차단.
- `useUndoStack`: pairSupport 페이로드, 영구 실패 시 스택 고착, 서랍 위 Ctrl+Z.
- `ScheduleModal`: 짝 먼저 전송 순서(C-060, 지금은 서버 통합 테스트와 e2e 1건뿐), 삭제 되돌리기의 pairSupport, 일일·연간 한도 분기, 공백 예외, 대상자 변경 시 workerId. `TodoModal`: 비관리자 다중 선택 저장, 관리자 센터 공통.

**시나리오 (A5-001·A5-026)**
- `useScenarioEditor`: 달 전환 때 저장 대상 year·month, 저장 실패 뒤 달 이동.
- `useScenarioActions`: 삭제 먼저 순서, `promotionInterrupted` 전이, `missingClients` 차단, 삭제 확인 서명 무효화, 복제가 대상자 축만 쓴다는 계약. `useScenarioWindows`: 팝업 차단·생성 실패 시 창 정리.

**데이터·설정 훅 (A5-008·A5-009·A5-010·A5-027·A5-033)**
- `useCalendarData`: 이월 실패 뒤 재시도·실패 해제, 역할별 `loadHistorical`(worker·coach는 요청 0), sessionStorage 차단 환경.
- `useCalendarPreferences`: matchMedia 기본값(데스크톱 범례·현황 / 모바일 접힘), 저장값 우선, 사용자 전환. `useCalendarLaunchAction`: 한 번만 열기·주소 정리·미담당 대상자·summary 역할(`calendarLaunch.test.ts`는 파싱만, 중복 clients 없음). `useCalendarExport`: 월·레이어·빈 결과·팝업 차단.

**계약 테스트 (A5-007)**
- 화면 필터 3축 소비처 동치: 같은 입력에 화면·이달 삭제·지난달 복사·일괄 수정이 같은 집합을 쓰는지. 새 소비처가 공용 술어를 쓰지 않으면 실패하도록.
- 2인 표시 보존 경로 일괄: §4.2의 "다시 저장" 경로가 모두 표시를 싣는지.

**화면 컴포넌트**
- 명령줄·메뉴(역할별 단추 노출, 바깥 클릭 — A5-011), `AgendaView`(오늘 스크롤·강조 카드·미선택 안내), `CalendarCell`(memo 조건·익일 카드·`+`), `CalendarViews`·`CalendarSelectionBar`·`CalendarBulkPanels`(쓰기 권한 게이트)·`CalendarScenarioPanels`·`CalendarEditModals`·`CalendarSummaryDock`: 0건.
- `MatrixView`·`buildScheduleMatrix`: 공휴일 세션 제외, 2인 표시, 읽기 전용 문구. `EmptyMonthBanner`: 대상자 좁히기·600ms 안정화(helper만 있음).
- `summary/*`: VoucherTable 합계 필터(C-056 확인 방법)·시니어 하위 행 단위·실패 배너·로딩. `cards/*`·`PairSupportBadge`: 렌더·접근성 이름. `helpers/calendar-print.ts`·`scenarioWindow.ts`: 0건.
- `AutoRosterPanel`: `historicalLoadFailed=true` 경로(안내·단추 비활성·loadInput 거부), 2안 선택, 같은 이름의 두 단추.

**e2e**
- `tests/e2e/a11y.spec.js`는 로그인 없이 `domcontentloaded` 직후 critical만 검사한다 — 인증이 필요한 `/calendar`는 로그인·로딩 화면만 검사됐을 가능성이 크고(추정) 달력·서랍·열린 메뉴·모달은 axe 대상이 아니다.
- `calendar.emulator.spec.js` 13건에 메뉴 바깥 클릭, 이달 삭제·되돌리기, 일괄 작성/수정, 시나리오 반영, 가져오기, 지난달 복사가 없다.

## 7. A1 주장 대조 결과

`A1-주장목록.md`의 A5 절 7건과, 읽기 담당이 함께 확인한 CLAUDE.md 서술 3건을 대조했다. 네 묶음의 판정이 갈린 것은 근거를 합쳐 하나로 정했다.

| 구분 | 일치 | 부분 일치 | 불일치 | 확인 불가 | 합계 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A1 표 (C-056~C-062) | 4 | 3 | 0 | 0 | 7 |
| CLAUDE.md 추가 서술 | 2 | 1 | 0 | 0 | 3 |
| **합계** | **6** | **4** | **0** | **0** | **10** |

부분 일치 목록(불일치는 없다):
- C-057 부분 일치 → A5-008 · A5-009 — 실패를 빈 배열이 아닌 `historicalLoadFailed`로 노출하고 현황·자동 생성·패턴·바우처 패널이 경고하는 것은 맞다. 그러나 로딩 중에는 같은 부풀린 값이 경고 없이 보이고, 실패 뒤에는 다시 받지 않는다. 지원인력·주거코치에게는 늘 403으로 실패한다(A3-003).
- C-058 부분 일치 → A5-007 · A5-004 — `filteredSchedules`를 그대로 쓰는 것은 인쇄·CSV(와 일괄 수정)뿐이고 이달 삭제·지난달 복사는 술어를 복제했으며 시나리오 복제는 대상자 축만 쓴다(의도). "팀은 대상자 선택기"는 일치. 레이어는 이달 삭제·CSV·엑셀식 인쇄가 무시한다.
- C-061 부분 일치 → A5-001 — diff만 쓰고 삭제가 먼저인 것은 맞다. 그러나 바뀐 근무는 "같은 id 갱신"이 아니라 삭제 + 새 id 추가이고, 중간 실패 뒤에는 다시 실행하지 않고 재반영을 막은 채 누락 원본만 복구한다. 끝까지 성공한 반영은 다시 계산해도 diff가 비어 중복이 생기지 않는다. 메모만 바꾼 편집은 반영되지 않는다(A2-013).
- CLAUDE.md 읽기 예산 규칙 1("화면에 그리지 않는 것은 구독하지 않는다") 부분 일치 → A5-035 · A4-015 — 대상자 선택 전 근무 읽기 0, 코치 레이어 게이트, 포커스·탭 복귀 재요청 없음, 패널 조건 마운트는 코드로 지켜진다. 예외는 할 일 레이어(A4-015)·시나리오 목록·활성 패턴·무선택 이월 요청으로 비중이 작다.

일치 6건: C-056(실근무 = usedHours − bonusHours, 합계 행은 배정 있는 h 바우처만 — 합계 필터는 `summaryShared.tsx:61-64`에 있고 단위 테스트는 없다), C-059(다시 저장 경로 6곳이 모두 표시를 싣는다 — 목록 밖의 일괄 수정·바우처 전환은 A2-007·A2-006),
C-060(짝 먼저·한 요청), C-062(AI 출력은 시나리오로만 가고 잠금은 죽은 경로 — A1-008),
CLAUDE.md "모바일 분기는 `md:` 클래스와 matchMedia 두 곳뿐"(예외 경로는 A5-056 Info), CLAUDE.md "빈 달 안내가 일부만 비었으면 선택을 좁힌다"(`EmptyMonthBanner.tsx:56-62`, 15명 이하에서만 일부-빈 알림 `emptyMonthClients.ts:30-37`).

## 8. 예비 점수 (A5 범위, 100점)

최종 점수는 A8에서 전 단계를 합쳐 정한다. 아래는 이 단계 발견만 본 예비값이다.

| 축 | 예비 점수 | 이유 |
| --- | ---: | --- |
| 기능·정확성 | 70 | A1 주장 7건이 불일치 0(부분 3)이고, 2인 표시의 다시 저장 경로·근무 창의 짝 먼저 전송·AI 출력의 시나리오 한정·이월 실패 노출이 코드와 맞는다. 감점은 Important 3건(A5-001 시나리오 달 이동, A5-002 150건 부분 반영과 막힌 재시도, A5-003 공백 근무 오판)과 이달 삭제의 레이어·부분 실패(A5-004·005), 이월 로딩·재시도(A5-008·009), 실행 취소(A5-016), 화면 쪽 403(A3-003)이다. 고령 사용자 기준의 접근성 결함(서랍·메뉴·날짜 칸·대비·작은 글자 — A5-041~049)도 여기서 뺐다 |
| 설계 | 66 | 훅(오케스트레이션)과 렌더의 분리, 내용 키로 고정한 구독 스코프, dynamic import·조건 마운트, 시나리오 반영 안전망(삭제 먼저·서명·중단 차단·원본 복구), 순수 helpers가 좋다. 그러나 UnifiedCalendar 624줄·props 중계 30~40개(A5-051), 필터 술어 3벌(A5-007), 역할 필터 2벌(A5-054), 근무 창·끌기의 저장 검증 복제(A5-052), 세 패널의 payload·한도 검사 복제(A5-053), 공용 서랍 껍데기 부재(A5-041)가 겹친다 |
| 최적화 | 78 | 읽기 예산 규칙이 화면 계층에서도 지켜진다 — 대상자 선택 전 근무 0, 코치 레이어 게이트, 포커스 재요청 없음, 패널 dynamic import, 검증 조회 축 제한, 자동 생성 30초 캐시. 감점은 그리기 전 구독(A5-035·A4-015), 단가표 실시간 구독(A5-036), 표 보기 memo 무력(A5-037)과 비가상화(남은 과제 3), contextKey 직렬화(A5-038), 관리자 재조회(A5-039), O(n²) 계획(A5-040)이다 |
| 테스트 | 45 | 소스 85개 중 31개에 테스트가 있고 helpers(14개 중 12개)와 읽기 예산·선택·뷰모델 테스트는 좋다. 그러나 훅 20개 중 8개만 테스트가 있고, 이달 삭제·끌기·내보내기·시나리오 반영 오케스트레이션·일괄 패널·근무 창 저장 흐름이 0건이며 e2e도 이 경로를 다루지 않는다. Important 3건이 모두 테스트가 없거나 해당 경우가 빠진 곳(useScenarioEditor의 달 전환, 세 패널의 handleApply, monthCopy의 공백)에서 나왔다 |

## 9. 다음 단계로 넘기는 것

- **A6 화면**
  - 공용 Drawer/Dialog 껍데기와 대비 토큰(A5-041·A5-042·A5-043)은 settings 화면에도 같은 서랍·글자색이 있을 것이라 A6에서 함께 본다. `components/ui/Modal`의 포커스 가두기·복귀·Esc는 이번에 읽지 못했다.
  - CSV 가져오기 인코딩(A5-012)의 같은 방식 두 곳(`HouseCoachRosterImportPanel`·`useCsvPreview`).
  - 사용 설명서(`features/help/manualLessons.ts:134`)가 모든 역할에 `?open=summary`를 안내한다(A3-003 보강). 현황 단추의 역할별 노출을 정하면 설명서 문구도 함께 고친다.
- **A7 scripts·tests·CI**: 테스트 공백 A5-015(§6 순서), 메뉴 바깥 클릭 Playwright(A5-011), 인증 후 달력·서랍·모달에 axe를 붙이는 a11y e2e, `UnifiedCalendar` 줄 수 상한 래칫(A5-051), 1행 경로 주석 필수화(A5-055, A4-022와 같은 규칙).
- **B4 최적화**: A5-035(그리기 전 구독), A5-036(단가표를 연 1문서로), A5-037(표 보기 memo + 가상화), A5-038·A5-039·A5-040.
- **B5 보안**: A5-034(AI 요청의 전원 이름 — A4-027과 함께), A5-010(주소 대상자 검증), CSV 수식 주입(A2-022·A2-043 — 서버가 메모를 그대로 저장한다는 보강), 공유 PC의 사용자 구분 없는 저장값(A3-003 보강, A4-006과 같은 정책 문제), 겸직 검증 스코프(A2-012 보강).
- **앞 단계 항목 보강 제안**
  - A2-012: 근무 창의 2인 동시 지원 등록이 겸직에게 불가능하다는 결과가 더해져 하향 근거를 다시 볼 만하다.
  - A3-003: 저장값 복원·`?open=summary`·설명서 링크·SummaryPanel 주석(§3 기각·중복).
  - A2 범위: A5-003의 계획 함수 4곳(`bulkSchedulePlan`·`patternApply`·`patternBudgetPlan`·`voucherAutoFill`)은 domain이라 고칠 때 A2 테스트와 함께.
- **문서**: CLAUDE.md "달력 화면 필터" 절을 소비처별로(§4.1 표 — A5-007), "표시를 실어야 하는 경로"에 일괄 수정·바우처 제안 추가(A2-006·A2-007이 고쳐질 때), 모바일 단건 끌기 서술(A5-056), "가산 일 4h 캡" 미리보기가 화면 범위 추정이라는 점(A5-025).
- **A8 정리**: §5 "이번 읽기에서 따로 확인하지 않음"의 A2·A4 항목 7건.
