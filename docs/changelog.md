# 변경 이력 (브랜치별)

> `CLAUDE.md`에서 옮긴 기록이다. 그 문서는 **지금 어떤 상태인가**만 담고,
> **어떻게 여기까지 왔는가**는 여기에 남긴다. 브랜치가 병합될 때마다 위에 덧붙인다.
>
> 아래 항목의 파일 경로는 **작성 당시 기준**이라 지금과 다를 수 있다
> (2026-07-16 재구조화로 `src/utils/*` 대부분이 `src/domain/*`로 이동했다).
> 현재 위치는 `docs/module-index.md`의 이주 대응표를 본다.

## 2026-12-16 대상자 편집·계정 목록 정리, 금액 칸 쉼표 (사용자 요청)

대상자 편집 칸은 줄마다 칸 너비가 달랐고(어떤 칸은 화면 끝까지, 어떤 칸은 오른쪽 끝에 홀로) 복지부·서울시·지역구처럼 짧은 칸을 세로로 쌓아
오른쪽이 비었다. 계정 목록은 소속·메모가 있는 행만 높아져 열이 맞지 않았다. 금액 칸(자부담 기본 단가 등)은 `1200000`처럼 쉼표 없이 보였다.

- 대상자 편집 — 칸을 한 격자(`FIELD_GRID`, `src/features/settings/components/client/limitInputs.tsx`)에 가로로 놓고 이름을 칸 위에 붙였다. 묶음은 카드 셋
  (활동지원: 재원 셋 / 이월 시작·시작값·서울시 명절 추가 / 자정 분할, 장기요양: 등급·데이케어 가산 / 방문 서비스 셋, 그 밖의 서비스: 주간활동(확장형)·시니어·돌봄코치(연간 풀)·일용근로·자부담).
  입력칸은 모두 같은 높이·글자 크기다. 이름·팀은 한 줄(`ClientNameField.tsx`), 이용 가능 시간대는 요일 카드를 가로로(`WeeklyWindowsEditor` — 근무 불가 화면도 같다),
  1회 이용시간 설명은 '?'로, 삭제 칸은 작은 단추 줄로. 데이케어 가산 비율은 '?'(용어집 `데이케어가산`)로 옮겼다. 저장 요청·검증은 그대로다.
- 계정 목록 — 넓은 화면에서 이름·역할 / 아이디 / 소속 / 메모 / 단추가 모든 행에서 같은 열에 선다(열 이름 줄 포함, `account/AccountRow.tsx`). 좁은 화면은 이름 아래 한 줄.
- 금액·시간 칸 — `components/ui/NumberInput`(변환 `src/domain/shared/numberText.ts`)이 쓰는 동안 세 자리 쉼표를 보이고 원값은 쉼표 없이 넘긴다 —
  자부담·급여의 기본 시급과 사람별 시급, 단가표의 기본 단가, 등급별 월 한도액, 대상자 편집의 시간 칸. 숫자 아닌 글자는 칸에 들어가지 않는다.
  표시 금액은 전부터 쉼표가 있었다.
- 대상자 편집 후속 — 값이 든 서비스 묶음만 펼치고 나머지는 '서비스 추가' 단추로 연다(판정 `client/editorServiceGroups.ts` — 숨긴 묶음은 값이 빈 것뿐이라
  저장 요청이 바뀌지 않는다). 담당자 후보 목록은 접어 두고 검색하거나 '목록 펼치기'를 누를 때만 보인다(담당이 없으면 처음부터 펼친다).
  저장·닫기 줄은 화면 아래에 붙고(휴대폰은 하단 탭 위) 고친 것이 있으면 '저장하지 않은 변경이 있습니다'를 보인다 — 그래서 대상자 목록 ul은 overflow-clip이다.
- 대상자 편집 — 요약 먼저(수정안 셋 중 C, 사용자 결정 2026-12-17 — 한 번 정하면 자주 바꾸지 않는다). 이름·팀·담당자·쓰는 서비스·이용 시간대가 한 줄씩
  요약으로 서고('월 140h (복지부 120 + 서울시 20) · 이월 2026년 3월부터 5h …'), '수정'을 누른 줄만 그 자리에서 칸이 펼쳐져 '완료'로 접는다
  (`client/ClientEditorSections.tsx`·줄 `client/SummaryRow.tsx`·요약 글 `client/editorSectionSummary.ts`). 카드·묶음 제목은 없앴다.
  접어도 입력은 남고 저장은 아래 한 번이다 — 고친 줄은 '고침', 저장 줄은 '고친 곳: 활동지원 · 팀 — 저장하세요'. 저장이 검증에 막히면 오류가 난 줄을
  펼치고 '확인 필요'를 붙인다. 담당자가 없는 대상자(관리자)는 담당자 줄을 펼친 채 연다. 이름 줄은 펼친 자리에서 따로 저장한다('이름 저장', 단추는 '취소').
  비활성화·완전 삭제는 맨 아래 '이 대상자를 비활성화하거나 삭제하려면'을 눌러야 보인다. 값을 지운 서비스 줄은 저장할 때까지 '한도 없음'으로 남고,
  추가하고 비운 채 접은 서비스는 다시 '서비스 추가' 단추로 돌아간다. 저장 요청·검증은 그대로다.

## 2026-12-16 패턴 CSV — 공휴일 세 선택지·익일종료·엑셀 시각 (사용자 요청)

패턴 CSV는 `공휴일제외`(예/아니오)만 있어 패턴 창의 '공휴일만'을 적을 수 없었고, 익일 종료는 `야간근무`라는 다른 이름이었으며,
시각은 `09:00` 꼴만 받아 엑셀이 앞자리 0을 뗀 `9:00`(0시~9시대)이 모두 오류였다.

- `공휴일` 칸 = 패턴 창 라벨(요일대로·공휴일 제외·공휴일만 — `PATTERN_HOLIDAY_POLICY_TABLE`), `익일종료` 칸 = 예/아니오. 둘 다 선택 열이고 비우면 요일대로·아니오.
  옛 템플릿의 `공휴일제외`·`야간근무` 열도 그대로 읽는다. 저장은 읽은 정책 그대로(`holidayPolicy`) — 전에는 예/아니오를 제외/요일대로로만 바꿨다.
- 시각은 `normalizeCsvTime`(`src/domain/shared/csv/core.ts`) 하나로 — `9:00`·`9:00:00`·`오전 9:00`·`9:00 AM`·`900`을 `09:00`으로. 근무 CSV도 같은 함수를 쓴다.
- 시간 방향을 서버와 같은 `isConsistentTimeRange`로 미리 본다 — 익일종료가 아닌데 종료가 시작보다 이르거나, 익일종료인데 늦으면 미리보기에서 그 줄을 오류로.
- 머리줄은 띄어쓰기를 무시한다(`익일 종료` = `익일종료`). 근무 CSV 템플릿의 `야간근무` 열도 `익일종료`로 이름을 맞췄다(옛 이름도 받는다).

## 2026-12-16 계정 수정 창 — 고른 담당 대상자를 칩으로 (사용자 요청)

계정 수정 창의 담당 대상자는 체크 목록 하나여서, 누가 골라져 있는지 보려면 긴 목록을 끝까지 넘겨야 했다.

- 고른 대상자를 소속(제공기관)처럼 목록 위에 칩으로 늘어놓는다 — 칩의 ×로 빼고, 아래 목록에서 체크해 더한다(`src/features/settings/components/account/AccountClientsPicker.tsx`).
  검색으로 목록을 좁혀도 칩은 그대로다. 저장·읽기는 그대로다.

## 2026-12-16 `migrate:roles`가 인력 디렉터리도 함께 고친다 (설계 D2-02 — E7 ③)

원본을 고치는 경로는 파생도 고친다(D2-02)는 규칙에서 `scripts/migrate-roles.ts`만 빠져 있었다(users의 roles만 쓰고 `directories/workers`는 그대로).

- 계획 `scripts/lib/rolesMigration.ts`(`planRolesMigration`) — 백필할 사용자와, 고친 문서에서 나올 디렉터리 항목이 지금 디렉터리와 **다른** 사람만 고른다.
  디렉터리 항목의 역할은 `getUserRoles`(옛 `role` 폴백)로 만들어 백필만으로는 항목이 바뀌지 않으므로, 실제로 고치는 것은 다른 경로로 이미 낡은 항목뿐이다.
  디렉터리가 완성본이 아니면(없음·조각) 손대지 않는다 — 앱이 원본에서 다시 만든다.
- 쓰기는 400명씩 한 배치 — 사용자 roles와 디렉터리 병합 1건(서버와 같은 쓰기 모양 `queueWorkerDirectoryUpdates`, `src/server/directory/workerDirectory.ts`)을 함께 커밋한다(종전 BulkWriter).
  디렉터리 항목도 변경 전 값을 `backups/migrations/`에 남긴다. 읽기 +1(디렉터리 문서).
- 에뮬레이터에서 미리보기(쓰기 0)·실행(낡은 이름 고침·빠진 활성 인력 넣기·사용 중지 인력 지우기)을 확인했다.

## 2026-12-16 근무 창 근무 불가 알림 (설계 D4-07 다음 작업)

근무 불가 사유 화면(U2)은 관리 › 근무 불가에서만 보였고, 근무를 넣는 근무 창은 근무 불가를 보지 않았다.

- 근무 창에서 인력을 고르면 그때(자정 넘김이면 다음 날 새벽까지) 겹치는 근무 불가를 날짜·시간·사유로, 상시 근무 가능 시간 밖이면 그 줄을 보인다.
  **저장은 막지 않는다**(알림일 뿐 — 저장 판정·서버는 그대로). 판정은 `findWorkerAvailabilityConflict`(`src/domain/availability/availability.ts` — 자동 생성과 같은 블록 판정).
- 관리자·사회복지사만 부른다(`GET /api/worker-availability` 권한 그대로). 공백 근무·다른 역할은 부르지 않고, 받지 못하면 알림 없이 그대로다.
- 읽기: 그 달 GET 1회(3 + 점검 표시 1) — 사람·달마다 탭 메모리 10분(`peekWorkerAvailability`), 이 탭에서 근무 불가를 저장하면 비운다.
  읽기 모델(`MODEL_UPDATED_AT` 2026-12-16)에 관리자·사회복지사 세션 +4를 넣었다 — 평균일 ≈45,900 → ≈46,100(92% 그대로).

## 2026-12-16 실행 취소 — 그 사이 바뀐 근무·할 일은 묻고 되돌린다 (A5-016 ③ — CLAUDE.md 남은 과제 7 끝)

근무표의 실행 취소(Ctrl+Z·되돌리기 단추)는 편집 직전 문서를 그대로 다시 저장해, 그 사이 다른 사람(또는 다른 창)이 같은 근무를 고쳤으면 그 수정을 말없이 덮었다.

- **전제 키** `src/domain/schedule/undoPrecondition.ts` — 되돌리기 항목에 '그 편집이 보낸 모습'(`written`)을 남기고, 되돌릴 때 그 모습의 키를 `ifCurrent`로 싣는다.
  키는 사람이 적는 칸만 본다(근무: 날짜·대상자·서비스·인력·시각·메모·자정 넘김·2인 지원 / 할 일: 날짜·대상자·내용·완료·시각·공개 범위) — 가산·경고·작성 기록은
  형제 재배분으로도 바뀌어 견주지 않는다. 할 일이 문서에 적히는 모양은 `writtenTodoContent` 하나(라우트와 되돌리기가 같이 쓴다).
- **서버** — `POST /api/schedules` 항목 `ifCurrent`·`DELETE /api/schedules` 본문 `ifCurrent`(id → 키)·`POST /api/todos` 항목 `ifCurrent`가 지금 문서와 다르면
  판정보다 먼저 409 `schedule-changed-since-edit`·`todo-changed-since-edit`(쓰기 0). 사회복지사의 범위 밖 근무는 견주지 않고 범위 판정(403)에 맡긴다 — 키로 남의 근무 내용을 떠보지 못하게.
  `ifCurrent`는 `undo`·`id`와 함께만 받는다(아니면 400).
- **화면** `useUndoStack` — 409면 "그 사이 다른 사람(또는 다른 창)이 고쳤습니다. 되돌리면 그 수정이 사라집니다. 그래도 되돌릴까요?"를 묻고, '확인'이면 전제 없이 다시 보내고
  '취소'면 그 항목을 버리고 지금 모습을 둔다. 끌기 복사 되돌리기(새로 만든 근무 지우기)도 같다.
- 테스트: 도메인 키(`undoPrecondition.test.ts`)·라우트(`schedules.undoPrecondition.test.ts` — 가짜 DB, 쓰기 0 확인)·할 일 라우트·되돌리기 훅·에뮬레이터 `scheduleSaveBranches.route.test.ts`.

## 2026-12-16 입력 중 닫기 확인 (A6-046 나머지 — CLAUDE.md 남은 과제 7 끝)

창(`Modal`)과 서랍(`Drawer`)은 바탕을 누르거나 Esc를 누르면 입력하던 내용을 확인 없이 버렸다 — 휴대폰 근무 창에서 자판을 내리려고 위쪽을 누를 때도.

- **한 벌** `src/components/ui/useDiscardConfirm.ts` — 열린 뒤 창 안에서 사람이 일으킨 input·change 이벤트가 있으면 바탕 누름·Esc 때
  "입력한 내용이 저장되지 않았습니다. 닫을까요?"를 묻고 '확인'일 때만 닫는다. 화면이 채운 값(자동 추천·수정할 근무)은 세지 않고, 열 때마다 새로 센다.
- **묻지 않는 것** — 닫기 단추(×)·취소(닫겠다는 뜻이 분명하다), 저장 중(서랍은 그대로 닫히지 않는다), 확인 창의 체크 칸(시나리오 반영·계정 변경 확인·대상자 비활성화 — `dirty={false}`).
  시나리오 서랍은 만든 뒤에도 열려 있어 이름 칸이 비어 있지 않을 때만 묻는다(`dirty`).
- 근무표 열람·비밀번호 재설정 창은 입력할 것이 없어 붙이지 않았다. 단추로만 바꾸는 칸(소속 칩 지우기)은 세지 않는다.

## 2026-12-16 장기요양 등급별 월 한도액 + 데이케어 가산 (설계 D6-13)

장기요양 월 한도액을 대상자마다 금액으로 적던 것(`clients.longTermCareMonthlyAmount`)을 없애고, 단가표에 연도·등급별 한도액 행
(`unitPrices` — 서비스 `재가급여 월 한도액`, 구간 0·0)을 둔다. 대상자 편집은 등급과 '데이케어 월 15회 이상 · 하루 8시간 이상 이용' 체크만 —
체크하면 1~2등급 10%·3~5등급 20%를 더한다(인지지원등급·등급 없음은 칸이 꺼진다).

- 정본 `src/domain/service/ltcMonthlyLimit.ts`(`ltcMonthlyLimitParts`·`ltcMonthlyLimitOf`) — 바우처 상태(`computeVouchers` → 조정·패턴 예산·자동 생성·AI 조정)·
  현황 '요양급여 합산'(가산 포함 표시)·오늘 기준 잔액(현황·사회복지사 홈)이 같은 함수를 쓴다. 등급이나 한도액 행이 없으면 한도 없음(사용만).
- 단가표 화면에 '등급별 재가급여 월 한도액' 칸(등급마다 한 칸·가산 때 금액 미리 보기·빈 칸 = 삭제·같은 등급 중복은 저장할 때 하나로) — `LtcMonthlyLimitSection`.
  관리 개요의 단가표 숫자는 방문 단가 구간만 세고, 한도액이 비면 '지금 처리할 일'에 알린다. 변경 이력은 한도액 행을 구간 없이 적는다.
- `/api/unit-prices`가 한도액 행 모양(대상자 등급·구간 0·0·원 단위 정수)을 받고 다른 모양은 400. `/api/clients`는 `longTermCareDaycareBonus`(true만)를 받고
  옛 `longTermCareMonthlyAmount`는 400 `invalid-client-field`. rules·색인·읽기 수는 그대로(단가표는 이미 읽던 그 해 구독).
- 자동 생성의 대체 서비스 고르기는 금액 대신 등급이 있으면 방문요양. 화면 용어 '데이케어 가산' 추가.

## 2026-12-16 서랍 패널 접근성 (CLAUDE.md 남은 과제 7 — A5-041·A6-043 일부)

오른쪽 서랍 패널 10종은 dialog 역할·Esc·열 때 포커스·닫을 때 복귀가 없어 Tab이 뒤 달력으로 샜고, 닫기 단추가 패널마다 달랐다(일괄·패턴의 `×`는 이름·44px 영역이
없었다). 저장 중에도 바탕·`×`로 닫혀 결과와 '먼저 보낸 N건' 안내가 사라졌다. 사용자 요청(2026-12-16)으로 진행했다.

- **한 벌** `src/components/ui/Drawer.tsx` — 바탕(`PanelBackdrop`)·dialog(aria-modal·제목 이름)·44px 닫기 단추를 그리고 `useModalDialog`로 포커스·Tab·Esc·스크롤 잠금을
  맡긴다. 인쇄에는 나오지 않는다. 바탕은 묶음(`CalendarBulkPanels`·`CalendarScenarioPanels`·`HouseCoachRosterPanel`)이 아니라 서랍이 그린다 — 저장 중 막기를 바탕에도 걸려고.
- **저장 중 막기** — 패널마다 쓰는 동안(`saving`·`importing`·`applying`·`creating`)만 `busy`로 넘겨 바탕·`×`·Esc·취소로 닫지 않는다. 읽는 동안(검증 조회·불러오기·AI 생성)은
  넘기지 않는다 — 걸린 조회 때문에 서랍이 닫히지 않으면 안 된다.
- **붙인 곳** — 근무 CSV 가져오기·지난달 복사·바우처 조정 제안·자동 생성·패턴 적용·일괄 작성/수정·시나리오 관리·원본 비교, 주거코치 근무표 가져오기·연차 자동배치.
  닫기 단추 이름은 모두 '닫기', 바탕 이름은 예전 그대로('가져오기 패널 닫기' 등).
- **메뉴로 연 서랍의 복귀** — 근무표 상단 메뉴 항목은 메뉴와 함께 사라져 포커스가 문서 맨 앞으로 갔다. `CommandMenu`가 사라질 때 포커스를 메뉴 단추로 돌려주고,
  `useModalDialog`는 연 요소가 사라졌으면 그때의 포커스를 돌아갈 곳으로 삼는다 — 닫으면 '이달 채우기'·'기타 작업' 단추로 돌아온다.
- **남은 것** — 입력 중 바깥 누름 확인(A6-046 나머지)은 CLAUDE.md 남은 과제 7에 남겼다. 현황 도킹은 넓은 화면에서 옆에 붙는 칸이라 서랍으로 바꾸지 않았다.

## 2026-12-16 키 없는 Admin SDK 연결 (Vercel OIDC + 워크로드 아이덴티티 제휴)

새 Firebase 프로젝트가 Google Cloud 조직에 속해 있고 조직 정책(`iam.disableServiceAccountKeyCreation`)이 서비스 계정 키 생성을 막아,
`FIREBASE_SERVICE_ACCOUNT_KEY`를 만들 수 없었다(사용자 결정 2026-12-16 — 조직 관리자 없이 진행).

- **서버** — 키가 없고 `GCP_*` 네 값과 프로젝트 id가 있으면 Vercel이 요청마다 주는 OIDC 토큰을 STS에서 바꿔 Firebase Admin 서비스 계정을 가장한다
  (`src/server/firebase/workloadIdentity.ts`). Auth·Monitoring은 직접 교환하는 `WorkloadIdentityCredential`(만료 5분 전까지 재사용), Firestore는 같은 설정을
  google-auth-library `external_account`로 넘겨 만든다 — firebase-admin `getFirestore`는 키·ADC 말고는 `invalid-credential`이다. 키가 있으면 그대로 키다.
- **배포 점검** — `smoke:vercel-readiness`가 키 대신 이 다섯 값을 받는다(`scripts/readiness-core.js`).
- **운영 스크립트** — 자격증명 고르기를 `scripts/lib/scriptCredential.js` 하나로 모으고(네 벌), 키가 없으면 `FIREBASE_ADMIN_CREDENTIAL=gcloud`일 때만 운영자의 gcloud 로그인(ADC)을 쓴다.
- 이 컨테이너에서 가짜 토큰으로 두 경로가 STS까지 가는 것을 확인했다(풀 공급업체의 발급기관 대조에서 거부). 실제 연결은 Vercel 배포에서 첫 관리자 만들기(`/setup`)로 확인한다.

## 2026-12-16 창 접근성 (CLAUDE.md 남은 과제 7 — A6-046 일부·A5-041 일부)

공용 `Modal`은 `aria-modal`·Esc만 있고, 열어도 포커스가 뒤 화면에 남아 Tab이 창 밖(뒤 근무표)으로 샜고, 닫아도 연 단추로 돌아오지 않았고,
창이 열린 채 뒤 화면이 스크롤됐다. 사용자 요청(2026-12-16)으로 진행했다.

- **한 벌** `src/components/ui/useModalDialog.ts` — 열면 창(tabIndex -1)으로 포커스, Tab·Shift+Tab은 창 안을 돌고(창 밖을 마우스로 누른 뒤의 Tab도
  창으로), 닫으면 연 단추로(사라졌으면 아래 창), 열린 동안 문서 스크롤 잠금(사라진 스크롤 막대 폭만큼 오른쪽을 채운다). 겹친 창은 맨 위만 Esc·Tab을 받고,
  한글 조합 중의 Esc(조합 취소)로는 닫지 않는다.
  처음 포커스를 첫 입력칸이 아니라 창 자체로 둔 것은 휴대폰에서 자판이 저절로 올라와 창을 가리기 때문이다(안에 autoFocus 칸이 있으면 그 칸).
- **붙인 곳** — `Modal`(사용처 13곳 그대로), 근무표 열람 창(`WorkerScheduleViewer` — Esc 듣기를 훅으로), 비밀번호 재설정 창(`ResetPasswordDialog` — dialog 역할·제목을
  새로 달고, Esc로는 닫지 않는다: 임시 비밀번호는 닫으면 다시 볼 수 없다). 장기요양 단가 추가·수정 창(`RateTablePanel`)은 직접 그리던 창을 `Modal`로 바꿨다 —
  머리줄·`×`·바탕 누름·Esc 닫기가 다른 입력 창과 같아졌다.
- **남은 것** — 오른쪽 서랍 패널(A5-041)과 입력 중 바깥 누름 확인(A6-046 나머지)은 CLAUDE.md 남은 과제 7에 남겼다.

## 2026-12-16 표 보기 가상화 (CLAUDE.md 남은 과제 2 — 설계 D7-07)

대상자를 다 고른 표 보기는 120~150줄 × 31칸에 근무 단추 ≈6,200개를 한 번에 그렸다. 2026-12-14 측정(U30)에서 첫 그리기가 0.5초를 넘어
과제를 열었고 사용자 요청(2026-12-16)으로 진행했다.

- **보이는 줄만** — 스크롤 칸에 보이는 줄과 앞뒤 8줄만 그리고, 그리지 않는 줄은 위·아래 빈 줄 하나씩이 높이만 채운다(셈
  `src/features/calendar/components/helpers/matrixRowWindow.ts`, 훅 `src/features/calendar/components/useMatrixRowWindow.ts` — 그린 줄은 실제 높이를 재어
  추정을 바꾸고, 같은 '하루 최대 근무 수'의 안 그린 줄에도 그 값을 쓴다). 화면 읽기 프로그램에는 `aria-rowcount`·`aria-rowindex`로 줄 번호를 알린다.
- **고정 머리줄·이름 칸** — 표가 자기 스크롤 칸을 가진다(`src/features/calendar/components/MatrixTable.tsx`). 바깥 칸(`CalendarViews`)은 넘기지 않는다.
- **열 너비** — 머리칸 최소 너비를 모든 줄의 가장 긴 칸으로 정한다(`matrixColumnText` — `src/features/calendar/components/helpers/matrix.ts`). 그린 줄로만 정하면
  세로로 넘길 때 열이 옆으로 흔들린다. 경계선은 칸마다(border-separate) — 잰 높이와 실제 높이가 맞고 sticky 칸의 선도 따라온다.
- **측정 스크립트**(`tests/e2e/matrix-render.measure.js`) — 전체 줄 수(`aria-rowcount`)로 첫 그리기를 보고, 맨 아래로 넘겨 마지막 줄이 그려지는지·열 너비가 그대로인지 확인한다.
- **잰 것**(같은 날·같은 컨테이너 전·후 중앙값) — CPU 배율 1: 지원인력별 310 → 177 ms·대상자별 461 → 197 ms, 배율 4: 1,479 → 765 ms·2,357 → 825 ms.
  배율 4에서 표를 빈 표로 바꿔도 466~566 ms — 남은 몫은 대부분 월 보기를 지우는 시간이다.
- `MatrixView`는 축·빈 상태만 남아 함수 길이 목록(`src/architecture/longFunctions.ts`)에서 빠졌다.

## 2026-12-15 설계 실행 묶음 7-2 — U38 대상자 필드 이름 (E5·E26 재원 몫 — D1-05·D1-06, 새로 세팅 D10-09)

대상자 필드 이름에 한글이 섞여 있었고(`활동지원Voucher`·`장기요양Grade`·전부 한글인 `활동지원명절추가시간` 등 9개), 담당 필드
`assignedStaffIds`에는 지원인력도 들어 있어 이름이 뜻과 달랐다. 재원(복지부·서울시·지역구) 목록은 네 곳에 따로 있었다(설계 1·5단계).

- **새로 세팅**(D10-09 — 운영 데이터가 시험용이라 지워도 된다는 사용자 결정 2026-12-15) — 설계 E5의 아홉 단계(두 이름 쓰기 → 복사 →
  점검 → 옛 이름 삭제) 대신 코드·`firestore.rules`·`firestore.indexes.json`을 새 이름으로 한 번에 바꿨다. 두 이름 읽기·마이그레이션은 없다.
  배포는 색인 → 앱 → rules → 관리 › 데이터 '데이터 초기화' → 다시 입력(운영 점검표 '배포' ①~④).
- **이름** — `activitySupportVoucher`(재원 키 `national`·`metro`·`district`)·`activitySupportCarryoverStartMonth`·`activitySupportCarryoverStartYear`·
  `activitySupportInitialCarryover`·`activitySupportLunarHolidayExtraHours`·`dayActivityExtendedHours`·`longTermCareGrade`·`longTermCareMonthlyAmount`·
  `careCoachAnnualLimit`, 담당 `assigneeIds`(rules의 담당 판정·색인 `clients (assigneeIds, isActive)` 포함). 코드 이름도 따라 바꿨다 —
  `sanitizeAssigneeIds`·`AssigneePicker`·`AssigneeView`·`assigneeNames`. 오류 코드(`invalid-assigned-staff`)와 응답 이름(worker-summary `ltcGrade`)은 그대로.
- **재원 코드표** — `ACTIVITY_SUPPORT_FUND_TABLE`(`src/domain/client/activitySupportFunds.ts` — 라벨·이월)로 모으고 저장 검사·합계·편집 폼·
  편집 칸·상세·자동 생성이 읽는다. 코드표 문서 06 '활동지원 재원'을 대조 테스트 ⑦에 더했다.
- **옛 `시니어SessionLimit`** — 읽기 폴백(`getSeniorSessionLimit`)과 `check:legacy` 점검 `clients-senior-session-limit`를 없앴다. 서버는 그대로 400으로 받지 않는다.
- **변경 이력** — 대상자 기록의 요약 키 `assignedStaffCount` → `assigneeCount`. 데이터 초기화는 변경 이력을 남기므로 화면이 옛 키도 읽는다
  (`src/features/settings/components/auditLogView.ts`).
- 등가 테스트의 옛 라우트 사본(`scheduleWriteCheck.equivalence.test.ts`)은 고치지 않고 옛 이름으로 옮겨 주는 어댑터(`withLegacyNames`)로 돌린다.

## 2026-12-14 설계 실행 묶음 7 — U39 보존 (E59 — D8-06)

근무 불가 월 문서(지난 달 사유까지)·사용자별 호출 제한 버킷·완전 삭제한 대상자의 캐시가 영구로 쌓이고, 이월 요약은 로그아웃해도
탭에 남았다(설계 8단계 '보존 기간').

- **근무 불가 월 문서** — 쓰기마다 `expireAt` = 그 달 끝 + 1년(한국 시각 다음 달 1일 0시 — `availabilityMonthExpireAt`,
  `src/domain/availability/availabilityRetention.ts`). 비우기(DELETE)도 같은 값을 싣는다. 그 날이 지난 달을 채우는 PUT은
  400 `availability-month-expired`(호출 제한도 쓰지 않는다 — TTL이 지울 문서를 되살리지 않게), 비우기는 된다. 관리 › 근무 불가 화면은
  그런 달에 '보존 기간(1년)이 지나 지웠습니다'를 보인다. 상시 문서(`weekly`)에는 없다. 운영자가 `workerAvailability.expireAt` TTL을 켠다(운영 점검표).
- **호출 제한 버킷** — 모든 버킷에 `expireAt` = 창 시작 + 창 길이 + 하루(`rateLimitBucketExpireAt` — 가입 IP 버킷은 그대로 48시간).
  `ExpiringRateLimitBucket` 타입을 `RateLimitBucket` 하나로 합쳤다.
- **대상자 완전 삭제** — 같은 트랜잭션에서 그 대상자의 대상자-월 캐시(`clientId`로 조회 — 근무가 없던 달도 달력을 열면 생긴다)·
  게이트(신호의 `months` 키)·신호 문서를 지운다(`src/server/schedules/clientCachePurge.ts`). 조직 월 게이트의 대상자 맵 항목은 그대로 둔다.
- **이월 요약** — 로그아웃 정리에 `clearHistoricalScheduleCacheOnLogout`(`src/utils/scheduleHistoryCache.ts`)을 등록했다
  (`src/features/app-shell/AppProviders.tsx`). runbook Environment Contract의 '로그아웃 뒤에도 남는다' 한계 문장을 고쳤다.
- **한 번 정리 — 관리 › 데이터 '오래된 기록 정리'**(D10-08 — 운영 스크립트 대신 단추, D10-07과 같은 이유). `POST /api/admin/retention`
  (`src/server/routes/admin/retention.ts`, 계획 `src/domain/admin/retentionCleanup.ts`)이 세어 보기(읽기만)와 정리를 한다 — 보존 기간이 지난
  근무 불가 월 문서 지우기·남는 달에 `expireAt` 붙이기, 창이 시작된 지 이틀 넘은 호출 제한 버킷 지우기(1회 1,000건), 옛
  `reportCaches/monthlyUsage-{YYYY}` 지우기. 배치 450건씩, 바꾼 것이 있으면 변경 이력 '오래된 기록 정리' 1건(종류별 건수만).
  카드 `src/features/settings/components/RetentionCleanupCard.tsx`. 감사 봉투 `auditEnvelope`를 `src/domain/audit/auditEnvelope.ts`로 떼어 냈다(빌더 파일 600줄 상한).

## 2026-12-14 설계 실행 묶음 6 — U37 공휴일·자정 분할을 바꾼 화면의 '영향 받는 근무' (E32 나머지 — D6-03)

공휴일이나 대상자의 '자정 기준 가산 분할'을 바꾸면 이미 저장된 근무의 가산은 그대로인데, 화면은 '근무 창에서 다시 저장하세요'라고만 했다
(관리 › 데이터 '근무 다시 계산'은 날짜 범위를 사람이 옮겨 적어야 했고 대상자를 고를 수 없었다 — 설계 6단계).

- **서버** — `POST /api/admin/schedule-recalc`가 날짜 범위 대신 날짜 목록(`dates`, 31일까지)을 받는다. 읽는 범위가 맞닿는 날짜끼리 묶어
  (`recalcRangesForDates` — `src/domain/schedule/scheduleRecalcTargets.ts`) 범위마다 읽고 계획한다 — 묶은 범위끼리는 읽는 범위가 떨어져 한 근무가 두 계획에 들지 않는다.
  선택 대상자(`clientId`)를 주면 그 대상자의 근무만 고칠 대상이고, 그 인력들의 다른 대상자 근무(인력·날짜 색인)에서 활동지원·자부담을 더 읽어
  일 4h 캡 그룹을 맞춘다 — 계획(`planScheduleRecalc`의 `clientId`)은 캡을 함께 쓰는 근무만 함께 고친다. 없는 대상자는 400 `invalid-recalc-client`.
  변경 이력에 날짜 목록·대상자 이름을 남긴다.
- **공휴일 화면** — 추가·삭제·불러오기로 바뀐 날짜를 닫을 때까지 모은 '공휴일이 바뀐 날짜' 칸(`HolidayRecalcNotice.tsx`)이 '영향 받는 근무 세기'(읽기만) →
  'N건 다시 계산'을 한다. 이번 달 1일 앞의 날짜는 정산이 끝났을 수 있어 기본으로 빼고, 고르면 넣는다(`splitSettledDates`). 안내 문구는 '다시 계산'으로.
- **대상자 화면** — 자정 분할을 바꿔 저장하면 관리자에게 같은 칸(`ClientSplitRecalcNotice.tsx` — 그 대상자의 활동지원·자부담, 이번 달 1일부터 92일),
  사회복지사에게는 관리자에게 부탁하라는 안내(다시 계산은 관리자 경로). 칸을 붙이며 공휴일 불러오기 칸(`HolidayImportBox.tsx`)·대상자 삭제 칸(`ClientDeleteSection.tsx`)을 떼어 냈다.
- 읽기 — 누를 때만 센다(상시 0). 한 번 = 읽는 범위의 근무 수(날짜 하나면 앞 3일·뒤 2일).

## 2026-12-14 설계 실행 묶음 6 — U36 오늘 기준 잔액 (E40 — D6-11)

현황의 잔여는 이번 달에 **적어 둔** 근무를 모두 뺀 값이라, 달 중간에 '지금 얼마 남았나'(1일~어제 실제로 쓴 뒤의 잔액)를 알 길이 없었다(설계 6단계).
묶음 6의 가드(U32~U35)는 계측 기준선과 줄이기(5-2) 뒤라, 의존이 끝난 U36·U37을 먼저 한 PR로 낸다.

- **정본 하나** — `buildRemainingAsOfYesterday`(`src/domain/client/remainingAsOfYesterday.ts`): 배정 − 이번 달 1일~어제 사용, 오늘 0시를 넘는 근무는 근무 시각으로 자른다
  (`getHoursBetweenDates`·`getBonusHoursBetweenDates` — `src/domain/schedule/monthlyAttribution.ts`, 달 나누기와 같은 자정 분할). 시간 바우처는 실근무 + 가산이고
  활동지원 배정은 현황과 같은 `computeActivityLimitParts`, 시니어는 회(공휴일 차감 뒤), 장기요양은 원(근무 시작일 기준), 돌봄코치는 1월~어제의 연간 줄을 더한다
  (이력을 받았을 때만). 잔액은 0에서 멈추지 않는다(음수 = 초과).
- **현황** — 근무자별 실적 아래 '오늘 기준 잔액' 표(`RemainingAsOfYesterdaySection.tsx` — 오늘이 든 달만). 이월 이력을 받는 중이면 '불러오는 중', 못 받으면 이월을 뺀 값과 안내(E34와 같다).
- **사회복지사 홈** — 담당 대상자 카드에 바우처별 한 줄('앱에 적힌 근무로 센 값', `useVoucherBalances.ts`). 근무 범위를 그달 1일부터 받아 대상자-월 캐시를 그대로 쓰고,
  이월 이력은 근무표 데이터 훅에서 떼어 낸 `src/features/calendar/useHistoricalUsage.ts`(같은 탭 저장 키 — 근무표를 열었으면 요청 0), 그 해 단가표는 새 탭 안 공유 구독
  (`createSharedSubscription` — `src/services/shared-subscription.ts`, 마지막 화면이 떠난 뒤 10분 남고 로그아웃 때 닫는다)으로 현황 패널과 나눠 쓴다. 더하는 읽기는 홈마다
  공휴일 색인 1건(1월 2건 — 읽기 모델 사회복지사 세션 +1). 홈 범위가 1일부터라 전달 마지막 날 밤에 시작한 근무의 1일 몫은 홈 카드에서 빠진다(현황 표는 센다).

## 2026-12-14 설계 실행 묶음 5 — U31 쓰지 않는 넓은 읽기 좁히기 (E14 — D3-06)

화면이 쓰지 않는 rules 허용과 한 문서에 섞인 급여 값이 새는 길만 됐다(설계 3단계) — 근무 불가 문서는 화면이 API로만 받는데 관리자·사회복지사가
직접 읽을 수 있었고, 팀 목록은 지원인력·주거코치도 읽었으며, 코치별 급여 파라미터가 근무 코드와 한 문서라 사회복지사·주거코치에게 보였다.

- **rules(운영 승격 뒤 배포)** — `workerAvailability` 직접 읽기를 닫고(`false`), `settings/teamConfig`를 admin·staff로 좁혔다. rules 테스트가 역할마다 고정한다.
- **급여 파라미터 나누기** — `PUT /api/house-coach-config`가 한 트랜잭션에서 프리셋 `settings/houseCoachConfig`와 급여 파라미터 `settings/houseCoachPayroll`(rules `settings/{id}` — admin만)을
  쓰고, 프리셋 문서를 통째로 덮어 옛 `coachParams` 사본을 지운다. 새 문서가 없으면 옛 사본을 읽는다(`resolveCoachPayroll` — 서버의 '새로 넣은 코치' 판정과 관리자 화면 공용).
  급여·주거코치 근무표는 `useCoachPayroll`로 받고(읽기 +1), 받기 전에는 설정 저장·급여 CSV·총액을 잠근다(빈 값으로 덮지 않게). 옛 사본이 남았으면 근무 코드 관리가
  '설정 저장을 한 번 누르면 관리자만 보는 곳으로 옮겨집니다'를 보이고, 고친 것이 없어도 저장할 수 있다. 연차 자동배치 창은 급여 파라미터 맵만 받는다.
- **근무 메모 안내** — 주거코치 근무 창의 메모 칸 이름에 '주거코치 모두에게 보입니다'(교대 근무표라 코치끼리 근무를 보는 것은 그대로).

## 2026-12-14 설계 실행 묶음 5 — U30 일괄 패널 오늘 읽기 알림·표 보기 측정 (E51·E53 — D7-05·D7-07)

월초 일괄 작업(30명 지난달 복사 1회 ≈2,500읽기)이 하루 한도를 넘기는지 사람이 알 길이 없었고, 표 보기 가상화를 할지 정할 측정이 없었다(설계 7단계).

- **오늘 읽기 알림(E51)** — `GET /api/read-usage`(관리자·사회복지사, `src/server/routes/read-usage.ts`)가 오늘 Firestore 읽기 수 하나만 돌려준다(Cloud Monitoring —
  관리자 카드와 같은 인스턴스 1분 캐시, `src/server/monitoring/adminUsage.ts`. 못 받으면 이유 없이 `unavailable`). 지난달 복사·패턴 적용·CSV 패널은 보낼 근무가 생기면
  한 번 받아(탭 1분 기억 `fetchTodayReads`) 같은 계획의 청크별 서버 읽기 합과 더해 50,000을 넘을 것 같으면 '대상자를 나눠 여러 날에 하세요'와 다시 열리는 시각을
  노란 칸으로 보인다(`readQuotaNotice` — `src/features/calendar/components/helpers/chunkedSave.ts`, 칸 `BulkSaveNotices.tsx`). 막지 않고, 못 받으면 알리지 않는다.
- **표 보기 측정(E53)** — `npm run measure:matrix-render`: 에뮬레이터에 대상자 150·인력 120·근무 6,200을 넣고(`scripts/seed-matrix-measure.js`) 운영 빌드로
  근무를 다 받은 뒤 '월' → '표'를 눌러 마지막 줄이 그려질 때까지를 축마다 3번 잰다(`tests/e2e/matrix-render.measure.js`, 설정 `playwright.measure.config.js`).
  이 컨테이너에서 중앙값 지원인력별 506 ms·대상자별 698 ms — 0.5초를 넘어 D7-07대로 가상화 과제(CLAUDE.md 남은 과제 2)를 연다. 가상화 자체는 이 묶음 밖이다.
- e2e 로그인 도우미(`emulatorLogin`·`fillStable`)를 `tests/e2e/helpers.js`로 옮겨 근무표 e2e와 측정이 함께 쓴다.

## 2026-12-14 설계 실행 묶음 5 — U24 읽기 모델 고치기·읽기 계측기 (E42·E43 — D7-02·D7-03)

읽기 모델이 rules `get()`·점검 표시·관리 화면·리포트 미스를 세지 않아 실제보다 작았고, 경로별 실측이 없어 줄이기의 순서를 정할 근거가 없었다(설계 7단계).
설계는 계측기 → 기준선 1주 → 줄이기 순서다(D10-06) — 그래서 묶음 5를 둘로 나눠 이 PR에는 계측기까지 싣고, 줄이기(U25~U29)는 기준선 1주 뒤 5-2로 한다.

- **모델 고치기(E42)** — `scripts/lib/readBudgetModel.ts`(`MODEL_UPDATED_AT` 2026-12-14). 넣은 몫: rules `get()`(`rulesGetReads` — 쿼리마다 사용자 문서 + `in` 값마다 대상자),
  API 요청마다 점검 표시, 지원인력 공휴일 색인, 사회복지사 신호 다시 걸기·할 일 빈 청크·월말 두 달, 시나리오 목록, 평균일 줄로 관리 화면(`adminScreenReads`)·
  급여·자부담 이번 달 미스(`reportMissReads`)·현황 이월 부분 미스·열어 둔 관리자 리스너. 고친 항: 두 번째 세션의 브라우저 캐시(`repeatSessionSavings`), 관리자 현황
  기본 닫힘, 주거코치 레이어(`--coach-layer`), 월초 일괄의 새 달 검증(전달은 하루치)과 write-through 재요청. 평균일 ≈45,900(92% — 경보, 실패 아님)·피크일 ≈58,700.
- **읽기 계측기(E43)** — 서버 핸들러 62곳의 첫 줄 `meterRoute("메서드 경로")`가 그 요청의 Admin SDK 읽기를 경로별로 센다(`src/server/firebase/readMeter.ts` —
  `Firestore.getAll`·`Query.get`·`AggregateQuery.get`·`Transaction.get`·`Transaction.getAll`을 감싼다). 브라우저 구독 32곳은 `listenMetered(라벨, …)`로 바꿔 첫 서버
  스냅샷 크기와 그 뒤 바뀐 문서 수를 세고(캐시 스냅샷 제외), 앱 틀이 5분마다·화면을 떠날 때 `POST /api/read-meter`(토큰만 — 읽기 0, 같은 사람 20초에 1회)로 보낸다.
  두 몫은 인스턴스 메모리에서 5분마다 `readMeter/{태평양 날짜}`에 병합(increment) 쓰기 1건이다. 관리 › 데이터 '읽기 나눠 보기'(누를 때만 `GET /api/admin/read-meter`)가
  서버 경로·화면 구독 상위와 못 센 몫(Monitoring 총량 − 두 계측)을 보인다. 붙이는 자리는 `src/architecture/read-meter.test.ts`가 강제한다(핸들러 첫 줄의 이름 = 파일 경로·메서드,
  `onSnapshot` 직접 호출 금지, 라벨 = 목록). 에뮬레이터·단위 테스트에서는 꺼지고 `READ_METER=0`·`NEXT_PUBLIC_READ_METER=0`으로 끈다. rules는 `readMeter`를 막는다(기본 거부와 같다).
- 두 긴 핸들러가 계측 한 줄만큼 길어지지 않게 — 주거코치 근무 POST의 본문 읽기를 `readShiftBatch`로 빼고(래칫 214 → 204), 데이터 초기화 POST의 확인 문구 읽기를 줄였다.

## 2026-12-14 설계 실행 묶음 4 — U23 겸직 홈·계정 점검·설정 GET 지우기 (E66·E67 — D9-03·D9-04)

겸직의 홈에 자기 근무가 빠졌고(주거코치+지원인력은 주거코치 근무도 '다음 근무'도 없었다), Auth와 사용자 문서의 어긋남 점검은 화면이 없었으며,
아무도 부르지 않는 `GET /api/setup`이 설정 비밀값을 시험할 문을 하나 더 두었다(설계 9단계).

- **겸직 홈(E66)** — 주거코치 역할이 있으면 어느 배치든 '오늘 내 주거코치 근무'(겸직만 홈을 열 때 주거코치 근무 쿼리 +1 — 어제 시작한 밤 근무 포함),
  지원인력 역할이 있고 관리자·사회복지사가 아니면 '다음 근무'(`readsAsWorkerOnly` — 주거코치 겸직 포함). 주거코치 근무 칸은 `src/features/dashboard/components/cards.tsx`의
  `TodayCoachShiftsSection` 하나를 주거코치 전용 본문과 겸직 배치가 함께 쓴다.
- **계정 점검(E67 ①)** — 관리 › 데이터에 '계정 점검' 카드(`src/features/settings/components/AccountCheckCard.tsx`). 누를 때만 `GET /api/admin/accounts`를 부르고
  (사용자 문서 전부 + Auth 목록), 어긋난 사람마다 이름·문제·고치는 곳(관리 › 계정 또는 운영자의 Firebase 콘솔)을 보인다. 응답 항목에 이름을 싣는다(이메일은 싣지 않는다).
- **설정 GET 지우기(E67 ②)** — `GET /api/setup`과 그것만 쓰던 404 오류 코드를 지웠다. 첫 관리자 만들기는 `POST /api/setup` 그대로다.

## 2026-12-14 설계 실행 묶음 4 — U22 되돌리기 보강 (E65 — D9-02)

실행 취소가 근무 창·할 일 창의 수정만 담아 끌기(모바일 길게 누르기 포함)와 여러 건 만들기를 되돌릴 수 없었고, 바로 쓰는 패널은 실제 근무에 쓴다는 것을 적지 않았다(설계 9단계).

- **저장 응답의 id** — `POST /api/schedules`가 `ids`(저장한 근무의 id — 받은 항목 순서)를 함께 돌려준다. 서비스 `saveSchedulesBatch`는 새로 만든 근무의 id만 돌려주고
  진행 알림에도 싣는다(응답에 없거나 수가 다르면 빈 목록 — 모르는 것을 지우지 않는다). 저장 결과 지문은 응답의 id만큼 바뀌었다(id를 빼면 그 전 지문과 같다 — 확인함).
- **끌기 → 실행 취소** — 옮긴 근무는 직전 문서(2인 표시 포함)를 다시 저장하고, 복사한 근무는 서버가 준 id를 지운다(`useUndoStack`의 `created` 항목). 옮긴 할 일도 넣는다.
  시나리오·주거코치 근무·할 일 복사는 넣지 않는다.
- **방금 만든 N건 지우기** — 지난달 복사·패턴 적용·CSV·일괄 작성의 끝 안내(10초)에 단추를 붙인다. 지우기 전에 건수를 묻고, 나눠 보내다 멈춘 안내에는 저장된 청크의 근무만.
  지우고 나면 지난달 복사·패턴 적용은 검증 조회를 다시 읽는다(`src/features/calendar/components/justCreatedSchedules.tsx`).
- **바로 저장 한 줄** — 네 패널 머리에 '실제 근무에 바로 저장합니다.'(일괄 수정은 지우기 안내 없이). 바우처 조정 제안은 단추 대신 보내기 전에 건수와 함께 묻는다.

## 2026-12-14 설계 실행 묶음 4 — U21 바꿀 때 알림·이월 빈틈·급여 한 식 (E31·E34·E37 — D6-02·D6-05·D6-06·D6-09)

과거 달은 지금 설정으로 다시 계산되는데 바꾸는 사람이 몰랐고, 이월 이력을 못 받으면 현황이 부푼 숫자를 보이고 패턴 적용이 막히지 않았으며,
급여 화면의 주거코치 금액이 표마다 달랐다(설계 6단계).

- **바꿀 때 알림(E31)** — 단가표는 그 해에 지난 달이 있으면 띠를 늘 보이고 고치기·지우기·엑셀·전년도 복사 전에 '그 달 장기요양 금액도 바뀐다'고 묻는다
  (`src/features/settings/components/pastMonthsNotice.ts`, 편집 동작은 `src/features/settings/components/useRateTableEditor.ts`로 나눴다).
  대상자 편집에서 저장된 복지부 배정을 바꾸면 '올해 지난달까지의 이월도 다시 계산된다'와 '이월 시작 연·월을 이번 달로' 단추를 보인다
  (`src/features/settings/components/client/ActivityVoucherSection.tsx` — 처음 넣는 배정은 알리지 않는다). 연차 부여일수는 고치는 동안 '모든 해의 잔여를
  이 값으로 센다'(`src/features/settings/components/StaffLeaveEntitlementField.tsx`).
- **이월 빈틈(E34)** — 이력을 못 받으면 현황은 받는 중과 같이 이월을 뺀 기본 배정 + 경고, 패턴 적용은 단추를 막는다. 문구를 실제대로('이월이 부푼다').
  옛 대상자 '해마다 다시 시드' 경고는 목록·편집기 모두 `reseedsCarryoverEveryYear` 하나 — 시작월만 1월이 아니고 시작값 0인 사람도 경고한다.
- **급여 한 식(E37)** — 급여 표의 줄을 인력 × 급여 종류로 나누고(`applyPayrollRates`), 주거코치 줄의 월급은 주거코치 표의 총급여(8항목)다 — '총 월 지급액'·CSV도 같은 값.
  시급 키는 `{uid}/{급여 종류}`(`payRateKey`), 옛 `uid` 키는 모든 종류의 기본값으로 읽는다. 서버는 목록 밖 종류·자부담의 종류 키를 400으로 막고, 옛 키가 있던 사람에게 종류 키를 더하면 사용자 문서를 다시 읽지 않는다.
  상세 기록·CSV의 주거코치 근무는 건별 금액 대신 '주거코치 월급여에 반영'. 고정값: 야간 1번(근로 11h·연장 3h·야간 8h, 시급 20,000) 주거코치의 급여 표 금액 330,000 → 374,000원.
- 화면 조각을 나눠 긴 함수 래칫을 줄였다 — `PayrollTables.tsx`·`limitInputs.tsx`, `ClientLimitsEditor`·`PayrollPanel`·`buildPayrollCsv`는 목록에서 빠졌다.

## 2026-12-09 설계 실행 묶음 4 — U20 공휴일 불러오기 (E22 — D4-06)

다시 불러오기가 관리자가 수동으로 넣은 날의 이름·표시를 덮었고, `isManual`이 '사람이 넣음'과 '근로자의날 자동 추가' 두 뜻이었으며, 지운 공휴일이 조용히 다시 생겼다(설계 4단계).
- 수동 날짜 보존 — 수동 표시 없는 항목(불러오기)은 저장된 수동 날짜를 덮지 않는다(이름이 달라도). 저장 응답 `keptManualDates`.
- 자동 추가 표시 — 불러오기가 채운 근로자의날은 새 `holidays.isAutoAdded`(목록 '자동 추가', 변경 이력 '(자동 추가)'). 수동과 함께 두면 400.
  옛 불러오기가 수동으로 적은 근로자의날은 수동으로 남는다 — 지우고 다시 불러오면 자동 표시가 된다.
- 결과 확인 — 저장 응답 `createdDates`(없던 날 — 지운 공휴일이 다시 생긴 것 포함)와 그대로 둔 날을 공휴일 화면이 닫을 때까지 이름과 함께 보인다
  (`useHolidayImport.ts`·`HolidayImportResult.tsx`로 뗐다).
- 운영 영향 — 읽기·쓰기 수 그대로. 배포 순서 제약 없음(rules·색인 그대로). 근로자의날 바우처별 식(E38)은 사용자 답 대기.

## 2026-12-09 설계 실행 묶음 4 — U19 시나리오 반영 표시 (E21 — D4-05)

반영한 시나리오가 목록에 그대로 남고 '반영 중단' 표시는 브라우저 메모리뿐이라, 새로 고침 뒤 같은 시나리오를 다시 반영할 수 있었다(설계 4단계).
- 반영 결과 — 시나리오 문서에 `promotion`(반영됨·중단, 시각·사람·보낸 건수). 반영한 화면이 끝에 새 `PATCH /api/schedule-scenarios`로 남긴다(소유자·admin, 쓰기 1, 감사 없음 —
  근무 쓰기가 남긴다). 남기지 못해도 반영은 되돌리지 않고 '다시 반영하지 마세요'를 알린다.
- 편집 저장(POST)은 문서를 통째로 바꾸므로 저장된 반영 결과를 같은 트랜잭션에서 읽어 옮겨 싣는다(본문의 값은 받지 않는다) — 늦게 온 편집 저장이 표시를 지우지 않는다.
- 화면 — 목록이 '반영됨'·'반영 중단'과 시각·사람·건수를 보인다. 반영됨은 확인 창에서 '확인했습니다. 다시 반영합니다'에 체크해야 반영하고, 중단은 새로 고침 뒤에도 막는다.
- 운영 영향 — 반영마다 쓰기 +1. 배포 순서 제약 없음(rules·색인 그대로 — 시나리오 쓰기는 원래 서버만).

## 2026-12-09 설계 실행 묶음 4 — U18 계정 정리 (E18 — D4-02)

계정 사용 중지·다시 켜기·역할 변경이 확인 없이 바로 바뀌었고, 끈 계정의 담당은 대상자 화면에 보이지 않아 뺄 수 없었으며, 남은 근무 불가·연차 부여 키는
지울 길이 없었다(설계 4단계). 승인 대기 계정은 `/active`로 승인 없이 켤 수 있었다.
- 확인 창 — 계정 목록의 사용 스위치·역할 배지 저장, 계정 수정 창의 역할 저장이 `AccountChangeConfirm`을 거친다(역할은 빼거나 사회복지사·지원인력을
  더할 때만). 그 변경으로 뜻이 바뀌는 것만 count()로 센다 — 내일부터의 근무·주거코치 근무·활성 담당 대상자(최대 3읽기). staff ↔ worker는 담당 배열을
  함께 쓴다고 알린다. 문장 `account/accountChange.ts`, 동작 `account/useAccountChanges.ts`, 수정 창의 담당 대상자 목록은 `account/AccountClientsPicker.tsx`로 뗐다.
- 사용 중지된 담당자 — 관리자 담당자 선택기가 사용 중지·없는 계정을 따로 한 줄로 보이고 눌러 뺀다(읽기 보기는 '(사용 중지)'). 관리자 담당자 목록
  구독(`subscribeStaffAndWorkers`)이 사용 중지 계정도 받는다(그 수만큼 읽기 +).
- 남은 키 — 근무 불가 비우기(DELETE·빈 목록·상시 미설정)와 연차 부여 `PUT { days: null }`(새 — 키 삭제, 변경 이력 '연차 부여 비움')은 계정 문서만 있으면 된다.
  사용 중지 창이 끄기 전에 남은 상시 근무 불가·연차 부여일수를 읽어 '비웁니다(추천)'로 끈 뒤 비운다. 계정 수정 창은 사용 중지 계정에 '🧹 남은 … 비우기'.
- 승인 대기 — `PATCH /api/admin/users/[uid]/active`가 승인 대기 계정을 켜지 않는다(409 `account-pending-approval` — 새 코드, Auth를 바꾸기 전에 판정).
- 운영 영향 — 창을 열 때 count() 최대 3 + 남은 키 읽기 최대 3, 비우기 키마다 쓰기 1 + 변경 이력 1. 배포 순서 제약 없음(rules·색인 그대로 — 쓰는 색인은 이미 있다).

## 2026-12-09 설계 실행 묶음 4 — U17 대상자 지움 정리 (E17 — D4-01)

대상자를 비활성화해도 미래 근무·할 일·켜진 패턴이 그대로 남아, 화면에서는 사라진 근무가 그 인력의 겹침 판정·가산·급여에 계속 들어갔고 정리할 화면도 없었다(설계 4단계).
복구는 확인 없이 담당·근무를 조용히 되살렸다.
- 확인 창 — '비활성화 (이력 보존)'이 `ClientDeactivateDialog`를 연다. 내일부터의 근무·할 일 건수와 켜진 반복 패턴 수를 count()로 보이고(≈3읽기),
  '함께 지웁니다(추천)'가 기본으로 켜져 있다. 풀면 남는 근무가 판정·급여에 든다고 알린다. 오늘 근무는 지우지 않는다(이미 했을 수 있다).
- 정리 — `src/services/client-cleanup.service.ts`가 켜진 패턴을 끄고(늘) → 근무 → 할 일을 **일반 경로**로 지운 뒤 대상자를 비활성화한다.
  도중에 멈추면 대상자는 그대로 두고 그때까지 한 것을 알린다 — 다시 누르면 남은 것만 센다.
- 복구 확인 — '복구'가 확인을 받는다(끈 패턴은 꺼진 채로 남는다).
- 운영 영향 — 지울 때만 읽기(count 3 + 정리할 문서 수)와 일반 삭제·끄기의 쓰기. 서버 라우트는 바뀌지 않았다.

## 2026-12-09 설계 실행 묶음 4 — U16 변경 이력이 전이를 구분한다 (E20 — D4-04)

변경 이력에서 대상자 지움과 완전 삭제가 같은 기록, 복구는 '수정', 근무 삭제 되돌리기는 '새 근무', 역할 변경은 대표 역할 하나만 남아 무슨 일이 있었는지 알 수 없었다(설계 4단계).
- 대상자 — 복구는 `client.restore`(활성이 아니던 대상자를 `isActive: true`로 저장할 때 — 필드 없는 옛 문서 포함), 완전 삭제는 `client.hardDelete`. 지움은 `client.delete` 그대로.
- 역할 — 계정 수정이 역할을 고쳤고 집합이 달라지면 요약에 `rolesBefore`·`rolesAfter`(`buildUserAdminAuditLog`의 `roles` — 순서만 다르면 싣지 않는다). 화면은 '역할 주거코치·지원인력 → 주거코치'.
- 근무 되돌림 — 쓰기 계약에 선택 `undo: true`(`ScheduleWriteInput` — true만 받는다)를 두고 근무 창 삭제 되돌리기·이달 삭제 되돌리기·실행 취소가 싣는다. 서버는 판정을 그대로 하고
  변경 이력 요약에만 `undo`를 남긴다(근무 문서에는 쓰지 않는다). 시나리오 스냅샷은 필드를 골라 담아 표시가 들어가지 않는다. 화면은 '(되돌림)'.
- 옛 기록은 고치지 않는다 — 그 전의 복구·완전 삭제·되돌림은 예전 라벨 그대로 보인다. 읽기·쓰기 0.

## 2026-12-08 설계 실행 묶음 3 — U15 주거코치 쓰기 수 검사·주 락 (E9 — D2-04 · E39 ⑤)

주거코치 근무 저장은 커밋 전 쓰기 수를 세지 않아 큰 요청이 커밋에서 불투명한 500으로 끝날 수 있었고, 같은 코치·같은 주의 다른 날을 동시에 저장하면
날짜 락이 달라 서로의 새 근무를 보지 못한 채 둘 다 주 52시간 검사를 통과할 수 있었다(설계 2·6단계).
- 쓰기 수(E9) — `houseCoachSaveWriteCount`(`src/domain/coach/houseCoachWriteCost.ts` — 근무·변경 이력 2/건 + 날짜 락 + 주 락 + 월 게이트)가 `MAX_SCHEDULE_TRANSACTION_WRITES`를 넘으면
  POST·DELETE가 락을 잡기 전에 409 `schedule-batch-writes-exceeded`(근무 저장과 같은 코드·문구). 시험이 센 수와 트랜잭션의 실제 쓰기(게이트 포함)를 대조한다.
- 주 락(E39 ⑤) — 저장할 **근무**의 (코치·시작일의 주)마다 `scheduleMutationLocks/coachWeek-{월요일}-{coachId}`를 날짜 락과 한 번에 읽고 쓰기 단계에서 지운다(`collectCoachWeekLockIds`).
  마커(주휴·연차·교육·회의)·삭제·수정 전 근무는 주 합계를 늘리지 않아 잡지 않는다.
- 근무표 가져오기 — 200칸 고정 묶음 대신 같은 식으로 나눈다(`splitHouseCoachSaves` — 항목 200·쓰기 상한 안, 받은 순서 그대로). 코치 7명 × 한 달은 그대로 200 + 17칸이다.
  연차 자동배치는 삭제와 저장이 한 트랜잭션이어야 해 나누지 않는다(넘으면 409 문구).
- 운영 영향 — 주거코치 저장마다 (코치·주) 수만큼 락 읽기·삭제(보통 1). 같은 코치·같은 주를 동시에 저장하면 한쪽이 다시 돈다(다 쓰면 409 `schedule-busy`).
  라우트의 두 범위 조회를 `readCoachShiftsInRange` 하나로 모았다(읽는 순서·조건 그대로).

## 2026-12-08 설계 실행 묶음 3 — U14 사람 이름은 현재 이름 먼저 (E16 — D3-04)

대상자 이름은 화면이 현재 이름을 쓰는데 인력·코치 이름은 저장 당시 사본만 보여, 개명하면 같은 화면에 옛 이름(카드·급여 행)과 새 이름(필터·요약 제목)이 섞였다(설계 3단계 '이름 사본').
- 도우미 하나 — `src/domain/shared/personName.ts`(`buildPersonNameMap`·`resolvePersonName`·`withCurrentWorkerNames`·`withCurrentCoachNames`): 현재 이름 → 사본 → '이름 없음'.
  바뀐 것이 없으면 같은 배열을 돌려준다(달력 memo 의존성·읽기 예산). 묶는 키는 늘 id다.
- 화면 — 달력 뷰 모델이 근무·주거코치 근무를 카드·아젠다·매트릭스·CSV·인쇄·현황에 넘기기 전에 바꾼다(디렉터리 + 로그인 사용자 — 지원인력 본인 이름은 0읽기).
  홈(사회복지사·관리자 — 관리자 홈은 디렉터리 1건을 새로 읽는다, users 폴백 없음)·관리 › 패턴·이달 채우기 패턴 목록도 같다. 디렉터리에 없는 사람(사용 중지)은 사본.
- 명세 — 급여·자부담 캐시 v4가 `directories/workers`가 완전할 때만 현재 이름을 쓰고(아니면 사본 — 같은 입력에 같은 결과) `reportSources/workerNames-all` 게이트를 함께 본다.
  게이트는 계정 수정·사용 중지·다시 사용이 디렉터리 이름을 바꿀 때 같은 트랜잭션에서, 디렉터리 재생성은 같은 배치에서 올린다(`queueWorkerNameGateBump` — 메모만 바꾸거나 사회복지사 개명은 올리지 않는다).
- 그대로 둔 것 — 근태 `staffName`(기록)·시나리오 스냅샷 저장값·반영 확인 창·근무 다시 계산 미리보기·변경 이력. 저장된 사본을 고치는 백필은 없다.
- 운영 영향 — 명세 캐시 미스마다 읽기 1, 이름이 바뀌는 계정 저장마다 쓰기 1. 배포 뒤 첫 명세는 캐시 판(v4)이 바뀌어 한 번 다시 계산한다.

## 2026-12-08 설계 실행 묶음 3 — U13 쓸 때 참조 검사·권한 빈틈 (E12 — D3-03 · E13 — D3-05)

서버가 쓰는 참조 몇 개가 계정을 보지 않았고(담당자 배열·코치 급여 파라미터·시급 키), 사회복지사의 쓰기 판정이 경로마다 순서·술어·코드가 갈렸다(설계 3단계 '권한 빈틈').
- 쓸 때 참조 검사(E12) — 대상자의 **새로 넣는** 담당자는 활성 사회복지사·지원인력 계정(400 `invalid-assigned-staff` — `isEligibleClientAssignee`, 대상자 저장 트랜잭션이 그 사용자 문서만 읽는다),
  주거코치 설정의 새 코치 급여 키는 활성 주거코치(400 `invalid-coach` — 설정 저장이 트랜잭션이 됐다), 시급표의 새 키는 급여 = 사용자 문서·자부담 = 대상자 문서가 있어야 한다
  (400 `invalid-monthly-rate-target`). 이미 있던 id는 다시 보지 않는다 — 사용 중지된 담당자가 남은 대상자도 저장된다. 연차 부여는 이미 400 `invalid-staff`였다.
  시급 키는 **있는지만** 본다 — 시급은 그 달 기록에 든 사람의 값이라 역할·활성을 보면 지난달 정산과 '지난달 불러오기'가 막힌다(그 달·전달 표에 있던 키는 다시 보지 않는다, D3-03의 해석).
- 계정 경로 하나(E13 ①) — `staffLinkedToWorker`(`src/domain/access/permissions.ts` — 활성 대상자를 함께 맡는다)를 비밀번호 재설정과 소속·메모 수정이 함께 쓴다(조회 `src/server/access/staffWorkerLink.ts`).
  재설정은 지운 대상자만 공유해도 통과했고, 소속·메모 수정은 담당과 무관했다 — 이제 둘 다 403 `unassigned-client`.
- 범위 먼저(E13 ③) — 근무 저장·사전 판정(`checkScheduleWrite`)·대상자·할 일·패턴이 사회복지사의 범위를 대상자 상태·인력 배정보다 먼저 본다. 담당 밖·문서 없는 대상자는 활성 여부와
  무관하게 403 `unassigned-client`, 담당인 지운 대상자만 `client-not-found`(사용자 결정 2026-11-25). 성공한 저장과 읽기 집합은 그대로다(지문 — 거부 코드만 바뀌었다).
  고정 사본(`legacyPostLoop`·`legacyValidateScheduleSave`)은 고치지 않고 동치 테스트에 순서 어댑터를 얹었다.
- 술어 하나(E13 ④) — 할 일·패턴의 대상자 활성도 `=== true`(필드 없는 옛 대상자에게 저장은 400 `invalid-client`), 패턴도 `staffClientMutationError`를 쓴다.
  지운 대상자의 패턴은 관리자가 지우고 끄고 활성 대상자로 옮긴다(A3-028 — 그 자리 수정·다시 켜기는 400). 지울 때 함께 끄기·확인 창은 U17(E17).
- 테스트(E13 ② ⑤) — 같은 팀이지만 담당이 아닌 대상자로 대상자·근무(에뮬레이터)·할 일·패턴 쓰기 403을 고정했다. 역할 행렬에 `POST /api/ai/parse-roster`와 역할 순서를 바꾼 겸직
  (worker+admin·worker+staff·worker+coach)을 넣었다.
- 운영 영향 — 소속·메모 수정과 재설정에 담당 조회 1건(색인 `clients (assignedStaffIds, isActive)`는 이미 있다). 대상자·설정 저장은 새 id 수만큼 읽기가 는다. 화면 문구는 오류 코드표 그대로다.

## 2026-12-08 설계 실행 묶음 3 — U12 '없음' = 키 삭제·정본 하나·쓸 때 검사·역할 폴백 점검 (E2 — D1-01 · E3 — D1-03 · E27 — D5-04 · E11 — D3-02)

'없음'을 키 없음·`[]`·`""`·`{}` 여러 모양으로 저장했고, 같은 개념이 두 곳(시니어 한도·패턴 공휴일·활동지원 합계·팀 목록)에 있었고, 쓸 때 목록과 대조하지 않는 값(등급·역할·근무 코드)이 있었다(설계 1·5단계).
- '없음' = 키 삭제(E2) — 계정 수정의 빈 소속·메모(`src/server/routes/admin/users/[uid].ts`), 가용성 월별 빈 목록 저장·DELETE(`src/server/routes/worker-availability.ts`)가 `FieldValue.delete()`로 키를 지운다.
  상시 DELETE도 `{}`(모든 요일 불가) 대신 키 삭제(= 미설정 — 화면은 부르지 않는다, 모든 요일 불가는 PUT `{ weekly: {} }`). 읽기는 옛 `[]`·`""`도 '없음'으로 받는다.
- 정본 하나(E3) — 서버가 옛 `시니어SessionLimit`을 받지 않고, 패턴은 `holidayPolicy`만 쓴다(옛 화면 탭의 `skipHolidays`는 받아 바꿔 쓴다, 변경 이력 요약에서도 뺐다).
  활동지원 월 한도 = 재원 합을 서버가 강제(400 `client-activity-total-mismatch` — 한도·재원을 건드린 저장만), 대상자·계정의 팀을 `settings/teamConfig.teams`와 대조(400 `invalid-team`,
  지금 팀은 유지 — `configuredTeams`·`unlistedTeams`, 저장마다 설정 1읽기).
- 쓸 때 검사(E27) — 대상자 장기요양 등급은 목록 안(새로 쓰거나 바꾼 값만, 400 `invalid-ltc-grade` — 편집 칸은 목록 밖 옛 값을 '다시 골라 주세요'로 보인다), 역할은 `parseRolesInput`
  (모르는 값이 섞이면 400 `invalid-roles` — 계정 생성·수정·가입 승인), 주거코치 근무 코드는 하루 유형 예약어·대소문자만 다른 중복을 거부(400 `invalid-house-coach-code`, 설정 화면도 같은 검사 —
  `isReservedRosterCode`·`rosterCodeKey`).
- 역할 폴백(E11) — `rolesShape`·`ROLE_SHAPES_NEEDING_REVIEW`(`src/domain/access/roles.ts`)와 서버 방향 테스트. `migrate:roles`는 rules·서버가 다르게 보는 계정(빈 배열·모르는 값뿐·배열 아님)이 있으면
  목록을 보이고 쓰기 전에 멈춘다(`--roles-reviewed`로 진행).
- `check:legacy` — 점검 목록을 `scripts/lib/legacyDataCheckList.ts`로 나누고(600줄 상한) count() 5건(`clients-senior-session-limit`·`clients-ltc-grade-unlisted`·`patterns-without-holiday-policy`·
  `patterns-unlisted-service`·`patterns-day-of-week-number`)과 `--detail` 2건(`clients-service-limit-unlisted-keys`·`users-roles-needs-review`)을 더했다. 에뮬레이터 테스트가 `not-in`의 null 제외·
  배열이 범위 비교에 걸리지 않음을 확인한다. 운영 시나리오 7의 줄 번호도 지금 코드에 맞췄다.
- 운영 영향 — 재원 합과 한도가 이미 다른 대상자는 한도를 고칠 때 재원 칸을 맞춰야 저장된다. 목록 밖 팀·등급은 그대로 두면 막히지 않는다.

## 2026-12-08 설계 실행 묶음 3 — U11 능력표·코드표 한 벌·이름 정리 (E25 — D5-02 · E26 — D5-01 · E29 — D5-06)

서비스 정보가 능력표 밖 다섯 곳에 있었고 표에 없는 능력이 한글 이름 비교 59줄로 흩어져 있었다. 역할·근태·주거코치 하루 유형·등급도 목록이 여러 벌이었다(설계 5단계 부족한 점 1·2·5).
- 서비스(E25) — `src/domain/service/serviceRegistry.ts`에 표시 칸(`display` — 약어·색·배지·카드·설명, 표 밖은 `serviceDisplay`가 회색)과 능력 칸(회차 단위·연간 한도·시니어 겹침 예외·
  확장형 선택·자부담·가산 순위)을 넣었다. `src/constants/services.ts`·`src/constants/colors.ts`와 용어집의 서비스 설명은 지웠다. 이름 비교는 술어(`hasAnnualLimit`·`countsSessions`·
  `isActivityVoucherService`·`overlapsVisitServices`·`hasExtendedOption`·`isSelfPayService`·`typeABonusPriority`)로, 조회 값은 `ANNUAL_LIMIT_SERVICE`·`SELF_PAY_SERVICE`로.
  근무·패턴 CSV 읽기는 능력표를 읽어야 해 `domain/schedule/scheduleCsv.ts`·`domain/voucher/patternCsv.ts`로 옮겼다(shared → service는 디렉터리 순환).
- 코드표(E26) — 역할 `ROLE_TABLE`(라벨·배지, CSV 별칭도 표에서), 장기요양 등급 `LTC_CLIENT_GRADES`·`LTC_RATE_GRADES`(두 벌의 내용이 달랐다), 근태 `STAFF_ATTENDANCE_TYPE_TABLE`
  (라벨·차감 일수 — 라우트 사본·if 문 정리), 주거코치 하루 유형 `HOUSE_COACH_DAY_TYPE_TABLE`(라벨·짧은 글자·색 — 근무표 칸·카드·모달·CSV 별칭), 공휴일 처리 `PATTERN_HOLIDAY_POLICY_TABLE`,
  건너뜀 이유 `SKIP_REASON_LABELS`(자동 생성 화면과 AI 조정의 문구가 달랐다). 대조 테스트 ⑦에 장기요양 등급을 더했다. 재원은 필드 이름과 함께 U38.
- 이름(E29) — 근무표 '바우처' 거르기 → '서비스', 변경 이력 거르기 9 → 17개(`AUDIT_RESOURCE_LABELS` — 빠지면 tsc), 급여·엑셀 저장의 '주거코치' → '주거코치 근무'(급여 캐시 v3),
  공휴일만 패턴 표시 '공휴일만 적용' → '공휴일만'.

## 2026-12-08 설계 실행 묶음 3 — U10 오류 코드표 (E28 — D5-05)

서버 코드 107개를 화면 문구 표 11곳이 따로 다뤄 13개는 원문 코드가 보였고, 영어 본문 11곳, 업무 거부인데 500이 되는 코드가 있었다(설계 6단계 부족한 점 4).
- 표 `src/domain/shared/apiErrorCodes.ts` — 코드 → 묶음·상태·기본 문구. `apiErrorStatus`가 표에서 상태를 읽고(표 밖 500), 근무 경로만 `*-not-found` 400을 덮는다.
  `apiError(code: ApiErrorCode)`라 표 밖 코드는 tsc가 막는다. 영어 본문 11곳(최초 설정·공휴일·계정 활성 상태 등)은 같은 상태의 코드로 바꿨다.
- 상태 — 업무 거부(`inactive-client`·일일·연간 한도·2인 정원·쓰기 상한·최초 설정 끝남/진행 중)는 409, AI 거부·형식 오류 502, `ai-not-configured` 503. 500은 서버 실패 5개뿐.
- 화면 — 문구 표 11곳(근무·리포트·계정·가입·비밀번호·시나리오·AI·초기화·근무 다시 계산·대상자·근무 불가 등)이 `apiErrorText`(표 문구 + 기능별 덮어쓰기) 하나를 쓴다.
  표 밖 원문은 기본 문구 뒤 괄호로(진단용), 한국어 원문은 그대로. 끝난 세션 안내 문구도 표에서 읽는다.
- 비밀번호 길이 상수는 `src/domain/shared/inputLimits.ts`로(표 문구가 쓴다).
- 구조 테스트 `src/architecture/api-error-codes.test.ts` — 던지는 코드 ⊆ 표, 죽은 키 없음, 상태 범위·500 목록.

## 2026-12-08 설계 실행 묶음 3 — U9 타입을 저장 모양에 (E1 — D1-02 · E6 — D2-01)

사전 필드 표와 타입의 차이가 래칫(`KNOWN_FIELD_GAPS`)에 20건 있었다 — 저장되는데 타입이 없는 문서·필드. 이제 0이다.
- 원본(E1) — `Client.updatedAt`, 설정 3문서 `src/types/settings.ts`(`StaffLeaveEntitlements`·`HolidayApiConfig`·`BootstrapState` — 쓰는 곳은 `satisfies`), 감사 로그 봉투의 `summary`.
  필수·선택을 실제대로 — `Schedule.note`는 선택(옛 문서·주거코치 응답에 없다), `Pattern.updatedAt`·`UnitPrice.updatedAt`은 필수(서버가 늘 쓴다 — 패턴 저장 입력 타입에서 뺐다).
- 파생(E6) — 디렉터리·공휴일 색인·신호·데이터 초기화 문서 타입은 각 도메인 파일, 게이트·캐시는 `src/server/cache/reportCacheDocs.ts`(`writeCache`가 `ReportCacheDoc`만 받는다), 레이트리밋 버킷은
  `src/server/security/rateLimit.ts`. 재생성·초기화 시작·버킷 쓰기는 `satisfies`로 묶었다.
- 사전 — 타입에 있는데 사전에 없던 저장 필드(캐시의 `scope`·`year`·`month`·`computedAt`·`recompute`, 게이트·신호·색인의 `updatedAt`, 초기화의 `ownerUid`·시각·`lastError` 등)를 더했다.
  대조 테스트 ④는 특정 꼴 문서(`reportCaches/payroll-{YYYY-MM}`)가 같은 컬렉션의 일반 꼴(`{id}`) 필드를 물려받게 했다.

## 2026-12-08 설계 실행 묶음 2 — U8 테스트 파일 1행 경로 주석 (E56 — D8-03)

규칙이 테스트 파일을 면제하고 `tests/`는 보지도 않아 테스트 파일 100여 개에 경로 주석이 없었다(설계 8단계 부족한 점 9).
- `src/architecture/pathComments.ts` — 테스트 파일도 요구하고, `tests/`(e2e spec·도우미 포함)를 보고, `// tests/…` 머리와 그 모양의 떠돌이 줄을 알아본다.
  `src/architecture/path-comments.test.ts`가 세 폴더를 다 걷는다.
- 1행 경로가 없던 107개 파일에 넣었다 — `// @vitest-environment jsdom`·`/* eslint-env */`·한글 설명은 2행으로 내려갔다(이미 많은 파일이 이렇게 써 환경 주석은 그대로 동작한다).
- 규칙 문장 — CLAUDE.md·`docs/module-index.md`.

## 2026-12-08 설계 실행 묶음 2 — U7 문서 대조 테스트 (E55 — D8-02)

문서가 코드·저장소와 어긋나도 테스트가 13개 문서만 봤다(설계 8단계 부족한 점 2·3).
- **T1 문서 지도** — `docs/설계-체계/09-문서-거버넌스.md` '문서 지도'에 '파일별' 표(저장소의 md 전부 × 분류). `src/architecture/document-map.test.ts`가 표 = 실제 md(`vibecoding/` 밖)와
  분류(정본·계획(열림)·기록·낡음)를 보고, 기록만 머리 한 줄 `기록(날짜)`가 있는지 본다. 표 읽기는 `src/architecture/documentMap.ts` 하나.
- **T2 경로 대조 넓히기** — `src/architecture/document-paths.test.ts`의 대상이 지도의 정본 전부(README·운영·배포·기능 설명·흐름도·오류·점검표·설계 — 이력 `docs/changelog.md`·
  발견사항 목록은 뺀다). 걸린 낡은 경로를 고쳤다 — 무료 한도 문서의 옛 `src/utils`·`src/lib` 경로, 기능 설명의 빈 중괄호 표기, 산출물 파일 이름(`<덤프 폴더>/summary.json` 꼴).
- **T3 모듈 지도 완전성** — `src/domain`·`src/server`·`src/features` 아래 폴더가 모두 `docs/module-index.md`에(빠졌던 `server/ai` 행을 더했다).
- **T4 따로 늙는 숫자** — CLAUDE.md·모듈 지도에서 테스트 수·구조 규칙 수·긴 함수 수·domain 폴더 수·하네스별 테스트 수를 지우고 테스트가 그런 숫자를 막는다.
  '최신 검증'은 날짜·커밋 한 줄, 두 문서 머리의 '마지막 업데이트' 요약은 이 파일로.
- **T5 단계 문서 모양** — 설계 단계 문서(01~11)가 '이 문서로 답할 수 있어야 하는 질문'·'결정' 두 절로 끝나고 '확인' 칸이 `테스트`·`코드`·`문서`·`확인 필요` 중 하나로 시작한다
  (상태 문서의 '같음'·코드표의 '타입'을 고쳤다).

## 2026-12-08 설계 실행 묶음 2 — U6 문서 정리·운영 점검표·저장 모양 절차 (E54 · E57 · E58 — D8-01·D8-04·D8-05·D8-09)

어느 문서가 지금 상태이고 어느 것이 기록인지, 운영자가 무엇을 해야 하는지 한 곳에서 보이지 않았다(설계 8단계 부족한 점 1·4·5).
- **기록 머리** — 분석 문서(발견사항 목록 밖 전부), 끝난 계획, 06~07월 보고서, `docs/architecture/`·`docs/superpowers/`·`docs/modules/_archive/`, 낡았던 셋
  (`docs/디자인명세.md`·`docs/프로젝트-개요-및-유사사례.md`·`docs/development/headroom-workflow.md`) 머리에 `> **기록(날짜) — 고치지 않는다.** 지금 상태는 …` 한 줄. 파일은 옮기지 않았다.
- **열린 계획 셋을 닫았다** — 읽기 대응 계획의 경로별 계측기는 실행 목록 E43, 5.2 돌봄코치 연간 캐시·5.4 후반 일괄 검증을 캐시로는
  `docs/설계-체계/08-성능-읽기지도.md` H5·H6(계측 뒤)으로. 분해 계획 부록 C의 공휴일 가산 재계산은 '근무 다시 계산'(U37a)으로 풀렸고 남은 셋 중 `Modal` 포커스·실행 취소
  동시 편집을 CLAUDE.md 남은 과제 7·8로(가상화는 이미 2). 분석 §12.1의 운영자 확인은 새 운영 점검표로. 열린 일은 이제 CLAUDE.md 남은 과제 · 실행 목록 · 운영 점검표 세 곳뿐이다.
- **운영 점검표**(`docs/운영-점검표.md`, 새 정본) — 한 번 켜기(TTL 셋·Monitoring 역할·공유 PC env)·배포·데이터 점검·관찰과 실측·결제와 복구·처리방침 사실,
  운영자 파일 규칙(변경 전 값·백업 덤프 — 덤프에 공휴일 키, D8-09), 저장 모양 대장(첫 행 대상자 필드 이름 바꾸기 E5), 증적. `check:legacy`가 출력하는 증적 안내와
  시나리오 7·CLAUDE.md도 이 문서를 가리킨다(전까지는 이 파일의 2026-12-01 '운영 증적').
- **저장 모양 바꾸기 절차** — 운영 시나리오 9(넓히기 → 옮기기 → 확인 → 좁히기, 단계마다 배포 순서·넘어가는 조건). 시나리오 7은 그 끝 단계다.
- **runbook env 계약에 Monitoring 뷰어 역할**(`docs/deployment/firebase-vercel-release.md` Environment Contract).
- **README를 짧게** — 무엇·실행·문서 위치만(옛 Windows 경로·테스트 수·완성도 표를 뺐다). CLAUDE.md '어디를 먼저 읽을까'는 정본·열린 일 중심으로.
- **낡은 사실** — `docs/modules/access-operations.md`의 Admin SDK 경로(`src/server/firebase/admin.ts`)와 초기화 점검 표시(D4-03), `docs/modules/payroll-reporting.md`의
  컬렉션 이름 `reportCaches`, `docs/module-index.md` 도메인 표의 버전 칸(기능 설명과 달랐다 — 버전은 기능 설명 머리에만).

## 2026-12-08 설계 실행 묶음 0b — U37a 관리 › 데이터 '근무 다시 계산' (E32 서버 몫 중 날짜 지정 재계산 — D10-07)

운영자가 터미널·자격증명을 다루지 못해 휴게 새 규칙(D6-12)의 12월 재계산(운영 시나리오 8)을 스크립트로 돌릴 수 없었다 — 같은 계획을 화면에서 부른다.
- **화면** — 관리 › 시스템 › 데이터에 '근무 다시 계산' 카드(`src/features/settings/components/ScheduleRecalcCard.tsx`·훅 `src/features/settings/hooks/useScheduleRecalc.ts`):
  시작일·종료일(기본 이번 달, 92일까지)·서비스(활동지원·자부담은 한 칸)를 고르고 '미리 보기'로 바뀔 근무(실근무·가산 전후 — 200건까지 목록, 서비스별 건수·걸린 달)와
  돌봄코치 한도 알림(그 달 60시간 이상 인력·연간 한도를 넘는 대상자)을 본 뒤 'N건 다시 계산'. 고른 값을 바꾸면 미리 보기를 버린다.
- **서버** — `POST /api/admin/schedule-recalc`(`src/server/routes/admin/schedule-recalc.ts`, admin·`checkRevoked`, 사용자별 1시간 20회). 미리 보기는 읽기만,
  실행은 다시 읽고 다시 계획한다. 읽는 범위의 근무가 3,000건을 넘으면 count()로 먼저 막는다(400 `invalid-recalc-too-many`).
- **같은 계획·같은 커밋** — `scheduleRecalcPlan`·`careCoachLimitReport`를 `scripts/lib/`에서 `src/domain/schedule/`로 옮겨 스크립트와 공용(인자 해석은
  `scripts/lib/recalcArgs.ts`에 남기고 서비스 검사는 도메인 `normalizeRecalcServices` 하나). 근무 갱신 + 게이트·신호 90건 배치는
  `src/server/schedules/scheduleUpdateBatches.ts`로 옮겨 `commitScheduleUpdates`(스크립트)와 서버가 함께 쓴다(D2-02).
- **사람의 저장과 겹칠 때** — 서버는 근무마다 읽은 시각을 전제 조건(`lastUpdateTime`)으로 걸어 그 사이 바뀐 근무가 든 배치를 건너뛰고 건수로 알린다
  (스크립트에는 없던 조건 — 다시 '미리 보기'하면 남은 근무가 나온다). 가짜 Admin SDK(`src/server/firebase/fakeFirebaseAdmin.ts`)가 문서 버전과
  전제 조건 실패(gRPC 9)를 흉내 낸다 — 에뮬레이터에서 실제 코드 9를 확인했다.
- **변경 이력** — 고친 것이 있으면 '근무 다시 계산' 1건(범위·서비스·고친 건수·건너뛴 건수, 도중에 멈추면 '도중에 멈춤' — `buildScheduleRecalcAuditLog`).
- 문서: 운영 시나리오 6('많으면'에 화면 경로)·8(화면이 기본, 스크립트는 대안), 권한표·화면 지도·지표 문서·실행 목록 E32·E41·재구조화안 U37a·결정 D10-07.
- 테스트: `src/server/routes/admin/schedule-recalc.test.ts`(미리 보기 쓰기 0·한도 알림·검증·3,000건·실행 = 게이트 같은 배치·멱등·전제 조건 건너뜀·도중 실패 이력),
  `tests/integration/scheduleRecalc.route.test.ts`(에뮬레이터), 권한 행렬 `accountRoutes.access.test.ts`, `ScheduleRecalcCard.test.tsx`·`scheduleRecalc.service.test.ts`·
  `auditLogView.test.ts`·`DataResetPanel.test.tsx`, 옮긴 `src/domain/schedule/scheduleRecalcPlan.test.ts`·`careCoachLimitReport.test.ts`·새 `tests/scripts/recalcArgs.test.ts`.

## 2026-12-08 설계 실행 묶음 1 — U5 결함 묶음 (E8 · E15 · E39 ①③④ · E63 · E68 — D10-04 · E69 — D10-05)

- **공휴일 색인 재생성이 요청한 해를 본다(E8 — D2-03)** — 화면(`src/services/holiday.service.ts`)이 조각난 해를 `POST /api/directories/rebuild?holidayYears=2025,2026`로
  보내고, 서버(`src/server/directory/rebuildDerivedDocs.ts`)는 올해와 요청한 해 중 하나라도 완전하지 않으면 다시 쓴다(예전에는 올해만 봐서 지난해 색인이
  조각이면 폴백이 계속됐다 — 화면마다 원본 ≈36 → 2). 해는 4개까지·올해 ±10년(`parseRebuildHolidayYears` — 틀리면 레이트리밋 전에 400 `invalid-holiday-years`),
  브라우저는 같은 해를 탭마다 한 번만 요청한다(`src/services/directory.service.ts`).
- **사본 결함(E15)** — ① 현황의 인력별 하위 행을 이름 대신 인력 id로 묶는다(동명이인 합쳐짐·달 중간 개명 두 줄 — 행 이름은 그 달 가장 늦은 근무의 사본,
  `src/domain/client/clientMonthSummary.ts`·`src/features/calendar/components/helpers/voucherTable.ts`) ② 인력 디렉터리 재생성이 저장된 `uid`로 문서 id를 덮지 않는다
  ③ `src/domain/client/clientName.ts`의 '복사 이유' 주석을 지금 쓰임(지운 대상자·목록 전·변경 이력·내보내기)으로.
- **돌봄코치 표시(E39 ①)** — 연간 잔여가 0에서 멈추지 않아 현황의 '(초과 …h)'가 나온다. 바우처 상태의 배정 = min(월 59h, 이번 달 쓰기 전 연간 잔여)이고 잔여 = 배정 − 사용 —
  연간을 넘으면 초과지만 이번 달 사용분까지만 센다(지난달까지 넘친 몫은 이번 달 근무로 되돌릴 수 없다). 바우처 조정은 돌봄코치 연간 초과를 이제 초과로 본다.
- **같은 식(E39 ③)** — 활동지원 '사용' 네 사본(현황 표·바우처 상태·월 사용량 요약·이월 누적)과 장기요양 합계 세 사본(지원인력 근무표 열람 포함)을
  `src/domain/voucher/voucherRuleEquivalence.test.ts`가 무작위(달 경계 야간 근무 포함)로 맞댄다. 연차 기본 15일은 상수 `DEFAULT_ANNUAL_LEAVE_DAYS` 하나.
- **시간 표시(E39 ④)** — 현황·바우처 조정·자동 생성·패턴 적용 창의 시간이 소수 2자리까지 그대로(`fmt` — 0.25h가 '0.3'이 되지 않는다). 대상자 카드 머리는
  '전체 N h · N건'(모든 서비스), 표의 합계 줄은 '배정 합계'(배정 있는 바우처만).
- **화면 결함(E63)** — 홈의 그려지지 않던 '대상자 화면에서 배정' 링크를 지웠다. 레이어 토글은 읽을 수 있는 것만(지원인력 전용에게 '주거코치', 주거코치 전용에게
  '할 일'을 감춘다 — `useCalendarPermissions`의 `filterBarAccess`). 반복 패턴 화면의 옛 이름 → '근무표 › 이달 채우기 › 반복 패턴 적용'. 주거코치 CSV 양식 단추는
  가져오기 패널 안의 하나만(머리의 '양식' 단추를 지웠다).
- **이달 삭제 한쪽만(E68 — D10-04)** — 근무·할 일 삭제 결과를 따로 받고(근무는 청크마다 지운 건수), 지운 것과 못 지운 것을 건수로 알리고, 되돌리기는 지운 것만
  다시 저장한다(`describeMonthDeleteOutcome`). 근무 삭제가 뒤 청크에서 실패해도 지운 달의 이력 캐시는 지운다. 문구의 '달력' → '근무표'.
- **비밀번호 변경 기록 실패(E69 — D10-05)** — Auth를 먼저 바꾸는 순서는 그대로, 임시 표시 끄기·변경 이력 배치를 새 배치로 한 번 더 쓰고 그래도 실패하면
  500 `password-changed-record-failed`. 화면은 새 비밀번호로 다시 로그인하고 '비밀번호는 바뀌었습니다 … 한 번 더 바꾸라고 나올 수 있습니다'를 띄운다(오류 코드표는 E28).
- 래칫: `ChangePasswordPage`가 상한 안으로 들어와 72개, `DashboardView` 393 → 385·`HouseCoachRosterPanel` 119 → 112.
- 테스트: 새 훅 테스트 `src/features/calendar/components/useMonthDelete.test.tsx`·서비스 `src/services/directory.service.test.ts`, 넓힌 것 — `rebuildDerivedDocs.test.ts`·
  `src/server/routes/directories/rebuild.test.ts`·`holidayIndex.test.ts`·`holiday.service.test.ts`·`clientMonthSummary.test.ts`·`voucherTable.test.ts`·`voucherUsage.test.ts`·
  `careCoachLimit.test.ts`·`DashboardView.test.tsx`·`CalendarFilterBar.test.tsx`·`HouseCoachRosterImportPanel.test.tsx`·`password.test.ts`·`ChangePasswordPage.test.tsx`·`api-contract.test.ts`.

## 2026-12-08 설계 실행 묶음 1 — U4 점검 표시 고착 (E19 — D4-03)

데이터 초기화가 중간에 끊기면 `running`이 남아 앱 전체가 503이었고(점검 판정이 시각을 보지 않았다), 관리 화면은 진행·멈춤·실패를 몰랐다.
- 점검 판정(`src/server/firebase/admin.ts`)이 POST 시작 판정과 같은 `isDataResetLockActive`를 쓴다 — `running`이고 `updatedAt`이 10분 안일 때만 503.
  멈춘 `running`·`updatedAt` 없는 `running`은 점검이 아니다. 진행 중에 초기화를 다시 보내면 503이 아니라 409 `data-reset-in-progress`(시작 판정은 이미 트랜잭션 — A3-017).
- 관리 › 데이터가 화면을 열 때와 초기화를 보낸 뒤 `GET /api/admin/data-reset`을 읽어(1읽기, 구독 없음) 진행 중(지우는 곳·끝낸 종 수·지운 건수·마지막 갱신)·
  멈춤·실패·마지막 완료를 보인다(`src/features/settings/components/DataResetStatus.tsx`, 상태 해석 `describeDataResetState` — `src/domain/admin/dataReset.ts`).
  진행 중이면 시작 단추를 막고, 멈춤·실패면 같은 단추가 '이어서 초기화'다. 상태를 못 읽어도 시작은 막지 않는다(서버가 판정).
- 패널을 상태·대상 목록으로 나눠 래칫 항목(`DataResetPanel` 114줄)을 지웠다. 래칫은 73개(U2·U4가 하나씩 줄였다).
- 테스트: 점검 판정 `src/server/firebase/admin.test.ts`(새 running 503 · 11분 멈춤·`updatedAt` 없음 통과 · 실패 통과)·역할 행렬
  `src/server/routes/accountRoutes.access.test.ts`(점검 중 POST는 409)·상태 해석 `src/domain/admin/dataReset.test.ts`·화면 `src/features/settings/components/DataResetPanel.test.tsx`·
  서비스 계약 `src/services/api-contract.test.ts`. 점검을 심는 테스트(역할 행렬 넷·`tests/integration/scheduleSaveBranches.route.test.ts`)는 새 `updatedAt`을 함께 심는다.

## 2026-12-08 설계 실행 묶음 1 — U3 지원인력 '내 근무 불가' (E61 — D8-08)

사회복지사가 받아 적은 근무 불가가 맞는지 본인이 확인할 길이 없었다. 읽기 전용으로 본인 것만 연다.
- 새 라우트 `GET /api/worker-availability/mine?month=YYYY-MM`(`src/server/routes/worker-availability/mine.ts`) — 토큰 uid의 키만 월·상시 문서에서
  잘라 준다(사유 포함). worker 역할(겸직 포함)만, 아니면 403 `worker-required`. 달 형식이 틀리면 400(읽지 않는다). rules는 그대로 닫혀 있다.
- 지원인력 홈 '그 밖' 배치에 '내 근무 불가' 카드(`src/features/dashboard/components/MyAvailabilityCard.tsx`) — 창을 열 때·달을 넘길 때만 읽는다
  (홈을 열 때는 0). 날짜·시간·사유와 매주 시간(미설정 = 언제든 가능, `{}` = 모든 요일 불가를 다른 말로), 고치는 단추 없음 — '담당 사회복지사에게 알려 주세요'.
- 블록 자리·정렬·날짜 수·이름표를 `src/domain/availability/unavailableBlocks.ts`로 옮겨 관리 화면과 한 벌로 쓴다. 달 형식 `AVAILABILITY_MONTH_KEY_PATTERN`도 두 라우트가 하나를 쓴다.
- 권한표·화면 지도·데이터 사전·개인정보 범위 표의 '본인은 못 본다'를 고쳤고, 관리 화면 안내·용어 설명도 '본인이 읽는다'로.
- 테스트: 라우트 `src/server/routes/worker-availability/mine.test.ts`·역할 행렬 `src/server/routes/readRoutes.access.test.ts`·에뮬레이터
  `tests/integration/workerAvailability.route.test.ts`(다른 인력 키가 섞이지 않는다)·화면 `src/features/dashboard/components/MyAvailabilityCard.test.tsx`.

## 2026-12-08 설계 실행 묶음 1 — U2 근무 불가 사유 화면 (E23 — D4-07)

사용자 요청 '근무 불가 사유를 보여 주는 화면'. 관리 › 근무 불가를 두 보기로 나눴다 — 새 API·새 권한 없이 같은 GET을 두 보기가 나눠 쓴다(사유를 보는 사람은
그대로 관리자·사회복지사 — P0).
- **'이달 한눈에'**(기본): 행 = 그 달 근무 불가가 있는 지원인력, 열 = 날짜. 칸에는 '종일'·'14–18'·'+N'만 싣고 사유는 칸을 눌러 아래에 펼친다(화면 공유·인쇄 때
  사유가 그대로 보이지 않게). 이름을 누르면 그 사람의 '한 사람씩'. 모바일은 날짜별 목록(읽기만) — 적고 고치는 것은 컴퓨터 화면.
- **'한 사람씩'**: 날짜 칸은 '새로 표시할 때' 틀(종일 또는 시간 지정 + 사유 칸 20자 + 자주 쓰는 단추 개인사정·병원·교육·휴가)대로 넣고 같은 자리가 있으면 지운다.
  그 달 목록에서 시간 구간 블록까지 한 건씩 사유를 고치고(칸을 떠나거나 Enter) 지운다. 인력 목록의 '불가 N일'은 블록 수가 아니라 날짜 수.
- 사유 상한을 하나로 — `MAX_UNAVAILABLE_REASON_LENGTH`(20자, 앞뒤 공백 뗀 길이, `src/domain/availability/availability.ts`). 서버는 500자였고 AI 해석만 20자였다.
  옛 긴 사유는 읽히지만, 그 달 목록을 다시 저장하려면 화면이 그 줄을 줄이라고 먼저 막는다(서버가 400으로 거부하므로).
- GET이 사용 중지·목록 밖 인력의 키를 응답에서 뺀다(`knownWorkerIds` — 키가 있을 때만 인력 디렉터리 +1읽기). 문서의 키는 남는다(정리는 D4-02).
- 불러오기 실패 띠와 '다시 불러오기'(A6-032 — 받기 전에는 날짜 칸·목록이 막힌다). 화면 용어 `근무불가`(? 단추), 설명서 `manage-tour` 문구.
- 패널(345줄 래칫 항목)을 엮기만 하는 틀로 줄이고 데이터·저장 훅 `src/features/settings/components/availability/useAvailabilityMonth.ts`와 보기들로 나눴다 — 래칫 항목을 지웠다.
- 테스트: 화면 `src/features/settings/components/WorkerAvailabilityPanel.reasons.test.tsx`(10)·표시 계산 `src/features/settings/components/availability/availabilityView.test.ts`,
  기존 경합·상시 테스트는 '한 사람씩'으로 바꿔 그대로 통과, 라우트 `src/server/routes/worker-availability.test.ts`·에뮬레이터 `tests/integration/workerAvailability.route.test.ts`(사유 20자·사용 중지 키 빼기).

## 2026-12-08 설계 실행 묶음 0 — U1 휴게 새 규칙 (E41 · E32 스크립트 몫 · E7 ①②)

설계 체계 10단계 결정(D10-02)의 첫 실행 단위. 12월분 급여 정산 전에 배포해야 하는 휴게 새 규칙(D6-12)과, 그 규칙으로 12월 이후 근무를 다시 계산할
스크립트를 함께 고쳤다. 운영자는 배포 뒤 태평양 자정 직후 `docs/development/operations-scenarios.md` 시나리오 8을 돌린다(dry-run → 실제).

### 휴게 새 규칙 (E41 — D6-12)
- `calcBreakMinutes(raw, service, startDate)` — 근무 시작일이 `FOUR_HOUR_BREAK_EXEMPT_FROM`(2026-12-01) 이후이고 raw가 정확히 240분이면 0
  (`src/domain/schedule/workCalculation.ts`). 호출 세 곳(`calcWork`·세그먼트 안분·급여 `calcPayrollEntryFromSchedule`)이 시작일을 넘긴다.
- 단위 테스트로 먼저 고정(11-30 4h → 30분, 12-01 4h → 0, 4h 1분·8h → 30분, 8h 30분 → 1h, 11-30 밤 시작 → 옛 식, 12-25 공휴일 가산 4h × 0.5) 뒤
  지문을 바꿨다 — 근무 계산 골든 2개(`workCalculationGolden.test.ts` — 코퍼스에 새 규칙이 걸리는 근무가 있는지도 본다), 삭제 라우트 지문 1개
  (`schedules.mutationTrace.test.ts`). 시행일을 먼 미래로 옮기면 세 지문이 옛 값과 같은 것을 확인했다(바뀐 원인이 이 규칙뿐). 10분 격자 전수 비교로
  바뀐 근무가 '휴게 서비스·정확히 4시간·시행일 이후'뿐인 것도 확인했다. 돌봄코치 연간 한도 판정 테스트 하나의 기대값(12-31 22:00~02:00 → 해마다 2h)을 고쳤다.

### 재계산 스크립트 (E32 스크립트 몫 — D6-03)
- 계획을 순수 함수로 뺐다 — `scripts/lib/scheduleRecalcPlan.ts`(`planScheduleRecalc`·`parseRecalcArgs`). `migrate:recalc-surcharge-break`와
  `migrate:midnight-split`이 함께 쓰고, 분할 여부는 **대상자**(`clients.splitBonusAtMidnight`)에서 읽는다(재계산 스크립트는 근무의 사본을 읽었다).
- `--from`·`--to`(그 날짜에 걸친 근무 — 시작일이 범위 안이거나 `--from` 전날 밤 시작해 넘어온 근무, 양 끝 포함 — 공휴일 하루 D를 고치면
  D-1 밤 근무의 가산도 바뀐다)·`--services`(활동지원·자부담은 함께만, `=` 없이 띄어 쓰거나 `--service`로 적으면 멈춘다 — 조용히 넘기면 전 기간이 된다).
  근무는 범위 앞 3일·뒤 2일(전날 밤 근무 + `TYPE_A_SIBLING_DATE_PADDING`)을 더 읽고, 범위 안 근무와 일 4h 캡 그룹을 함께 쓰는 범위 밖 근무도 고친다 —
  그룹은 대상자 설정과 근무에 남은 분할 사본 둘 다로 세어 낡은 사본도 지운다(남기면 다음 저장이 그 사본으로 형제를 모은다). 공휴일은 원본을 문서 id 범위로만 읽는다.
  무작위 대조 400건(`tests/scripts/scheduleRecalcPlan.test.ts`)이 '범위를 좁혀 읽고 고친 값 = 전 기간 값'을 본다 — 읽는 여유를 하루 줄이면 실패한다.
- 방문요양·방문목욕(근로기준법 가산)을 더했다 — 6개 서비스는 능력표에서 뽑는다(`RECALC_SERVICES`).
- `migrate:midnight-split`의 분할 대상자 0명 조기 종료를 없앴다 — 설정을 모두 끈 뒤 남은 `true` 사본과 그 가산을 되돌린다.
- 돌봄코치 실근무를 고치면 끝에 알림만 낸다(`scripts/lib/careCoachLimitReport.ts`) — 인력의 그 달 60시간 이상(D6-08 — 합은 분으로 센다), 대상자의 연간 한도 넘침
  (저장 판정과 같은 조회·누계, 읽을 수를 먼저 보인다). 알림이 실패해도 고친 값은 그대로라 실행을 실패로 끝내지 않는다.

### 마이그레이션의 게이트를 원본과 같은 배치로 (E7 ①② — D2-02)
- `commitScheduleUpdates`(`scripts/lib/migrationRunner.ts`) — 근무 갱신 90건과 그 근무의 조직·근무자·대상자 월 게이트·달력 신호를 한 배치로(최악 450쓰기).
  `migrate-*` 셋(재계산·자정 분할·주간활동 확장형)이 쓰고, 구조 테스트가 `bumpScheduleCacheSources`를 `migrate-*`에서 막는다(그 함수는 다시 돌리면
  다시 올리는 `backfill-client-names`만).
- 운영 문서에 '게이트는 캐시와 함께만 지운다'를 적었다. ③ `scripts/migrate-roles.ts`의 인력 디렉터리 갱신은 남겼다(값이 같다).
- 에뮬레이터에서 세 스크립트를 실제로 돌려 확인했다 — 재계산(dry-run·실제·다시 돌리면 0건·잘못된 인자), 자정 분할(대상자 0명에서 사본 지움), 확장형(신호).

## 2026-12-01 수정 로드맵 3순위 — 3-7 레거시·주석·문서 (B2 묶음 3 · B3 묶음 2~5 · A1-008 · A1-009) + 사용자 결정 반영(2026-11-30) — 수정 로드맵 코드·문서 완료

3-6에서 남긴 결정 대기 일곱 중 다섯을 사용자가 2026-11-30에 정했고(아래), 3-7을 네 부분으로 고쳤다 — AI 근무표 조정(결정 ②), 레거시 점검 도구·결정형 정리(B2 묶음 3),
"무엇" 주석 삭제(B3 묶음 2), 문서중복 주석·사고 기록·경로 주석·주석 규칙(B3 묶음 3·4·5). 부분마다 구현 → 적대적 리뷰 → 수정이고, 고친 소스는 되돌려 새 테스트가
실패하는 것을, 주석만 고친 파일은 TS 프린터·transpile 출력이 같은 것을 확인했다. 리뷰 should 5건은 모두 반영('지원' 오일치 + 단일 후보 규칙 · 대상자 옛 한도 키와
마이그레이션 보관 판정 · 코치 휴게 점검이 표시 근무를 셈 · 설명이 붙은 2행 경로 주석 · CLAUDE.md 래칫 문장), "무엇" 주석 부분은 통과(nit만). nit는
`docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12 단계 7 후속으로 남겼다. 이것으로 `C2-설계도.md` §4의 수정 로드맵(1순위 7 · 2순위 9 · 3순위 7묶음)의 코드·문서 작업이 끝났다(3-7 운영 증적·'재추출에서 낡음 0' 판정 대기).
테스트 수: vitest 335 files / 4805 tests → 337 / 4848 · integration 139(9 files) → 143(10 files) · e2e 27 그대로 · rules 60 그대로(rules·쿼리 변경 없음 — 3-7에서 돌리지 않음).

### 사용자 결정 2026-11-30 (3-6 결정 대기 다섯)
- ① `.claude/settings.local.json`(B5-020 · A7-003) — 추천 (a): 지금 좁힌다(8475813 — 무승인 허용에서 `gh auth *`(토큰 출력)를 빼고 `npm run *`(migrate·backfill·backup·
  release:verify:production 포함)을 lint·test·tsc·build·번들 예산·smoke:http·rules·integration·e2e로). 추적 끊기(b)는 기여자 안내와 함께 나중에.
- ② AI 근무표 조정 — 추천 (b): 대상자를 2명 이상 고르면 요청 글에 이름이 나온 대상자만 Gemini로(아래).
- ③ 근무 불가 사유 — 지금처럼 저장한다. 사유를 보여 주는 화면은 3-7 다음 단계(사용자 요청). 코드 변경 없음.
- ④ 할 일 내용은 변경 이력에 남긴다(730일, TTL을 켰을 때 — 지금 동작). 코드 변경 없음.
- ⑤ 가입 신청 정보는 지금처럼 최소(이름·아이디·신청 시각). 코드 변경 없음.
- 남은 결정 대기 둘(공휴일 키 지우기 경로 · 서버 역할 폴백을 rules처럼 맞출지)은 추천과 함께 §12 단계 6에 그대로 둔다.

### AI 근무표 조정 — 이름이 나온 대상자만 (B5-010 · A5-034 후속 — 73a174c · 877c6da)
- `rosterClientsToSend`(`src/domain/roster/rosterInstruction.ts`, 화면·서버 공용): 1명이면 그 사람, 2명 이상이면 요청 글에 이름이 나온 대상자만(가명 c1 …은 보낸 목록 안에서 매기고
  서버가 되돌린다). 여럿 골랐는데 이름이 없으면 Gemini를 부르지 않고 200 `{ instructions: [], clarification }`(`ROSTER_CLIENT_NAME_REQUIRED`) — 호출 한도·감사 로그 쓰기 없음.
  화면도 보내기 전에 같은 말을 보인다. 입력 검증·오류 코드·성공 모양은 그대로.
- 리뷰 반영(877c6da): 화면이 걸러 낸 목록만 보내 서버가 '1명 선택'과 '여럿 중 1명 일치'를 구분하지 못했고, 이름 '지원'이 '활동지원'·'지원인력' 속 글자로 걸려
  '후보가 하나이면 그 clientId를 쓸 수 있다' 규칙으로 그 사람에게 요청이 붙을 수 있었다. → 화면은 고른 대상자 전부(`MAX_ROSTER_CLIENTS` 30명 이하 — 넘으면 화면이
  안내하고 단추를 끈다)를 우리 서버로 보내고 서버가 고른다. 지시문은 고른 수로 갈린다 — 1명이면 예전 줄 그대로, 여럿이면 '요청 글이 이름으로 가리킨 작업에만 — 후보가
  하나뿐이어도'와 되묻는 예시. 성을 뺀 이름으로 찾을 때 서비스 이름·'지원인력'·'2인 지원'·'동시 지원'·'지원 시간' 속 글자는 보지 않는다(`candidatesMentionedIn`의
  `notNames` — 지원인력·근무 불가 해석의 이름 찾기는 그대로).
- 두 글자 성(남궁·황보·제갈·선우·독고·사공·서문)은 네 글자 이상 이름에서 성을 뗀 이름으로도 찾는다('민수' → 남궁민수). `AI_SEND_PRIVACY_NOTICE`는 '변경 이력에는 누가
  언제 보냈는지와 글자 수·해석 건수만'(예전 '글자 수만'은 실제보다 좁았다). 근무표 조정 입력창의 안내는 보낼 것(요청 글과 글에 이름이 나온 대상자·지원인력 이름)을 적는다.
- 검토 목록을 `AiRosterPlanReview`로 나눠 `AiRosterRequestBox`가 함수 100줄 안(래칫 목록 그대로).
- vitest 335 / 4805 → 335 / 4824.

### 레거시 점검 도구 + 결정형 정리 (B2 묶음 3 · A1-008 · A2-055 · A6-003 · A6-085 · A7-041 · A7-046 · A5-057 · B2-013 — db5966f · 917a748 · 5f0567b · 1e2b09a · 7173760 · 27a21f6)
- 새 `npm run check:legacy`(`scripts/check-legacy-data.ts`, 본체 `scripts/lib/legacyDataCheck.ts`) — 쓰기 없음, 대상 출력과 예상 읽기를 먼저. 기본은 count()만(컬렉션 5 +
  점검 8: users-without-roles · users-empty-roles · schedules-public-holiday-session · scenarios-without-owner · schedules-/patterns-day-activity-extended ·
  clients-day-activity-extended-limit · schedules-unlisted-service). `--detail --yes`는 문서를 받아 clients-carryover-reseed · scenarios-baseline-without-fingerprint ·
  coach-work-shifts-without-break · 표 밖 서비스 이름 · weekly-availability-empty. Firestore는 없는 필드를 고르지 못해 옛 모양 = 전체 − 현행으로 센다. 점검마다 보낸 조회
  그대로·건수·'0건이면 지울 곳 / 있으면 먼저 할 일', 끝에 이 문서에 옮길 증적 한 줄. 절차는 `docs/development/operations-scenarios.md` 시나리오 7. 가짜 DB 단위
  테스트(`tests/scripts/legacyDataCheck.test.ts`)와 실제 Firestore 의미(없는 필드·`== []`·점 경로 옛 한도 키·빈 맵)를 보는 에뮬레이터 테스트
  `tests/integration/legacyDataCheck.emulator.test.ts`. 에뮬레이터 시드로 count만·`--detail`(`--yes` 없으면 멈춤)·`--detail --yes`를 실제로 돌렸다.
- 리뷰 반영(27a21f6): ① 대상자의 옛 한도 키 `serviceLimits["주간활동(확장형)"]`를 세지 않아 근무·패턴 0건만으로 일회성 마이그레이션 보관을 권했다(그 대상자는 확장형으로
  보이지 않아 A2-002 차감이 빠진다) → `clients-day-activity-extended-limit`(점 경로 `>= -Infinity` — 숫자만) 추가, 보관 근거는 `[one-off-migrations]` 블록이 모아 알린다 — 네 점검이
  모두 0건이고 운영자가 돌린 `npm run check:roles`가 '문제 0개'일 때만 보관한다(아는 역할과 모르는 값이 섞인 roles는 count()로 못 센다). ② 코치 휴게 점검이 지금도 휴게 없이 저장되는
  주휴·연차·교육 표시를 세 0이 될 수 없었다 → `--detail`의 `coach-work-shifts-without-break`(급여와 같은 판정 — dayType 없음 = 근무, 휴게가 숫자가 아님).
- **폴백은 하나도 지우지 않았다** — 운영 증적이 아직 없다(아래 '운영 증적').
- 결정형: 잠금 골격 삭제(`lockedScheduleIds` 입력·`"locked"` 건너뛴 이유·AI 조정의 '확정된 근무' 건너뛰기·패널 문구 — 만드는 곳이 없었다, A1-008). 자동 생성 계획
  (`docs/schedule-auto-roster-plan-2026-08-31.md`)에 '구현과 달라진 점' — 잠금 보류·엔진은 추가만·실제 근무표를 바로 바꾸는 제안 전에 잠금이 먼저. `TimeSlot.date` 필수
  (A2-055 — 다시 선택으로 바꾸면 `@ts-expect-error` 테스트가 tsc에서 실패). 유지할 기본값에 이름: `UNLISTED_SERVICE_SUNDAY_FACTOR`·`DEFAULT_CARRYOVER_START_MONTH`·
  `reseedsCarryoverEveryYear`(계산 그대로 — 골든·속성 테스트). 주거코치 근무표의 관리자 분기는 방어 코드로 두고 주석(A6-085), 아이콘 스크립트는 원본으로 남기고 실행법
  (A7-046 — 커밋된 PNG 4개를 바이트 그대로 다시 만든다). A1-009 표시·A3-003 분기·A6-003 코드는 이미 고쳐져 있음을 다시 확인했다.
- vitest 335 / 4824 → 336 / 4845 · integration 139(9 files) → 143(10 files).

### "무엇" 주석 삭제 (B3 묶음 2 · B3-010 — 08254f9 · e99e01e · 5b99604 · 0a5647e)
- 옛 목록 298블록(`docs/종합분석-2026-10-28/B3-주석-보관.md`)을 지금 코드에 다시 맞춰 보니 48개는 1~3순위의 분리·이동으로 이미 없었고 250개가 남아 있었다.
  116개를 지웠다(JSX 구역 라벨 69 · features 31 · domain 12 · components 1 · services 3). 134개는 사유를 붙여 남겼다 — 업무 규칙·역할 범위 32 · 이유·쓰는 곳 27 ·
  코드 이름 ↔ 업무 말 22 · 계약 18 · 짝·한 벌 12 · 순서 표지 9 · 분석 뒤 이유가 붙음 8 · §5 예외 6.
- 재추출(src·scripts 533파일, 테스트 제외): 주석 블록 3,681 → 3,565, 줄 9,095 → 8,979, JSX 주석 159 → 90. 경로 주석 373·지시문 39는 그대로. 분석 뒤 새로 생긴 주석(JSX 전부·짧은 한 줄)에서는 지울 것을 찾지 못했다.
- 주석만 바뀐 증명: 고친 43개 파일 모두 transpile 출력이 27a21f6과 같고, TS 프린터(removeComments) 출력은 JSX 주석을 지우면 남는 빈 식(`{}`)·줄바꿈 공백 JSX 텍스트를
  뺀 뒤 같다. className 하나를 바꾸면 둘 다 다르게 나오는 것도 확인했다.
- B3 §5와 다르게 둔 것: 머리 주석이 번호를 가리키는 순서 표지(`autoRosterConstraints` ①~⑦ 등), 코드 이름을 업무 말로 옮긴 필드 주석(B0173 `/** 표시 용어 */`·
  B2651 `// 익일 종료 여부` 포함), 파일 머리의 '~로 분리(동작 불변)' 구절 25곳(출처·대장 id — §5는 구절만 지우라 했다, 소유자 결정 또는 다음 묶음).
- 함수 길이 래칫 숫자 25개를 낮췄다(목록 75개 그대로). vitest 336 / 4845 그대로.

### 문서중복 주석 · 사고 기록 · 경로 주석 필수 · 주석 규칙 (B3 묶음 3·4·5 — B3-009 · B3-011 · B3-012 · B3-013 · A3-047 · A4-022 — f4caf57 · 1b0012f · fe6904d · a476a32)
- 문서와 겹치는 긴 주석 13블록을 한두 줄 요약 + `정본: <경로>`로 줄였다(정본 6블록은 둔다, B0051은 2-9 재작성으로 이미 없다). 정본에 없던 "조직 월 게이트를
  `queueReportSourceBumps`로 올리지 않는다"를 `src/server/cache/scheduleMonthGate.ts` 머리 주석으로 옮긴 뒤 CLAUDE.md 파생 요약·조직 월 게이트 단락을 요약 + 경로로 줄였다.
- `docs/errors.md`에 사고 4건을 소급 기록 — 2026-10-15 읽기 한도 재초과(포커스·신호 재요청) · 2026-09-28 개명 뒤 옛 이름 · 2026-09-02 merge 깊은 병합(지운 메모가 남음) ·
  2026-08-25 이월 이력 실패 때 이월 부풀림(앞의 하나는 실제 날짜, 뒤의 셋은 고친 커밋 날짜 — 항목마다 '기록: 2026-12-01 소급'). 코드 주석 9곳(기존 2026-08-09 항목을 가리키는 가산 배분 포함)이 `docs/errors.md <날짜>`로 가리킨다.
- 1행 경로 주석 필수: `src/architecture/path-comments.test.ts`(규칙 `src/architecture/pathComments.ts`) — `src`(app 제외)·`scripts`의 테스트 아닌 소스는
  1행이 `// <실제 경로>`(뒤 설명 허용, shebang 파일은 2행), 다른 줄에 `// src/…`·`// scripts/…`로 시작하는 주석 금지, 테스트 파일은 있으면 1행에 맞게. 99개 파일에
  넣고 91개는 2·3행(eslint-env·"use client"·@vitest-environment 아래)에서 1행으로 올렸다. 옛 검사는 `src/architecture/architecture-boundaries.test.ts`에서 옮겼다(19개 규칙).
  필수 대상은 src·scripts 파일 857개 중 479개. 물림: 넣기 전 199건 실패, 넣은 뒤 일부러 만든 위반 3건을 정확히 잡는다. 리뷰 반영(a476a32): 2행 이후의 **설명이 붙은** 옛 경로(`// src/… (옛 위치)`)를 놓쳤다.
- CLAUDE.md '## 주석' 절 — 쓰는 것(이유·함정·불변식·단위·업무 결정, errors.md 날짜·대장 id) · 쓰지 않는 것("무엇"·JSX 구역 라벨·변경 이력) · 따로 늙는 사실(목록 번호·나열·규모 숫자) ·
  정본 한 곳 · 1행 경로 주석. 리뷰 반영(a476a32): 경로 주석 문장이 끼어 '함수 본문 100줄 래칫도 같은 테스트다'가 다른 파일을 가리켰다.
- 주석만 바뀐 증명: 0a5647e → fe6904d에서 고친 코드 216개 파일 중 214개의 TS 프린터·transpile 출력이 같다(나머지 2개는 의도한 구조 테스트와 래칫 —
  `useCalendarData` 232 → 228 · `useCalendarViewModel` 240 → 238 · `useDashboardOverview` 221 → 220).
- vitest 336 / 4845 → 337 / 4848.

### 운영 증적 — 대기 (B2 묶음 3 · C2 §4 3-7 확인 방법)
이 컨테이너에는 운영 Firebase 자격증명이 없어 운영 DB로 돌리지 못했다(에뮬레이터 시드로만 실행을 확인했다). 운영자가 태평양 자정 직후(한국 16:00, 서머타임 해제 기간 17:00) 돌리고
결과를 `docs/운영-점검표.md` '증적'에 남긴다(2026-12-08부터 — 아래 대기 줄은 그때까지의 기록). 결과별 할 일은 시나리오 7 표 — 0건이 된 폴백만 항목마다 별도 배포로 지운다.

```bash
export FIREBASE_SERVICE_ACCOUNT_KEY=…   # 이 셸의 세 명령 모두에(스크립트는 .env를 읽지 않는다)
npm run check:legacy                    # 첫 줄이 `대상: 실제 프로젝트 …`인지 확인
npm run check:legacy -- --detail --yes  # 대상자·시나리오·주거코치 근무 전체 등 — 예상 읽기를 먼저 보인다
npm run check:roles                     # [one-off-migrations]가 요구하는 '문제 0개'
```

- `check:legacy` 증적 줄(`check:legacy YYYY-MM-DD (대상): 점검=건수, …`): **대기**.
- `check:roles`: **대기**.
- 콘솔(count()로 못 세는 것): 색인 `users (role, isActive)`·`schedules (workerId, date, startTime)` 사용량, Metrics Explorer의 `firestore.googleapis.com/document/read_count`·
  `write_count` 시계열 — **대기**.

## 2026-11-26 수정 로드맵 3순위 — 3-6 보안 3순위 (B5 3-A~3-F) + 사용자 결정 반영(지운 대상자)

B5 §9 3순위 여섯 묶음(3-A CSV · 3-B 보안 헤더 · 3-C 개인정보 · 3-D 관리자 안전장치 · 3-E 개발·운영 환경 · 3-F Info)과 2026-11-25 사용자 결정
(사회복지사에게 지운 대상자는 없는 대상자)을 네 부분으로 고쳤다. 부분마다 구현 → 적대적 리뷰 → 수정이고, 고친 소스마다 되돌려 새 테스트가 실패하는 것을
확인했다. 리뷰 should 4건은 모두 반영(계정 CSV 가림 우회 · 보이지 않던 AI 사유 저장 · PC의 전역 git 무시 목록에 기대던 테스트 · 낡은 신호 청크 설명),
nit는 문서로 반영하거나 `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12 단계 6 후속으로 남겼다. 처리방침 문구(A6-007)는 사용자 문구 대기 — 사실표는 같은 곳.
테스트 수: vitest 326 files / 4525 tests → 335 / 4805 · integration 126(8 files) → 139(9 files) · e2e 26 → 27 · rules 59 → 60.

### 지운 대상자 쓰기 + 관리자 안전장치 (A3-008 후속 · B5-015 · A3-016 — dd4fe41 · 724b5ea)
- **사용자 결정 2026-11-25**(3-5 결정 대기 — 추천대로): 사회복지사(관리자 역할이 없는 편집자 — 관리자 겸직은 관리자)가 지운(비활성)·없는 대상자를 고치면
  담당 여부보다 먼저 `client-not-found`이고 아무것도 쓰지 않는다. 판정은 `staffClientMutationError`(`src/domain/access/permissions.ts`) 하나 —
  `POST /api/clients`의 지운 대상자 404(예전 200·403, 없는 대상자는 원래 404), 근무 수정 전 대상자(`checkScheduleWrite` — 근무 창·끌기·일괄·사전 판정이 같은 코드와 문구 '대상자를 찾을 수 없습니다.
  화면을 새로고침해 주세요.')와 `DELETE /api/schedules`는 400(이 경로의 `*-not-found` 계약, 섞인 삭제 묶음은 통째로 거부), 사전 판정은
  `{ok:false, failure:{code:"client-not-found"}}`, 할 일 옮기기·`DELETE`·`PATCH …/done` 404. 그 대상자**에게** 저장(근무 409 `inactive-client`·할 일 400
  `invalid-client`)과 관리자 동작은 그대로. 같은 답을 위해 없는 대상자도 403 `unassigned-client` → `client-not-found`(완전 삭제는 기록이 없어야 해 사실상 닿지 않는다).
- 관리자 안전장치: 본인 사용 중지 400 `cannot-deactivate-self`(읽기·Auth 호출 전), 마지막 활성 관리자의 사용 중지·관리자 역할 빼기 409 `cannot-remove-last-admin` —
  활성 관리자를 대상 문서를 쓰는 같은 트랜잭션에서 센다(`src/server/access/activeAdmins.ts` — `roles` array-contains와 옛 `role ==`, 단일 필드 색인), 막히면 먼저
  바꾼 Auth(사용 중지·표시 이름)를 되돌린다(`revertAccountMutation`). 두 라우트가 batch → 트랜잭션. 동시 요청 에뮬레이터 테스트
  `tests/integration/adminAccounts.route.test.ts` — 두 관리자가 서로를 끄면 하나만 성공(가드를 빼면 둘 다 200·활성 관리자 0). 경로 uid 형식
  (`users/[uid]`·`/active`·`/approval`) 500 → 400 `invalid-uid`.
- 가입 승인 목록: 신청 날짜·시각, '신청서에는 이름과 아이디만 있습니다…' 안내, 같은 이름(띄어쓰기 무시)의 다른 계정과 상태. 사용 중지·승인 오류의 새 코드는 한국어 문구.
- vitest 326 / 4635, integration 126 → 139(`scheduleSaveBranches` 46 → 54 — 지운 담당·지운 담당 밖·없는 대상자의 옮기기·삭제, 새 `adminAccounts` 5).

### CSV 수식 무해화 + 개인정보 (B5-008 · A2-043 · A2-022 · B5-019 · A2-044 · B5-010 · A5-034 · A6-034 · B5-009 — 58fda1a · cf27c60 · c59c494)
- 내보내는 CSV의 글자 칸은 `csvRow`/`csvCell`(`src/domain/shared/csv/core.ts`의 `csvSafeText` 한 벌) — `= + - @`·탭·CR·전각 `＝＋－＠`로 시작하면 `'`를 붙인다.
  근무표(자체 `quote()` 삭제)·급여·자부담·오류 목록·주거코치 템플릿. 숫자는 숫자로 넘긴다(음수 그대로). `parseCSV`가 그 `'` 하나를 떼어 내보낸 근무표·주거코치
  템플릿이 그대로 다시 올라간다 — 계정 CSV만 `keepFormulaGuard`(비밀번호를 적은 그대로). 근무표 CSV 시간·가산은 소수 둘째 자리(A2-022), 오류 목록은 필요한 칸만 따옴표.
- 계정 CSV: 오류 목록은 원래 줄을 옮기지 않는다 — 열 이름으로 읽은 이름·아이디·역할만(비밀번호 `(가림)`, 역할이 틀린 줄은 칸이 밀렸을 수 있어 아이디·역할도 가림,
  머리줄 오류는 아는 열 이름만). 템플릿은 관리자 줄·알려진 비밀번호 없이 3줄(자리값 `직접입력`은 짧아 그대로 올리면 아무것도 만들지 않는다), 비밀번호 안내 한 줄.
  리뷰 반영(c59c494): 머리줄 없는 파일·칸이 밀린 줄이 비밀번호를 오류 목록에 옮기던 것.
- AI: Gemini에는 글에 이름이 나온 지원인력만(이름이 3글자 이상이면 성을 뺀 이름도, 띄어쓰기 무시) 실명과 함께 실제 id 대신 가명 w1 …으로, 근무표 조정의 대상자는
  고른 사람 전부를 실명과 가명 id c1 …으로 보내고 서버가 id를 되돌린다(`src/domain/shared/aiCandidates.ts` — 이름 자체는 가명으로 바꾸지 않는다).
  근무표 조정 입력창(`AiRosterRequestBox`)은 200명 이하면 전원 보내던 분기와 `relevantWorkerIds` prop을 없앴다.
  두 입력창은 보내기 전에 보낼 것과 `AI_SEND_PRIVACY_NOTICE`(앱은 글을 저장하지 않는다 · 무료 요금제 주의 · 병명은 빼고)를 보인다. 근무 불가 해석은 검토 행마다
  고칠 수 있는 '사유' 칸을 두고 그 값만 저장한다(`withReviewedReason`), AI 사유는 20자를 넘으면 받지 않는다(`MAX_PARSED_REASON_LENGTH`).
  리뷰 반영(c59c494): 화면에 보이지 않던 AI 사유가 저장되던 것(사유를 보여 주는 화면이 없고 저장 경로는 이 입력창뿐이었다).
- B5-009: 로그아웃·비활성 로그아웃 뒤 그 사람의 대상자-월 캐시가 디스크(IndexedDB)에 0건이고 남의 항목은 남는지 `AppProviders.test`가 본다
  (테스트 전용 `src/services/fakeClientMonthIndexedDb.ts`) — 전에는 `AppProviders`가 uid를 넘기지 않아도 실패하는 테스트가 없었다.
- 함수 길이 래칫 AccountList 177 → 178, AvailabilityPasteBox 167 → 109(검토 행을 `ReviewRowCard`로).
- vitest 326 / 4635 → 329 / 4693.

### 보안 헤더 + 개발·운영 환경 (B5-018 · A0-008 · B5-020 · A7-017 · B5-021 · A7-011 · A7-016 · A7-033 · A1-032 — 6192cd1 · c657af2 · 6f0f5a2 · 4500a0a)
- 모든 경로(`/:path*` — 화면·API·정적 파일) 응답 헤더는 루트 `security-headers.js`(`next.config.js` headers()): X-Frame-Options DENY · nosniff ·
  Referrer-Policy strict-origin-when-cross-origin · HSTS `max-age=63072000; includeSubDomains`(preload 없음) · Permissions-Policy(카메라·마이크·위치·결제·USB 등 12개 끔 —
  클립보드는 임시 비밀번호 복사 때문에 둔다), `poweredByHeader: false`. CSP는 **Report-Only**만이고 앱이 불러오는 것(Firebase Auth·Firestore 호스트·`apis.google.com`·
  authDomain 틀·인라인 부트 스크립트, 에뮬레이터 빌드는 에뮬레이터 주소)만 적는다 — Next 인라인 스크립트에 nonce가 없어 `'unsafe-inline'`이 남는다.
  smoke:http가 화면·매니페스트·API 헤더를, 에뮬레이터 e2e(26 → 27)가 로그인·근무표·관리·설명서의 보고 전용 위반 0을 본다.
- `.gitignore`: `.env*`(`!.env.example`)·`*-firebase-adminsdk-*.json`·`serviceAccount*.json`·`service-account*.json`·`*.pem`(추적 중인 파일은 새로 무시되지 않는다).
  `tests/scripts/secretFilesIgnored.test.ts`는 저장소 `.gitignore`만으로 판정한다 — 리뷰 반영(4500a0a): PC의 전역 무시 목록·`.git/info/exclude`에
  `.claude/settings.local.json`이 있으면 실패하던 것(적대적 설정 3가지로 고정). `.claude/settings.local.json`은 권한 설정이라 소유자 결정 대기.
- 운영 스크립트: 붙기 전에 `대상: 실제 프로젝트 …`/`대상: 에뮬레이터 …`를 출력하고 설정 프로젝트 ≠ 서비스 계정 키 `project_id`면 멈춘다(`scripts/lib/firebaseTarget.js`).
  `migrate:*` 실제 실행은 문서마다 변경 전 값을 `backups/migrations/<스크립트>-<시각>.jsonl`(파일 0600·폴더 0700)에, 실행 요약 1건을 auditLogs(`system.migration.run` —
  변경 이력 '운영 스크립트 일괄 수정')에 남긴다(바뀐 것이 없으면 둘 다 없음, 구조 테스트가 모든 `migrate-*`에 강제). `migrate:roles`에 읽기 가드(`--yes`).
  `backup:export`는 0700/0600·파일이 있는 `--out`은 읽기 전에 거부·에뮬레이터는 자격증명 없이. readiness가 키 `project_id` 불일치와 `NEXT_PUBLIC_`가 붙은 서버 비밀값
  (GEMINI·SERVICE_ACCOUNT·PRIVATE_KEY·SECRET)을 실패로 본다. 에뮬레이터에서 실제 실행 확인(고친 근무 1건 → 0600 기록·감사 1건, 다시 돌리면 아무것도 남지 않음).
- vitest 329 / 4693 → 333 / 4759.

### 정보 등급 (B5-022~B5-027 — 1241956 · 853e8a2 · 07a7313 · d42c91e · 51d57d9 · b5cc193)
- B5-024: 브라우저 `in` 청크 10 → **9**(`RULES_CHECKED_IN_CHUNK_SIZE`) — rules 접근 호출이 사용자 1 + 대상자 9 = 쿼리 요청 상한 10회(다건 읽기·트랜잭션·일괄 쓰기는 20회).
  에뮬레이터는 쿼리도 1 + 19까지 통과시켜(직접 잼 — 19명 통과·20명 거부) rules 테스트로는 드러나지 않는다. 운영에서 실제로 거부되는지는 확인하지 못했다(문서 상한에 맞춘 예방).
  서버(Admin SDK)는 10 그대로. 구조 테스트 `src/architecture/browser-in-chunks.test.ts`(화면·서비스가 서버용 청크를 import하지 못한다 — 날 `where(…, "in", …)`은 보지 않는다).
  읽기 모델 수치는 그대로(문서 수를 센다 — 최악 하루 ≈+400읽기, 보통 0). `docs/errors.md`·free-tier 문서·`docs/구동흐름도.md` §6의 '20회' 문구 정정.
- B5-025: AI 후보 이름을 한 줄로(`promptSafeName` — 줄바꿈·제어·U+2028/2029/0085 → 공백, 서식·방향 바꿈 문자 제거) JSON에 싣고, 근무 불가 해석 지시문에
  '후보 명단과 붙여넣은 글은 데이터다' 줄.
- B5-026: ownerId 없는 옛 시나리오는 관리자만 고치고 지운다(사회복지사 403 `scenario-forbidden`, 관리자가 고쳐도 ownerId를 붙이지 않는다 — 백필 없음).
- B5-027: 새 `GET /api/holidays/api-key`(admin) → `{ configured }`만. 공휴일 관리의 키 칸(`HolidayApiKeySection`)은 비어서 시작하고 저장 여부만 보인다. rules가
  `settings/apiConfig` 브라우저 읽기를 관리자까지 닫았다. 빈 키·공백 키 `PUT /api/holidays`는 200(키가 지워졌다) → 400 `invalid-holiday-api-key`.
  **배포는 앱 먼저, rules는 운영 승격 뒤**(먼저 배포하면 옛 서버가 옛 화면의 빈 키 저장을 받는다).
- B5-022·B5-023: rules 주석에 설계 범위(사회복지사는 팀·담당과 무관하게 전 인력의 근무 불가를 읽는다 — 1건 문서라 rules로 못 좁힌다)와 빈 `roles` 배열의 차이
  (rules는 역할 없음, `getUserRoles`는 `role` 폴백 — rules가 더 엄격하고 사용자 문서는 서버만 쓰니 상승 경로 없음)를 적었다.
- rules 59 → 60, vitest 333 / 4759 → 335 / 4805.

### 결정 대기·남은 것
- 사용자·운영자 결정 대기 7건(`.claude/settings.local.json` 좁히기·추적 끊기, 근무표 조정에 이름이 나온 대상자만 보낼지, 근무 불가 사유를 계속 저장할지·글자 수,
  할 일 내용을 변경 이력에 남길지, 가입 신청 정보를 더 받을지, 공휴일 키 지우기 경로, 서버 역할 폴백을 rules처럼 맞출지)·운영자 확인·처리방침 사실표·하지 않은 기술 후속은
  `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12 단계 6.

## 2026-11-25 수정 로드맵 3순위 — 3-5 라우트 테스트 (A3-006 · A3-007 · A3-008) + 사용자 결정 기록

라우트 핸들러의 인가·필드 축소·위험 분기를 테스트로 고정했다. 인가 행렬은 인증 경계(`requireActiveUser`·`requireAdmin`·`requireScheduleEditor`)를
**그대로** 돌리고 그 아래 Admin SDK를 가짜로 둔다(조회·쓰기 행렬은 캐시·레이트리밋 등도 대역) — 라우트별 테스트는 경계를 흉내 내 역할을 직접 건네므로
라우트마다 "어느 경계를 부르는가"(토큰 폐기 확인을 묻는지 포함)와 그 경계를 지나는 겸직·점검 중은 시험되지 않았다(경계 함수 자체는
`src/server/firebase/admin.test.ts`가 본다). 부분마다 구현 → 적대적 리뷰 → 수정이고, 고친 소스마다 새 테스트가 옛 코드에서 실패하는 것을
확인했다(구현 커밋의 수정 ceeebc4·371c3d1·5a48ff0은 리뷰어가 새 테스트를 옛 커밋에 붙여 다시 확인, 리뷰 반영 수정 b5c37ef·f544839는 수정자가 되돌려 확인). 첫 부분(사용자 결정 — 번들 예산 레이아웃 포함 수치·로그아웃 상태 첫 그림, 8e5019b · 599c543)은
아래 2026-11-24 항목이다.
테스트 수: vitest 300 files / 3126 tests(3-4 끝) → 302 / 3150(첫 부분) → 326 / 4525 · integration 57(5 files) → 126(8 files) · e2e 24 → 26(첫 부분) · rules 59 그대로.

### 조회 라우트 인가·필드 축소 (A3-006 — ceeebc4 · fc8a362 · b5c37ef)
- 인가 행렬 `src/server/routes/readRoutes.access.test.ts`(165): 조회 라우트 11개 × 역할 8(겸직 포함) × 인증 상태 6 + 토큰 폐기 확인 여부(`/api/admin/read-usage`만).
  거부는 라우트 코드이고 아무 데이터도 읽지 않는다. 거부 대신 거르는 라우트에서 rules가 아무것도 열지 않는 역할은 200 + 빈 결과이고 역시 읽지 않는다.
- 응답 키 허용 목록: by-workers 근무(대상자 식별자 없음)·by-clients 주거코치 축소본·worker-summary 익명 행(팀·등급·담당 id 없음)·사전 판정 코드별
  (무작위 400요청 안에서 — 코드 8가지 + 통과)·검색 결과(id·name·team, 20건, 레이트리밋 10분 60회 고정). payroll·self-pay(`reports/adminSummaries.test.ts` 24)·
  read-usage(`admin/read-usage.test.ts` 4) 라우트 테스트 신설, mine·by-clients·by-workers·worker-summary·monthly-usage·search 보강.
- **결함 수정**(ceeebc4 · B5-012 후속): `/api/schedules/mine`이 지운(비활성) 대상자의 본인 근무를 메모까지 돌려줬다(담당 `assignedStaffIds`만 봤다) →
  담당 조회에 `isActive == true`. 색인 `clients (assignedStaffIds, isActive)`는 `/api/clients/mine`과 같아 배포 순서 영향 없음.
  **동작 변화**: 지원인력 달력·요약에서 지운 대상자의 지난 근무가 빠진다(담당 해제와 같다).
- **결함 수정**(b5c37ef · 리뷰): 주거코치 전용 계정에게 mine이 남은 담당(역할을 잃어도 서버는 `assignedStaffIds`를 치우지 않는다)의 본인 근무를 원본으로 줬다 →
  rules에 schedules 읽기 분기가 있는 역할(admin·staff·worker)이 아니면 200 `{ schedules: [] }`(캐시·담당 조회 없음). 행렬에 '200 빈 결과' 행 종류를 더했다.
- vitest 302 / 3150 → 305 / 3367.

### 근무 저장 트랜잭션 서버 분기 (A3-007 — cbffe48 · 2475d31 · 6f10da4)
- `tests/integration/scheduleSaveBranches.route.test.ts`(46): 토큰 확인만 가짜이고 편집자 확인·사용자 문서·점검 플래그·레이트리밋 버킷·트랜잭션은 에뮬레이터 그대로.
  거부마다 버킷 밖 문서 전체(근무·감사·락·게이트·신호·캐시)를 앞뒤로 견주고, 버킷은 인증·본문 검사를 통과한 요청만 1 소비하는지 본다.
  대장의 8개 사례 중 동시 저장 락은 기존 통합 테스트가 이미 고정했고, 나머지 7개(돌봄코치 연간 — 전년 12/31 야간 몫·고치는 근무 제외, 시니어 일 한도·방문형 경고,
  429, 쓰기 상한 409 — 저장·삭제 95/96건, 공백, staff 담당 밖 수정·삭제, 없는 id 400)에 동시 이중 삭제·비활성/없는 대상자·배정 불가 인력·임시 비밀번호와
  역할 12종(겸직·역할 순서 — 관리자·사회복지사 겸직은 관리자) × 인증 상태 7을 더했다.
- 저장 경로 색인 정적 대조 `src/server/schedules/scheduleQueryIndexes.test.ts`(2): 저장·삭제·사전 판정 트랜잭션 조회 모양(4가지) ↔ `firestore.indexes.json` —
  에뮬레이터는 색인을 강제하지 않는다. 브라우저 서비스·캐시 빌더·다른 라우트의 조회는 보지 않는다.
- 소스 변경 없음(새 테스트가 모두 지금 코드에서 통과). 리뷰 반영: 관리자·사회복지사 겸직 행이 없어 편집자 우선순위를 뒤집어도 통과하던 것, 삭제의 쓰기 상한
  409가 어느 층에서도 시험되지 않던 것(둘 다 뒤집어 실패 확인).
- integration 57 → 103, vitest 306 / 3369.

### 쓰기 라우트 ① — 주거코치 근무·대상자·시나리오·근무 불가 (A3-008 — 371c3d1 · a7aef47 · 77e70fd · d342bd2 · 34a00c6 · 10ee986 · f544839 · 29779c3)
- 인가 행렬 `src/server/routes/mutationRoutes.access.test.ts`(190) — 역할 12(편집 역할이 뒤에 있는 겸직 worker+staff·coach+admin 포함: `roles[0]`만 보는 경계를
  넣기 전 0건, 넣은 뒤 16건이 잡는다 — 34a00c6).
- 핸들러 위험 분기: `house-coach-shifts.checks.test.ts`(50 — 주 52시간 월~일·주를 넘는 배치·일요일 끝, 겹침·자정 넘김·겸직 교차, 하루 유형, 입구·레이트리밋 순서),
  `clients.test.ts`(55 — staff 허용 13필드·deleteFields·요약 명시 삭제·이름 게이트·기록 있는 완전 삭제 409), `schedule-scenarios.test.ts`(7 → 33 — 소유자·원본 범위·정규화),
  `worker-availability.test.ts`(12 → 47 — 인력별 경로 병합·`null`/`{}`·대상 확인).
- 에뮬레이터 병합 `tests/integration/clients.route.test.ts`(9)·`tests/integration/workerAvailability.route.test.ts`(14 — 동시 쓰기·깊은 병합 없음·백틱/공백 id).
- **결함 수정**(371c3d1 · A2-042): 주거코치 주 52시간 초과 `coach-weekly-hour-limit-exceeded`가 500으로 나가 화면에 원시 코드가 보였다 → 공용 매핑 409 + 한국어 문구
  (주거코치 자동배치 토스트 포함).
- **결함 수정**(f544839 · A3-027 나머지): 근무 불가 DELETE가 대상을 확인하지 않아 없는 id·사용 중지 인력의 키를 전 인력 공유 문서에 쌓았다(200) → PUT과 같은 대상 확인
  (400 `invalid-worker`). `.`이 든 id는 DELETE가 SDK 500(PUT은 사용자 확인에서 400 `invalid-worker` — 그 id의 활성 인력 문서가 있으면 SDK 500)
  → PUT·DELETE 입구에서 400 `invalid-worker-availability-input`.
- 결정 대기로 기록(29779c3): 사회복지사가 지운 담당 대상자의 서비스 설정을 고칠 수 있다(`POST /api/clients` 200) — ②·A3-007에서 찾은 같은 종류와 합쳐
  `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12에 한 건으로 둔다.
- vitest 306 / 3369 → 309 / 3725, integration 103 → 126.

### 나머지 라우트 ② + 라우트 테스트 래칫 (A3-008 · A3-005 · A3-033 — 5a48ff0 · 99252a9 · 22ccedb · ff7f003 · 81df94e)
- 공용 Admin SDK 대역 `src/server/firebase/fakeFirebaseAdmin.ts`(테스트 전용 — 트랜잭션·배치 원자성, merge, 점 경로 update, FieldValue, 쿼리·count, 커밋·Auth 실패 주입,
  `verifyIdToken`의 폐기·사용 중지). 인증 경계·레이트리밋·디렉터리·감사 빌더는 진짜다.
- 인가 행렬 `editRoutes.access.test.ts`(324 — 할 일·패턴·공휴일·주거코치 설정·월 시급·단가·근태·팀 18 메서드)·`accountRoutes.access.test.ts`(262 — `/api/admin/*`·
  비밀번호 변경·요약 자가 치유·AI(설정 조회·근무 불가 해석) 14행(13 메서드), 계정 경로의 토큰 폐기 확인 — Auth에서 사용 중지된 계정 403 `active-user-required`), 역할 11 × 인증 상태 6.
- 핸들러 테스트 14파일 신설(할 일 26·완료 8·패턴 29·패턴 켜기 6·주거코치 설정 15·월 시급 12·단가 16·근태 20·팀 5·초기화 7·계정 사용 중지 8·가입 승인 13·최초 설정 16·
  요약 재생성 한도 1) + 기존 파일 보강(공휴일 키·계정 목록 페이지·계정 수정의 관리자 전용 필드·자가 치유 강제 옵션·계정 추가 보상). 계정 보상 경로(가입 승인의 Auth
  되돌리기·계정 추가의 Auth 삭제, 되돌리기마저 실패하면 `account-consistency-repair-required`)와 Auth 사용 중지 행렬의 문서 시드는 리뷰 반영(81df94e).
- 라우트 테스트 래칫 `src/architecture/route-tests.test.ts`(2): 핸들러 ↔ 어댑터 같은 경로·같은 메서드, 메서드마다 그 이름을 import하는 테스트, 예외 목록 = 실제
  (조사 때 23개 → 0). 이름 import만 보고 단언의 세기는 보지 않는다.
- **결함 수정**(5a48ff0 · A3-033 일부): 공휴일 월별 조회가 인증 거부를 모두 403 `admin-required`로 바꿔 만료·위조 토큰(401 — 이 경로는 폐기 확인을 하지 않는다)·사용 중지(403 `active-user-required`)·점검 중(503)을
  화면이 알아보지 못했다 → `apiErrorResponse` 그대로.
- 대장의 미결 항목(A3-016·A3-017·A3-028·A3-029·A3-030)과 사회복지사의 지운 대상자 쓰기는 지금 동작을 테스트로 고정하지 않았다(예외: `todos.test.ts`가 지운 대상자
  새 할 일의 사회복지사 400 `invalid-client`를, `setup.test.ts`가 A3-057의 GET 404·POST 403을 고정 — `00-계획-및-진행현황.md` §12).
- vitest 309 / 3725 → 326 / 4525.

### 사용자 결정 기록 (2026-11-24)
- 락 입도: 지금(센터 전체 날짜 락) 그대로 — 판정 축 락은 하지 않는다. 다시 볼 조건: 배포 뒤 `schedule-busy` 실측이 잦을 때
  (`docs/firestore-read-reduction-plan-2026-10-15.md` 5.6 설계 메모·결정 전 테스트 4가지는 그대로 둔다).
- roles custom claims: 하지 않는다 — 로그인 토큰에 역할을 넣지 않는다(같은 문서 §6의 3 설계 메모는 기록으로 둔다).
- 남은 결정 대기 1건(사회복지사가 지운 담당 대상자의 데이터를 고치는 경로)과 하지 않은 리뷰 후속은 `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12.

## 2026-11-24 사용자 결정 — 번들 예산 레이아웃 포함 수치 · 로그아웃 상태 첫 그림 (3-4 3-d 후속, 3-5 단계 첫 부분)

3-4 3-d가 남긴 결정 대기 두 건을 추천대로 반영했다(`docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12).

### 번들 예산 — 레이아웃 포함 첫 로드 (B4-007)
- `check:bundle-budget`이 Next 빌드 표의 First Load JS 옆에 **레이아웃 포함 수치**(페이지 항목 ∪ 그 위 모든 세그먼트의 레이아웃·오류 경계 ∪ 루트
  `global-error`, 같은 파일은 한 번)를 내고 `scripts/bundle-budget.json` `withLayouts`(2026-11-24 빌드 + 10%, 새 라우트 기본 330kB)와 대조한다.
  둘 중 하나라도 넘으면 실패, 예산 파일에 `withLayouts`가 없어도 실패. 더할 항목은 `next start`로 띄운 운영 빌드의 각 주소 HTML이 부르는 청크와 대조했다.
- 2026-11-24 빌드(빌드 표 → 레이아웃 포함): /terms 104.9 → 150.8 · /login 143.1 → 152 · /help 151.3 → 168.1 · /calendar 367.1 → 384.3kB.
  auth-context가 Firestore를 다시 정적으로 싣게 바꾼 빌드는 /terms·/setup·/·/_not-found가 레이아웃 포함 수치(≈250kB)로만 실패했다(빌드 표 103~110kB는 예산 안).
- 테스트 이름의 "(레이아웃 청크 포함)"(페이지 항목은 레이아웃 청크를 포함하지 않는다)을 고쳤다.

### 로그아웃 상태 첫 그림 — 앱 틀 뼈대는 세션이 있을 것 같을 때만 (U07 후속)
- **동작 변화**: 로그아웃한 브라우저가 (main) 주소(/dashboard 등)를 열면 로그인 화면으로 넘어가기 전에 앱 틀 뼈대 대신 가운데 "업무 공간을 준비하고 있습니다"
  (3-d 전 그림)를 본다. 세션이 확인된 적 있는 브라우저의 새로 고침은 그대로 첫 페인트부터 뼈대다. 세션 없음이 확인돼 로그인 화면으로 넘어가는 동안은 늘 준비 표시.
- 세션 표시 `lib/session-hint`(localStorage 한 칸) — `auth-context`가 로그인 사용자 확인(리스너·`login()`) 때 남기고, 세션 없음(리스너 null)·로그아웃·
  끝난 세션(`clearSessionData`) 때 지운다. 루트 레이아웃의 `SessionHintBoot`(부트 스크립트·CSS)가 첫 페인트 전에 `<html data-session-hint>`를 붙이고,
  앱 틀은 두 그림을 모두 그려 CSS가 하나만 보인다 — 렌더가 저장소를 읽지 않아 서버 HTML과 첫 그림이 같다(그린 뒤 읽는 안은 세션 있는 사람에게 그림이 한 번 더 바뀐다).
  저장소를 못 쓰면 표시가 없어 준비 표시. 역할에 기대는 것은 여전히 역할 확정 뒤에만 그린다.
- 앱 틀의 분기는 `AppShellGate` 하나로 모았다(함수 길이 래칫 AppShell 193 → 192, AuthProvider 159 → 157 — 로그아웃 주석을 `clearSessionData` 설명으로 옮김).

## 2026-11-19 수정 로드맵 3순위 — 3-4 저장 경로 읽기 (B4-001 · B4 3차 3-a~3-d) + 시나리오 편집 결정

여섯 부분을 차례로 고쳤다. 부분마다 **바꾸기 전 계측·고정 테스트를 옛 코드에서 먼저 통과**시키고(리뷰어가 새 테스트를 옛 커밋에 붙여 다시 확인),
가짜 DB(`server/schedules/scheduleRouteFakeDb.ts`)가 Firestore 과금 규칙(getAll 문서마다 · 쿼리 max(1, 문서) · 트랜잭션 밖 3)으로 읽기를 세고
커밋 반영·트랜잭션 밖 읽기·왕복까지 흉내 내게 했다. **저장 트랜잭션은 그대로 권위 있는 판정이다** — 판정 결과 지문(saveRules · mutationTrace
결과)은 전 구간 그대로다. 아래 숫자는 가짜 DB 계측과 모델 추정이고 운영 실측이 아니다.
⚠️ 중간 커밋 f0d26bb · b2ef1d8 · 2704098은 무거운 테스트의 시간 한도가 f565bb4에서야 붙어 병렬 실행에서 빨갛게 나올 수 있다 —
`git bisect skip` 대상(기록을 다시 쓰지 않았다).

### 시나리오 편집 — 배정 불가 인력은 경고만 (사용자 결정 2026-11-18 — dba6bc4 · fd2da03 · 9e99fb0)
- **동작 변화**: 시나리오에서 근무 창·끌기로 배정할 수 없는 인력(담당 아님·지원인력 역할 없음·사용 중지·목록에 없음)의 근무를 넣거나 옮기면
  막지 않고 스냅샷에 넣은 뒤 "시나리오에 넣었습니다. 다만 ○○ 님은 … 반영할 때 막힙니다 — …"(이유마다 한 문구)를 성공 안내 대신 띄운다.
  staff 담당 아닌 대상자·겹침·2인 지원·일일·연간 한도·비활성 대상자는 시나리오에서도 막는다. 실제 근무표·서버는 그대로 막는다.
- **동작 변화**: 반영 확인 창(`ScenarioApplyModal`)이 그런 근무를 인력·이유·건수로 보이고 **보내기 전에** 막는다(예전: 삭제 뒤 저장이 서버에서
  거부 → 중단 + 원본 복구 시도, 요청 4회). 다른 이유의 서버 거부는 예전처럼 중단 + 복구 시도(바꾸기 전 고정 테스트). 리뷰 반영: 인력 목록을
  받기 전에는 '불러오는 중'으로 막기만 하고 인력별 목록은 보이지 않는다 — 빈 목록으로 판정하면 모든 인력이 '목록에 없음'이 된다(staff는 인력
  요약이 조각이면 다시 만들 때까지 빈다).
- 판정 `checkScheduleWrite`에 `invalidAssignment: "warn"`(통과 결과에 `assignmentIssue`) — 막는 모드 결과는 그대로(saveRules·mutationTrace 지문 불변,
  무작위 4,000회로 경고 모드 = 배정을 맞춘 세계의 막는 모드). 스냅샷 api에만 `target: "scenario"`. 서버 라우트는 옵션을 넘기지 않는다(본문·항목에
  실어도 400 `invalid-assignment`, server/ 미사용 — `schedules.saveRules.test.ts`). 읽기 변화 없음(반영 확인은 구독 중인 목록만 본다).

### 일괄 저장 읽기 (3-a · B4-001 · P01 2단계 · 계획 5.4 — f0d26bb · b2ef1d8 · 2704098 · f565bb4 · bfaf424 · 1f524c4)
- 계측 먼저: 실제 라우트에 운영 모양 센터 150명(`bulkSaveFixture.ts`)의 한 달치를 150건씩 보냈다(`bulkSaveReads.test.ts`). 날짜순 30명 × 1달:
  서버 읽기 1,906 · 쓰기 2,708 · 날짜 락 삭제 53, 저장자 달력의 청크마다 재요청 5,037. 150명 한 번은 첫 청크가 쓰기 상한 409 — 아무것도 저장되지 않았다.
- `planChunkedSave`(`domain/schedule/bulkSaveOrder.ts`)가 150건 넘는 새 근무를 받은 순서와 대상자 묶음순 중 고른다 — 두 순서의 청크별 서버 읽기·쓰기를
  저장 트랜잭션과 같은 식(`domain/schedule/chunkedSaveCost.ts` — 기존 근무를 다 넘기면 가짜 DB 계측과 같다)으로 셈해 읽기가 늘지 않을 때만 묶음순
  (받은 순서만 쓰기 상한이면 묶음순, 수정이 섞이면 그대로). 판정에 영향을 주는 두 근무(`mayAffectWriteCheck`)의 앞뒤는 지킨다 — 무작위 판정 대조
  (200묶음 · 3,000쌍)와 실제 라우트 대조(다 통과하면 근무 문서 전체가 같다, 실패가 섞이면 멈춘 코드가 그 순서의 첫 실패 판정).
- 계측(30명 × 1달, 날짜순 → 고른 순서): 전담 1,906 → 1,060 · 같은 날 공유 4,947 → 2,039 · 사슬 5,812 → 2,758 · 얽힘 4,829 그대로 ·
  인력이 날마다 바뀜 1,552 그대로(묶음순이면 4,774) · 3명씩 나눠 맡음 2,412 → 1,197. 전담 센터 재요청 5,037 → 1,312. 150명 한 번(전담) 409 → 끝까지(읽기 4,706).
- **동작 변화**: 부분 실패 문구 "앞 N건" → "먼저 보낸 N건". 나눠 저장 안내가 실제 순서('(대상자별로 모아서)'·'(날짜순으로)')와 쓰기 상한에 걸릴
  묶음('N번째 묶음에 … 대상자를 30명 이하로 나눠 적용하세요')을 알린다(`useChunkedSavePlan`). CSV는 서비스가 알려 준 저장된 근무로 행을 뺀다.
  묶음 청크가 그 대상자들의 한 달 날짜 락을 잡는다(전담 30명 삭제 53 → 204).
- 지난달 복사 원본을 대상자-월 서버 캐시로(`fetchClientMonthSchedulesOnce` → by-clients, 앞뒤 1일 제외): 30명 904 → 122, 150명 4,536 → 610(캐시가 맞을 때).
  대상 월 검증 조회는 그대로. e2e 21 → 23(관리자·사회복지사의 복사 원본 — 경계 근무를 자르지 않으면 실패 확인).
- 리뷰 blocker: 첫 묶음순은 여러 대상자를 다른 날 맡는 인력이 있으면 날짜순보다 많이 읽었다(리뷰 계측 1,029 → 1,559~2,947) → 위의 비용 비교로
  고쳤다. 얽힌 센터는 날짜순이라 쓰기 상한이 남는다 → 30명 묶음 안내·`estimateBulkSaveCost`의 `order: "date"`·모델의 `overWriteCapChunksIfEntangled`.
- 모델: 지난달 복사 30명 1회 ≈8,300 → ≈6,400, 월초 피크일 ≈79,900 → ≈72,100, 평균일 ≈40,300 → ≈40,100(`MODEL_UPDATED_AT` 2026-11-18).

### 단건 저장 사전 판정 (3-b ① · P03 · 계획 5.3 · B4-003 — de7a052 · 03608ad · b8549e4 · 40a8666)
- 새 경로 `POST /api/schedules/check`(`server/routes/schedules/check.ts`): 저장과 같은 인증·본문 검사(`parseScheduleSaveItems` — 저장도 이것으로)·
  읽기(`readScheduleSaveContext(…, "check")` — 락만 뺀다)·판정을 읽기 전용 트랜잭션으로. 응답은 `scheduleCheckOutcome`(코드·겹친 시각·한도 시간·
  배정 불가 이유 — 담당 밖 근무는 시각만). 쓰기는 레이트리밋 버킷 `schedule-check-{uid}`(60초 30회) 1건, 항목 10건까지.
- 화면 판정을 `planScheduleSave` → 판정 → `describeScheduleSave`로 나눴다(옛 함수 사본과 무작위 4,000회 같음). 사회복지사 근무 창·끌기
  (`ScheduleEditorApi.serverCheck`)는 볼 수 있는 대상자 전원 × D±1 조회 대신 사전 판정을 쓰고, 2인 표시를 붙이거나 뗄 때만 저장할 대상자의 D±1을
  읽는다. 사전 판정 요청이 실패하면(망·5xx·429·모양 어긋남) 판정 없이 저장한다. 관리자·시나리오는 그대로(관리자 화면 판정 5.5~7.3 < 사전 판정 17~21).
- 계측(가짜 DB `scheduleCheckReads.test.ts`, 사회복지사 저장 1건 평균): 담당 15·25·40명 43·73.3·116.7 → 17.2·17.4·17.4, 같은 날 나눠 맡는 센터
  15·40명 69·184.7 → 21.3. 리뷰 계측: 담당 3·5명은 8·15 → 16.8·17.6으로 조금 늘어난다(옛 값이 rules get()을 세지 않아 실제 손익점은 ≈4명).
- 의도한 차이: 화면이 몰랐던 근무(담당 밖 대상자의 같은 인력 근무·겸직 주거코치 근무·이듬해 연간 몫)를 미리 알린다(`scheduleCheckMessages.test.ts`).
- 모델: 사회복지사 단건 저장 ≈186 → ≈147(쓰기 9 → 10), 평균일 ≈40,100(80%) → ≈38,400(77%). integration 45 → 49. 함수 래칫 77 → 76개(`runSaveFlow`).

### 저장 뒤 대상자-월 재계산 없애기 — write-through (3-b ② · P03 · 계획 5.5 — b144908 · 73ec41b · fdc7e02 · e523392)
- 저장·삭제 트랜잭션이 마지막 읽기로 저장·삭제하는 근무(수정 전 포함)의 대상자-월 캐시(8개 이하)와 게이트를 읽고, 맞는 캐시만 커밋 뒤 근무(형제
  가산 포함)로 고쳐 커밋 뒤 게이트 값으로 찍는다(`server/schedules/clientMonthWriteThrough.ts`, 모양은 빌더와 같은 `clientMonthCachePayload`).
  없음·낡음·256 KiB 초과·쓰기 몫 부족은 무효화만. 고친 캐시 1건 = 커밋 전 쓰기 1건(POST·DELETE 식 따로, 남은 몫만큼만). 일괄 비용 미러·청크 셈에 반영.
- 먼저 옛 코드로 계측·동일성을 고정했다(`saveRefetchReads.test.ts` · `clientMonthWriteThrough.route.test.ts` — 무작위 저장·삭제 뒤 빌더 결과 = 원본 재계산,
  순서까지). 결과 지문 그대로, 읽기 지문 3개는 의도한 변경(캐시 읽기를 빼면 옛 지문과 같다 — 리뷰 확인). 에뮬레이터 7건(integration 49 → 56).
- 계측(가짜 DB sparse, 트랜잭션 + 저장자 재요청 평균(p95)): 새로 넣기 58.5(86) → 27.5(32) · 옮기기 63.7(90) → 33(38) · 지우기 52(76) → 29.7(54).
  일괄 30명 복사는 달력이 그 달을 열어 두면 청크마다 재요청 1,312 → 151(캐시가 없으면 서버 1,060 → 1,096).
- 모델: 사회복지사 단건 저장 ≈147 → ≈108, 관리자 ≈131 → ≈93, 평균일 ≈38,400(77%) → ≈36,100(72%), 피크일 ≈70,500 → ≈68,400, 쓰기 ≈1,090 그대로.
  `measure:schedule-api`의 저장 1건 고정 읽기 10 → 14(상한 100 그대로).
- 근무자-월 캐시는 하지 않았다(저장 직후 다시 받는 화면이 없다). 그 대상자-월 캐시가 있으면 같은 대상자-월의 동시 저장은 날짜가 달라도 캐시·게이트에서 부딪혀 한쪽이 다시
  돈다(에뮬레이터 동시 저장 5~6건은 모두 성공).

### 트랜잭션 독립 읽기 병렬화 (3-c · P14 · A3-036 — 71bfed5 · 9fe2176 · 5e50ec0)
- 저장·삭제·사전 판정 트랜잭션이 서로 기대지 않는 읽기를 의존 단계마다 함께 보낸다(`readConcurrently`). 저장 ① 수정 대상 → ② 날짜·연간 락 →
  ③ 대상자·인력 문서·두 축 `in` 청크·겸직 주거코치·공휴일 색인·돌봄코치 연간 → 캐시, 삭제 ① 지울 근무 → ② 대상자·락 → ③ 형제·공휴일 → 캐시.
  락은 검증 조회보다 앞 단계다 — 함께 보내면 겹침 판정이 경합한다(가짜 DB 불변식 `expectValidationAfterLocks`; 에뮬레이터는 락을 빼도 통과해
  이 경합을 드러내지 못한다 — 확인).
- 실패하면 모두 끝난 뒤 단계 순서의 첫 오류를 던진다(`Promise.all`이면 SDK 재시도 판단이 도착 순서에 달린다 — 바꾸면 테스트 5개 실패). 무작위
  저장 200·삭제 150에서 실패하는 읽기 둘의 도착 순서를 바꿔도 응답·커밋이 같다.
- 읽기 집합·결과 지문(병렬화 전 71bfed5)과 과금 읽기 그대로 — 읽기 예산 모델 변화 없음. `mutationTrace` 지문을 순서 → 단계·집합으로 바꿨다.
- 왕복(가짜 DB, 커밋 제외): 새 근무 8 → 3 · 수정 9 → 4 · 돌봄코치 9 → 3 · 사전 판정 6 → 2 · 삭제 6 → 4 · 4 → 3 · 30명 일괄 청크 15~18 → 2. 락을 쥔 왕복
  단건 6~7 → 3~4 · 청크 13~16 → 2. 왕복 25ms로 둔 벽시계 새 근무 205 → 78ms · 청크 472 → 67ms, 에뮬레이터(로컬) 새 근무 46 → 33ms · 돌봄코치 55 → 36ms.
- 경합 소진은 두 라우트 모두 409 `schedule-busy` 그대로(사용자 결정 2026-11-18). 락 입도는 바꾸지 않고 설계 메모만(`docs/firestore-read-reduction-plan-2026-10-15.md`
  5.6 — 결정 대기). 동시 겹침 에뮬레이터 테스트 1건(integration 56 → 57).

### 초기 로딩 (3-d · U01 · U04 · U07 · B4-007 · B4-009 — f19fc30 · 946e0fd · 7beefba · 835e0af · 5590f87 · 1092cb9)
- Firestore 지연 로드(U01): `lib/firebase`(앱·Auth만)와 `lib/firestore`(인스턴스·영속 캐시 설정·캐시 비우기·사용자 문서)를 나누고 auth-context는 `import()`로.
  First Load(Next 빌드 표) /login 243.3 → 143.1 · /signup 248 → 147.8 · /change-password 249.7 → 149.4 · /help 251.5 → 151.3kB, /calendar 366 → 367.1kB.
  루트 레이아웃 청크까지 더한 실제 첫 로드 /terms 249.2 → 149.0kB. 번들 예산 4개 라우트를 그 빌드 + 10%로 낮췄다. 구조 테스트 `initial-load.test.ts` 신설.
  패키지 `firebase/firestore`를 직접 `import()`한 중간안은 트리 셰이킹이 풀려 /calendar가 377kB가 되어 버렸다.
- 끌기(U04): 센서 설정 상수, 놓을 칸 껍데기(CellDropZone), 카드 항목 memo. 근무 60건 달력에서 화면 상태 1회 변경의 다시 그리기 카드 60 · 칸 42 → 0,
  카드 고르기 카드 요소 60 → 1, 끌기 1회 카드 요소 480 → 0. 실제 센서로 끌기 배선을 먼저 고정(jsdom + e2e 1건 — e2e 23 → 24).
- 로그인 상태를 확정하는 동안 앱 틀 뼈대(U07 — 메뉴 항목·이름·하단 탭·본문 없음). roles custom claims는 설계 메모만(계획 §6의 3 — 결정 대기).
- 리뷰 반영(1092cb9): Firestore 조각을 받지 못할 때(불안정한 망·배포로 바뀐 조각 이름)의 재시도·'다시 시도'·다시 로그인·로그아웃·세션 끝내기를
  `auth-context.lazyFirestoreFailure.test.tsx`(6건)로 고정 — 동작 변경 없음.
- 읽기 수 변경 없음. 함수 래칫 76 → 75개(`CalendarCell`).

### 결정 대기로 남긴 것
- 락 입도(센터 전체 날짜 단위 → 판정 축 락 등) — 계획 5.6 설계 메모. roles custom claims — 계획 §6의 3. 번들 예산에 루트 레이아웃 청크를 넣을지,
  로그아웃 상태에서 /login으로 넘어가기 전 잠깐 보이는 뼈대 — 3-d 후속. 운영자 확인과 남은 후속은 `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12.

## 2026-11-18 수정 로드맵 3순위 — 3-3 큰 파일 분해 + 함수 길이 래칫

네 부분을 차례로 나눴다. 부분마다 **나누기 전 특성 테스트를 옛 코드에서 먼저 통과**시키고(리뷰어가 새 테스트를 옛 커밋에 붙여 다시 확인),
나눈 뒤 같은 테스트가 그대로 통과하는지 봤다. 동작이 바뀐 것은 주거코치 저장 몰림 안내(사용자 결정) 하나다.

### 근무 저장 라우트 (B1 3-B · A3-040 — 5c56a6d · a9bca27 · 02244bd)
- `server/routes/schedules.ts` 410 → 176줄(POST 82). 라우트는 입구 → 읽기(`server/schedules/scheduleSaveReads.ts`·`scheduleDeleteReads.ts`) →
  판정 → 가산 재배분 → 캐시 계획 → 커밋 전 쓰기 수 → 쓰기(`scheduleWriteAssembly.ts`)를 조립만 한다. POST·DELETE 쓰기 수 식은 따로(A3-022).
- 나누기 전에 `schedules.mutationTrace.test.ts`(가짜 DB `scheduleRouteFakeDb.ts` — 트랜잭션 읽기를 순서대로 기록)로 POST 읽기 순서·조회 조건·
  쓰기 수(무작위 400, 공휴일 색인 불완전 400 포함)와 DELETE 결과·읽기·쓰기 수(무작위 300)를 지문으로 고정. saveRules 지문 그대로, integration 43 그대로.

### 주거코치 저장 몰림 안내 (사용자 결정 2026-11-18 — d32f308)
- **API 계약 변화**: `/api/house-coach-shifts` 락 경합 500 → 409 `schedule-busy`. `schedule-busy`를 공용 오류 상태 매핑(409)으로 옮겼다.
  근무 창·근무표 칸·연차 자동배치·끌기는 이미 공용 문구를 써서 '잠시 후 다시 시도'가 나온다(자동 재시도 없음).
- **동작 변화**: 근무표 가져오기가 오류 코드 대신 공용 문구를 보이고, 앞 묶음이 등록된 뒤 실패하면 등록 건수를 알리고 다시 누를 때 남은 칸만 보낸다.
- 가입 화면 길이 사전 검사는 하지 않는다(사용자 결정 — 변경 없음).

### 근무 창 (B1 3-C · A5-052 — 0207c05 · 0e9a66c · 2efca01)
- `ScheduleModal` 304 → 114줄 — 입력 `useScheduleForm`, 계산 미리보기 `useScheduleCalcPreview`, 삭제·8초 되돌리기 `useScheduleDelete`,
  자동 추천 `useWorkerSuggestion`. 특성 테스트 27건(`ScheduleModal.behaviour.test.tsx`).

### 근무표 화면 (B1 3-D · A5-051 · A7-039 — 82a306b · 4e90c6a · 6791f84)
- `UnifiedCalendar` 621 → 357줄 — 역할 판정 `useCalendarPermissions`, 창 열기·대상자 안내·시나리오 차단·범위 선택·이달 채우기·`?open=`
  `useCalendarActions`, 보는 달 `useCalendarMonth`, 떠 있는 창 `CalendarOverlays`. CalendarViews·CalendarBulkPanels·CalendarScenarioPanels는 묶음 props.
  600줄 래칫 예외 목록 `PENDING_SPLIT`이 비었다. 특성 테스트 44건(`UnifiedCalendar.behaviour/panels.test.tsx` — 화면 필터 3축·열린 창 Ctrl+Enter 포함).

### 주거코치 근무표·계정 관리 + 함수 길이 래칫 (B1 3-E · A1-043 — e20c6b9 · bd455c7 · 0a5d62c · a882bb9)
- `HouseCoachRosterPanel` 436 → 141줄(`coach/useHouseCoachRoster.ts`·`RosterGrid.tsx`·`RosterCellMenu.tsx`), `AccountList` 384 → 195줄
  (`account/{AddAccountForm,AccountFilters,PendingSignupList,ResetPasswordDialog}.tsx`). 특성 테스트 53건, 같은 상태 8가지의 DOM이 전후 같다.
- 함수 길이 경보는 lint가 경고 0이라 구조 테스트 래칫으로 — 함수 본문 100줄(`src/architecture/functionLengths.ts`·`longFunctions.ts`),
  오늘 넘는 77개는 줄 수를 적어 두고 **적힌 숫자와 같아야** 통과(늘면·새로 넘으면·줄었는데 숫자를 안 낮추면 실패). 모듈화 계획 3·4단계 진행 표를 재측정에 맞췄다.

## 2026-11-18 수정 로드맵 3순위 — 3-2 판정 공유 + 사용자 결정 반영

### 결정 반영 (사용자 결정 2026-11-18 — 639c116 · 879ccdf · 469f841 · ec446f0 · 03d3461 · 4f3bbbb)
- 로그인 만료·계정 사용 중지 안내(A4-012): api-client 판정표(`domain/access/sessionEnd.ts`) → `lib/session-end` → AppProviders 안내 10초에 한 번 →
  로그아웃 → `/login?session=expired|inactive`. 401은 토큰을 새로 받아 확인한 뒤에만(서버는 공개키·사용자 조회 실패에도 401). 같은 uid 재로그인
  뒤에는 새 사용자로 확인. **API 계약 변화**: 민감 경로(`checkRevoked`)의 Auth 비활성 401 → 403 `active-user-required`. 문구 3곳의 `invalid-token`이
  입력값 안내 → 다시 로그인 안내.
- iPhone 바깥 탭 닫기(A6-072): `useDismissable`이 터치를 늘 듣는다(옵션 `touch` 삭제). 지원인력 근무표 창 바탕은 click.
- `schedule-busy`는 수동 재시도(테스트 고정). 주거코치+사회복지사 겸직 없음 — 변경 없음.

### 판정 공유 — 서버 추출 (3904288 · 424270c)
- POST /api/schedules 항목 루프를 domain `scheduleWriteCheck.ts`(`checkScheduleWrite`·`checkScheduleWriteBatch`)로. 오류 코드·순서 그대로 —
  라우트 특성 테스트(표 47 + 무작위 400 지문)와 옛 루프 사본 무작위 4,000회 대조, integration 43 전후 같다.

### 판정 공유 — 근무 창·끌기·복사·가져오기 (6dea4b2 · 4fef42f · 84b9775 · a588cc2 · c04163a)
- `validateScheduleSave`·`useScheduleSave` — 근무 창·끌기가 서버와 같은 코드·문구(ScheduleModal 517 → 304줄). 짝을 먼저 판정·전송하고 짝 실패를
  말한다(A5-052·A5-020). 공백의 인력 축 예외는 `checkWorkerOverlap` 안, 일일 한도는 `findDailyLimitExcess` 하나(A5-003). 지난달 복사·패턴·CSV는
  쓰기 계약만 보낸다(A5-053). 쓰지 않게 된 `planPairSupportSave` 삭제.
- **동작 변화**: 여러 문제가 겹치면 서버 순서(겹침 → 일일 → 연간)의 첫 이유. 배정 불가 인력·비활성 대상자·한도 값 오류는 보내기 전에 막는다
  (시나리오 편집도 — 업무 결정 대기). 끌기 연간 문구 'Nh' → 'N시간 (남은 시간)'. 공백 근무는 계획·끌기에서 겹침·일일 한도로 빠지지 않는다.

### 판정 공유 — 계획기 (2e2588b · 661f65e · 6c15fd8 · 33fbae8)
- 일괄 작성·수정이 근무마다 `checkScheduleWrite`. 일괄 수정은 2인 표시를 싣고, 2인 지원 없는 서비스로 바꾸는 변경은 건너뛴다(A2-007).
- 바우처 제안은 2인 동시 지원 근무를 초과분 처리에서 빼고 남은 초과를 건수로 알린다(A2-006).
- 자동 생성·AI 조정의 일일 한도는 인력 축까지, 자동 생성·패턴의 연간 한도는 서버 판정(12/31 야간 해마다 귀속분, A2-005·B1-006). A2-003 재확인.

## 2026-11-17 수정 로드맵 3순위 — 3-1 규칙 단일화·헬퍼 (B1 2-A~2-E · B2 묶음 2)

다섯 부분을 차례로(domain → grab-bag → 서버 → 서비스 → UI) 고쳤다. 부분마다 **옛 코드에서 먼저 통과시킨 고정·동치·속성 테스트**를 쓰고
바꿨다(리뷰어가 새 테스트를 옛 소스에 붙여 다시 확인). 동작이 바뀌는 항목은 옛 코드에서 실패하는 회귀 테스트를 함께 넣었다.
⚠️ 중간 커밋 229cf1f·4b97549·6cb24cc는 구조 테스트 1건이 빨갛다(733c42e에서 해소) — `git bisect skip` 대상.

### domain 규칙 단일화 (599eae7 … 9bb0a3a · 6e1bda2)
- 돌봄코치 연간 한도 정본 `domain/schedule/careCoachLimit.ts`(기본값·귀속 연도·누계·저장 판정). 서버·근무 창·끌기 복사·지난달 복사가 같은 판정.
  **동작 변화(B1-006)**: 근무 창·끌기 복사는 연말 야간 근무를 해마다 귀속분만, 지난달 복사는 전년 12/31 야간의 1/1 이후 구간까지 센다.
- `ltcAmountOf`(장기요양 금액)·`computeActivityLimitParts`(`domain/client/activityLimit.ts`), 담당 필터 `getAssignableClients`·
  `getAssignableWorkers`·`filterSchedulesForUser`·`getClientsAssignedTo`, 화면 필터 술어 `matchesCalendarFilter`(A2-010·B1-003·A5-054·A5-007).
  **동작 변화(A5-020)**: 담당 목록이 없는 옛 대상자 문서는 배정할 인력이 없다(서버와 같다).
- 급여 가산은 근무 계산의 `getStatutoryPremiumSegments` 하나, 주거코치는 timeMath `nightMinutesOnSpan`. 가산 속성 테스트 상시(A2-039).
- 상수·헬퍼: `PERIOD_YEAR_MIN/MAX`(**동작 변화 B2-005**: 시나리오도 2020년부터), `MAX_NOTE_LENGTH`, `MINUTES_PER_DAY`, `MAX_WINDOWS_PER_DAY`,
  `COACH_DEFAULT_*`, `shared/rounding`, `fmtH` → `fmtMinutesAsHours`·`fmtHoursNumber`, 테스트 대리 함수 정리(B2-004·B2-008·B2-009).

### grab-bag 분리 (b6a5066 · b089f37 · d095a02)
- `scheduleMutation.ts`의 서버 전용 판정 → `server/schedules/scheduleRequestGuards.ts`·`scheduleTransaction.ts`, `server/security/rateLimit.ts`,
  `server/http/scheduleMutationErrorStatus.ts`. `workCalculation.ts`(498줄) → 계산 핵심 + `typeABonusAllocation.ts` + `dailyLimit.ts` +
  `workHoursDisplay.ts`(B1-004). 지문 테스트(`workCalculationGolden`·`scheduleMutationGolden`) 해시가 전후 같다.

### 서버 헬퍼 (f68007d … 74c9c9b · d212a2f · a7dac18)
- 캐시 무효화 계획 한 벌 `server/schedules/scheduleCacheBumps.ts`(저장·삭제·마이그레이션), 형제 재배분 `reallocateTypeASiblings`,
  주거코치 락 `collectDateLockIds`, 병합 쓰기 타입 `MergeSetWriter`, `ai.parseRoster` 감사 빌더, 비밀번호 길이 규칙 한 곳,
  요청 파서 `parseIdList`·`parsePeriodYear`·`parseOptionalMonth`·`parseIdArray`·`assertUniqueIds`(A3-040·A3-020·A3-056·A3-043).
- **POST 커밋 전 쓰기 수가 다른 달 형제를 센다**(A3-022) — 통합 테스트가 실제 쓰기 수와 대조. 일괄 비용 미러도 맞췄다.
- **API 계약 변화**(A3-024·A3-042): `/api/schedules` 락 경합 500 → 409 `schedule-busy`, 점검 중 503·본문 초과 413(예전 500),
  같은 id 두 번 → 400 `invalid-schedule-ids`(예전 200·감사 2건), DELETE 잘못된 id → `invalid-schedule-ids`(예전 `invalid-schedule-batch-size`).

### 서비스 계층 (ddfece2 … 534bc2a · 9ee6837)
- `services/api-client.ts` 한 길(`authedFetch`·`apiSend`·`apiJson`·`sendBatched`·`readErrorCode`)로 fetch 47곳. 구조 규칙 "services의 fetch는
  api-client에서만"(A4-012). **동작 변화(A4-011)**: JSON 아닌 오류 응답에서 24개 호출이 SyntaxError 대신 서비스 문구를 낸다.
- settings.service → client·worker-directory·user·account 4개(B1-002), Gemini 오류 문구 공용(A4-021), `in` 청크 `services/firestore-chunks.ts`(A4-019).
- 역방향 2건 해소: `registerLogoutCleanup`·`onSubscriptionError`를 루트 틀 `AppProviders`가 등록(A4-024·A4-006), 구조 테스트로 고정. 래칫 예외 0.

### UI 공용 (1a132b9 … 5b26591 · a5be10f · dbde950)
- `useDismissable`(이벤트 차이는 옵션)·`InfoTip`(HelpTip 통합)·`PanelBackdrop`·`ChipListInput`·`downloadTextFile`·`CsvImportSection`(파일 입력 ref)·
  `MonthNav`·`MonthlyReportHeader`·`SearchField`·`AuthShell`·`resolveHeaderIndexOrError`·`useClientEditorForm`·`WEEKDAY_LABELS`(A6-072·A6-074·
  A6-075·A6-076·A5-051·A5-060·B2-011). jscpd 13쌍 → 2쌍(남은 2쌍은 서버·서비스 — 읽기 예산 규칙 2로 일부러 둠).
- 문구: 대상자 담당자 안내 '위에서'(A6-079), 근무표 부제 '근무·할 일'(A6-080), 끌기 안내 휴대폰 문구 삭제·시나리오 예시 한글(A5-055).
  자정 분할 도움말 말풍선을 눌러도 체크가 바뀌지 않는다(리뷰). 작은 시각 통일(배경 커서·인증 화면 여백·CSV MIME).

## 2026-11-16 수정 로드맵 2순위 — 2-8 구조 1단계·기계적 정리·주석 정리 (B1 1-A~1-E · B2 묶음 1-A·1-B · B3 묶음 1)

동작 변화 없음(계정 생성 API의 단일 `role` 입력 호환 삭제 하나만 계약 변경). 분석(35a8ee4) 뒤 1·2순위 수정이 많아 모든 항목을 현재 트리에서 다시 쟀다.

### 구조 1단계 (1b48b8a · 0ed7cc8)
- 구조 테스트(`architecture-boundaries.test.ts`) 13 → 17개 규칙: 레이어 허용표 `LAYER_IMPORTS`(양성 — components는 lib·features·services·server 금지),
  레이어별 패키지 정책(domain·types·constants·utils는 패키지 0, firebase-admin은 server/firebase만), domain 디렉터리 층 `DOMAIN_LAYERS`(DAG ·
  domain 바로 아래 코드 파일 금지), features 슬라이스 방향표 `SLICE_DEPENDENCIES`(실제와 정확히 같아야 함), 상대·부수효과·동적 import까지 푼
  순환 검사, 경로 import는 src 안 실제 파일로만. 남은 역방향 2건(A4-024)은 래칫 예외. 규칙마다 일부러 만든 위반 19가지로 실패를 확인했다.
- domain 이동 4건: `domain/roster/`(자동 생성·AI 조정 6파일), `domain/availability/availability.ts`, `domain/service/voucherPricing.ts`,
  `domain/access/accountCsv.ts`. domain 양방향 6쌍 → 0.
- 상수·헬퍼 한 곳: `careCoachLimit`(240h)·`weeklyLimit`(52h)·`batchLimits`(200·30)·`documentId`·`server/http/requestParams`(parsePeriod 5벌·
  parseIdBatch 7벌), dateHelpers `weekKey`·`daysInMonth`(말일 계산 9곳), overlap `toTimeSlot`, timeMath `toMinutes`.
- FirestoreUsageCard → `features/settings`(settings → dashboard 해소). 모바일 하단 탭은 app-shell `buildBottomTabs`가 만들어 props로(utils/navigation 삭제).
- `document-paths.test.ts`: CLAUDE.md·module-index의 백틱 경로를 실제 파일과 대조.

### 기계적 정리 (d8495ec · ffc85bd · 3e24a1a · 9103c56 · 9e74717)
- 안 쓰는 재export 8이름, server/routes `runtime` 사본 37줄(선언 없던 team-config route.ts에만 추가) + '세그먼트 설정은 app/에만' 규칙.
- 호출 0 코드: daysBetween·isScheduleAdjusted·resetDerivedDocRebuildRequest·subscribeHolidays·WorkerAvailabilityWriteInput·SetupPage dynamic·
  AutoRosterOptions.now, overlap LTC 중복 분기. 파일 안에서만 쓰는 export 172개와 CJS module.exports 16이름 축소. `@testing-library/user-event` 제거.
- 달력 월 구독의 null(센터 전체) 분기 삭제 — 스코프는 `string[]`만(A4-013). 계정 생성은 `roles`만(B2-012). 테스트만 쓰던 함수 5개 삭제.
  시나리오의 닿지 않는 첫 800KB 검사·SMOKE_WRITE_MODE 가드 삭제(A3-045·A7-040).
- knip: 임시 설정 276 → 35(남은 것은 CJS `core.X` 오탐 32, MAX_WINDOWS_PER_DAY(묶음 2), sharp(A7-046), 의도된 별칭 1). 설정은 아직 커밋하지
  않았다(B2-010). 재현용 임시 `knip.json`:
  `{"entry":["scripts/*.{js,ts}","!scripts/*-core.js","!scripts/measurement-guard.js","tests/**/*.{ts,tsx,js}","vitest.emulator.config.ts","playwright*.config.js"],"project":["src/**/*.{ts,tsx}","scripts/**/*.{js,ts}","tests/**/*.{ts,tsx,js}","*.{js,ts}"]}`

### 주석 정리 (28ecb69 + 리뷰 지적 반영)
- 낡거나 틀린 주석 47파일: 근무 트랜잭션 쓰기 수 산식, 시나리오 읽기(staff는 본인 것), 무스코프는 admin만(coach는 빈 배열), 사라진 이름
  (BREAK_SERVICES·statusFor·utils/scheduleMutation·strict tool use·남은 과제 번호·헤더 내비·FAB·계정 탭). 위치를 잃은 주석은 옮기거나 지웠다.
  TS 프린터(removeComments) 출력이 47파일 모두 같다. 라우트 3개의 1행 경로 주석을 실제 경로로 고쳐 구조 테스트가 검사한다.
- CLAUDE.md: 레이어 표·구조 규칙·가용성 경로 갱신, 이미 해소된 `.js` 미러 문단과 남은 과제 삭제(A1-010).

## 2026-11-10 수정 로드맵 2순위 — 2-9 측정과 상한 (B4-002 · B4-003 · A7-014) + 겸직 현황

- `measure:read-budget`을 tsx(`scripts/measure-read-budget.ts` + `scripts/lib/readBudgetModel.ts`·`readBudgetMeasure.ts`)로 옮겼다. 읽기·쓰기·삭제
  평균일을 게이트하고 월초 피크일·스파이크를 낸다. 세션 항목을 1~6단계에 맞추고 빠져 있던 읽기(현황 단가표, 관리 개요, 저장 뒤
  지원인력 `/mine` 미스)를 넣었다(리뷰에서 발견). 목표 규모 평균일 읽기 ≈40,300(81%, 추정 — 경보선 위). 모델 갱신일을 출력한다.
- 측정 읽기 가드(`scripts/measurement-guard.js`): count()·디렉터리만 읽고 예상을 먼저 보이며, 문서 수신·2,500 초과는 `--yes`. 1회 ≈7,000~9,000 → ≈400.
- 일괄 예상 건수 식 `src/domain/schedule/bulkOperationCost.ts`(검증 조회 범위 판정을 서비스와 공유, 패널 조회 대비 ±20% 테스트). 화면 연결은 후속.
- 번들 예산: CI static job이 빌드 뒤 `npm run check:bundle-budget`(라우트별 First Load JS, 현재 + 10%).
- 겸직(주거코치+지원인력) 현황은 지원인력 본인 요약만(업무 결정). 불러오기 실패·현재 이름 반영도 처리(리뷰).
- 홈 바로 가기(사회복지사 '근무 추가'·'담당 대상자 근무표')는 담당 대상자를 받기 전에는 링크가 아니다 — 받기 전 주소에 `clients=`가 빠져
  근무표가 입력 창 대신 대상자 선택만 안내하던 경합(CI e2e 간헐 실패의 원인, Firestore 응답을 늦추면 매번 재현).

## 2026-11-10 수정 로드맵 2순위 — 2-7 업무 결정 반영 (A2-002 · B5-011 · B5-013)

결정은 `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §11.1.

- **A2-002 확장형 이월**: 확장형 차감을 대상자 입력 시간이 아니라 연도별 고정값(2026년 20h, `dayActivityExtendedDeduction.ts`)으로 하고,
  한도와 복지부 이월이 같은 `복지부 − 확장형`을 쓴다(이월이 매달 차감 시간만큼 부풀던 것). 혼합 재원은 복지부에서만, 0에서 멈춘다.
  대상자 상세·편집 라벨·용어·현황 도움말·연말 체크리스트를 새 규칙으로 고쳤다(리뷰에서 발견 — 상세 화면이 입력 시간을 차감으로 보였다).
- **B5-011 지원인력 요약**: worker는 `clients`를 읽지 못하고 `/api/clients/mine`의 `{id, name, services}`만 받는다. 읽기 전용 근무 창의
  자정 분할 가산 미리보기는 근무 문서의 저장값을 쓴다(리뷰에서 발견).
- **B5-013 할 일 공개 범위**: `visibleToWorkers`(기본 꺼짐) + 근무 창 '담당 지원인력에게도 보이기' 체크, worker는 켠 할 일만 읽는다.
  새 인덱스 `todos (clientId, visibleToWorkers, date)`.

## 2026-11-10 수정 로드맵 2순위 — 2-5 읽기 상한·캐시 입구

A3-004·A6-056·A6-084·A6-022·A6-052·A3-009.

- 현황 이월은 요청당 전체 재계산을 2달·순차로만 하고(증분 달도 요청 예산에 넣는다), 남은 달은 `pendingMonths`로 알린다. 달력은
  부분 결과를 쓰지 않고 이어 받으며, 받는 동안 현황은 이월을 뺀 기본 배정과 '불러오는 중'을, 패턴 적용은 적용을 막는다.
  요청 하나가 ≈6~8만 읽기를 쓰던 것이 ≈1.2만 이하가 된다.
- 인력·대상자 월 캐시는 같은 cacheId·같은 소스 버전 동시 요청을 한 번만 계산한다(singleFlight — 리뷰에서 버전을 키에 넣었다.
  안 그러면 이미 본 저장보다 옛 결과를 받을 수 있었다).
- by-clients 관리자 경로도 활성 대상자만 캐시로 넘긴다(`knownClientIds`).
- 관리 화면 읽기: 가입 승인 대기는 limit 4 + 4명 이상일 때만 집계, 관리 개요 대상자는 집계 2건, 계정 화면 대상자는 수정 창을 열
  때만, 관리자 홈 대상자는 `directories/clients` 1건(rules에서 관리자 읽기를 열었다 — 배포 전에는 원본 구독으로 폴백).

## 2026-11-10 수정 로드맵 2순위 — 2-6 보안 2순위 (+ A4-006)

- **rules 최소권한**(B5-003·B5-012·A3-021): `users`는 본인·admin만 읽는다. 제안된 부정 조건(`!roles.hasAny`)은 목록 쿼리를 막지 못한다는
  것을 에뮬레이터로 확인해 admin이 아닌 users 읽기를 닫았고, 인력 목록은 디렉터리 1건만(users 폴백은 admin 화면만). 지운 대상자와
  그 근무·할 일·패턴·신호는 admin만 읽는다 — 서버 경로(worker-summary·현황 이월 범위)도 함께(리뷰에서 발견). rules 테스트 45 → 56.
  B5-011(worker의 대상자 전 필드)·B5-013(worker의 할 일 메모)은 업무 결정이 필요해 현재 동작을 테스트로 고정만 했다.
- **서버**(B5-005·B5-006·B5-016·B5-017·B5-004·A4-006): 임시 비밀번호 계정은 비밀번호 변경 외 API가 403, 비밀번호 변경은 로그인 10분 이내,
  `/api/account/password`·`/api/admin/*`는 토큰 폐기 확인. 조회 id 검증(400)과 디렉터리 밖 인력은 캐시 문서를 만들지 않음(by-workers·
  worker-summary — 리뷰에서 worker-summary 발견). 오류 응답은 코드만, null 본문 400, 관리자 계정 생성의 아이디 중복은 409.
  rebuild 사용자별 1시간 5회, 대상자 검색 2글자·10분 60회, 주거코치 by-clients는 메모·대상자 이름 없는 축소본.
  대상자-월 캐시는 24시간 지난 항목을 지우고 로그아웃 때 그 사람 항목을 늘 지운다.

## 2026-11-09 수정 로드맵 2순위 — 2-4 막다른 화면

A6-004·A6-005·A3-003·A4-001·A6-009. 새 실시간 구독·인덱스·rules 변경 없음(주거코치 전용 홈의 1회 조회만 추가).

- 주거코치+지원인력 겸직 홈의 근무 구독을 본인 `workerId` 축으로 바꿨다(`readsOwnSchedulesOnly`). 전에는 rules 거부로 스켈레톤에서
  끝나지 않았다. 홈 구독이 실패해도 로딩을 풀고 새로고침 안내를 띄운다.
- 주거코치 전용 홈은 '대상자 배정 요청' 대신 오늘 내 주거코치 근무(어제 시작해 오늘 끝나는 근무 포함)를 1회 읽어 보인다.
- 현황 이월(`/api/reports/monthly-usage`)은 서버·달력이 `canEditScheduling` 하나로 판정해 주거코치·지원인력은 요청하지 않는다
  (403 토스트 없음). 이력이 없으면 이월이 부풀므로 그런 계정의 현황은 이월 없이 이번 달 배정만 계산하고 그렇게 안내한다
  (리뷰에서 발견 — 겸직 계정은 담당 대상자 한도를 읽어 1100h 같은 배정이 보였다).
- 사용자 문서 로드 실패·문서 없음은 `authError`로 드러나 앱 틀이 '다시 시도'·'로그아웃하고 다시 로그인'을 준다. `login()`이 문서를
  직접 읽어 같은 uid 재로그인 왕복을 없앴다.
- 휴대폰 따라 하기 창을 하단 탭 위로 옮겨 근무표 상단 줄·'가+'를 가리지 않게 했다.
- e2e 시드 계정 coach·coachworker·relogin과 e2e 7건, rules 1건을 추가했다.

## 2026-11-09 수정 로드맵 2순위 — 2-3 공휴일·실패 삼킴, 2-2 데이터 나머지

- **2-3**(A4-002·A6-006·B4-004): 공휴일 불러오기는 12개월 모두 성공할 때만 저장하고, 실패한 달을 알린다(키 오류로 12개월이
  모두 실패해도 "0건 성공"으로 끝나던 것). 서버 월별 조회는 외부 API `resultCode` 오류를 200 `[]` 대신 502로 돌려준다.
  공휴일 저장은 원본을 transaction에서 읽어 같은 값은 건너뛴다 — 같은 값 재동기화가 ≈34쓰기와 현황 이월 전체 재계산
  (≈18,000~25,000읽기)을 부르던 것이 쓰기 0이 됐다. 공휴일 화면은 "자동 가산" 대신 이미 저장된 근무의 가산은 바뀌지 않는다고
  알리고, 삭제는 확인을 묻고, 불러온 해로 목록을 옮긴다. 가산 재계산 절차는 `operations-scenarios.md` 시나리오 6.
- **2-2**(A2-003·A5-002·A2-001): 주거코치 연차 자동배치가 달 경계 주의 앞뒤 날까지 읽어 서버와 같은 주 52시간 판정을 하고,
  원래 근무 삭제와 연차 저장을 `POST /api/house-coach-shifts`의 `deleteIds`로 한 트랜잭션에 보낸다(저장이 거부되면 삭제만
  남던 것). 150건 넘는 일괄 저장은 중간 실패 때 저장된 건수를 알리고 재시도가 저장된 근무를 다시 보내지 않는다.
  CSV 동명이인은 그 행을 오류로 낸다.

## 2026-11-09 수정 로드맵 2순위 — 2-1 배포·운영 절차

A1-004·A1-005·A1-006·A1-007·A7-001. 다음 배포 전에 필요한 묶음이다.

- `release:verify`가 package.json에 없는 `migrate:type-a-bonus-cap`을 불러 늘 실패하던 단계와, `--yes`로 읽기 가드를 건너뛰던
  레거시 마이그레이션 dry-run 3종을 뺐다(12단계). 단계 목록은 `scripts/release-verify-core.js`로 분리하고
  `tests/scripts/releaseVerify.test.ts`가 npm 스크립트 존재·`--yes`·`migrate:*` 금지를 확인한다. 문서 4곳을 실제 단계로 맞췄다.
- runbook 배포 순서를 인덱스(Ready 확인) → 앱 → rules로 나누고 두 제약이 반대인 이유를 적었다. Preview와 Production이
  Firebase 프로젝트를 공유하는 동안 rules는 운영 승격 뒤에만 배포한다(리뷰에서 발견 — 스테이징 단계가 운영 rules를 먼저 바꾸고 있었다).
  단계별 예상 읽기와 "태평양 자정 직후 실행"을 넣었다.
- `measure:schedule-api`를 저장 경로(`readScopedSchedules`)와 같은 축·D±2일 창 count() 표본으로 다시 썼다. 저장 1건 단위로
  P95 ≤ 60, 최악(돌봄코치 연간 포함) ≤ 500, 고정 읽기 10(인증 users·점검 플래그 포함). 늘 통과하던 "대표 일 읽기" 판정은 없앴다.
- 데이터 초기화 화면에 Spark용 `npm run backup:export -- --yes` 안내(문서 `firestore-backup.md`의 설명이 사실이 됐다).

## 2026-11-03 종합 분석 수정 로드맵 1순위

`docs/종합분석-2026-10-28/C2-설계도.md` §4의 1순위 7묶음을 고쳤다. 묶음마다 커밋을 나눴고, 코드 수정은 전부
수정 없이 실패하는 회귀 테스트를 함께 넣었다. 새 구독·인덱스·rules 변경 없음. 운영자 확인 항목은
`docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §10.

- **1-1·1-7 문서**(A1-001·A1-002·A1-003): `구동흐름도.md` §2 ④ 삭제 경로 가산 재조회를 실제 코드([D−2, D+2]·workerId 축)로,
  §6을 월별 카운터 도장·포커스 재요청 없음·무신호 5분·30명 초과 폴백 없음으로 고쳤다. 공유 PC 캐시 기본값을 문서 4곳에서
  "기본 영속(IndexedDB)"으로 바로잡고 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE`·`NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT`을
  `.env.example`·runbook Environment Contract·CLAUDE.md에 넣었다(이월 sessionStorage 한계 포함).
- **1-2 계정 경계**(A3-001 Critical·A3-055·A3-005 일부): `canStaffManageWorkerAccount`(역할이 worker 하나뿐)를 두고
  비밀번호 재설정·소속·메모 편집·홈 '담당 지원인력' 카드가 함께 쓴다. worker를 겸한 admin·staff·coach는 staff가 다루지 못한다.
  재설정 뒤 `revokeRefreshTokens`. 두 라우트의 첫 단위 테스트.
- **1-3 돈**: 주거코치 휴게 0분이 급여에서 60분 공제되던 것(A6-001 — 근무 창·근무표 칸 지정·CSV 가져오기, `shiftFieldsFromPreset`),
  급여·자부담 화면이 옛 달 표·CSV를 새 달 이름으로 내놓던 것(A6-002 — `features/settings/hooks/useMonthlyReport.ts`로 묶고
  요청 번호로 마지막 응답만, 새 달 시급이 오기 전 CSV·총액 차단), 시니어 회차 편집값이 무시되던 것(A2-004 — `getSeniorSessionLimit`).
- **1-4 되돌리기 어려운 데이터**: 시나리오가 달 전환 때 다른 달로 저장되던 것(A5-001 — 편집 세션이 열 때의 연월을 들고,
  서버는 연월이 바뀐 갱신을 409 `scenario-month-mismatch`로 거부, 이미 옮겨진 시나리오는 내용이 이 달에 없으면 반영 차단),
  상시 가용성 해제가 '모든 요일 불가'로 저장되던 것(A6-003 — PUT `weekly: null` = 미설정, 바뀌었을 때만 저장, 전 요일 끔은 확인,
  목록에 '전 요일 불가' 표시, `clearWeeklyAvailability` → `unsetWeeklyAvailability`).
- **1-5 읽기·쓰기 비용**: 사회복지사 대상자 화면이 활성 지원인력 users ≈150건 대신 인력 디렉터리 1건을 구독(A6-008 —
  호출처가 없어진 `subscribeAssignableWorkers` 삭제). 무인증 가입에 하루 100건·승인 대기 30건 상한, 플랫폼 IP 헤더와
  IPv6 /64(`server/security/requestIp.ts`), 버킷 `expireAt`(A3-002 — 가입 경로 쓰기 ≈28,800 → ≈500/일).
- **1-6 의존성**(A0-001·A0-002): `next` 15.5.28, 운영 의존성 audit 15건(critical 2) → 6건(critical 0).

## 2026-10-28 에뮬레이터 e2e 대기 한도 8초 → 20초

CI 러너(CPU 2개)에서 `next dev` 첫 컴파일 때문에 e2e가 코드 변경 없이 번갈아 실패하던 것을 막았다.
`playwright.emulator.config.js`의 `expect.timeout`만 바꿨고 앱 코드는 그대로다. 경위는 `docs/errors.md` 2026-10-28.

## 2026-10-27 2인 동시 지원(예외)

불가피하게 같은 시간에 지원인력 2명이 한 대상자를 함께 지원하는 경우를 근무 창의 체크 하나로 허용했다.
설계·결정은 `docs/pair-support-plan-2026-10-27.md`. 새 읽기·rules·인덱스·마이그레이션 없음.

- **판정**: 대상자 축 겹침(`checkClientOverlap`)에만 예외 — 겹치는 두 근무가 **둘 다** `pairSupport` +
  둘 다 허용 서비스(활동지원·자부담·돌봄코치·일용근로, 서비스 능력표 `pairSupport` 칸)면 허용. 같은 순간
  3명째는 `pair-support-capacity-exceeded`(409). 인력 축은 그대로라 짝의 두 사람은 그 시간에 다른 대상자 불가.
  허용 서비스가 아닌데 표시가 오면 `invalid-pair-support`(400).
- **근무 창**: `2인 동시 지원 (예외)` 체크박스(허용 서비스에서만) + 경고 상자(2명분 차감·다른 대상자 불가·함께 지원할 근무).
  표시 없는 짝에는 표시를 함께 붙여 **한 요청(한 트랜잭션)**으로 저장한다(`ScheduleEditorApi.saveSchedules` 신설, 시나리오도 지원).
  체크 없이 겹치면 "두 명이 함께 지원해야 하는 경우에만 체크하세요"를 덧붙인다.
- **표시**: 근무 카드·일정 목록·표 보기에 주황 `2인`, 짝이 없어진 표시는 점선 `2인?`(필터 전 목록으로 판정 — 지원인력 본인 화면은 판정 안 함).
  엑셀식 인쇄 `(2인)`, CSV `2인지원` 열, 홈 오늘 근무 카드, 변경 이력 `(2인 동시 지원)`.
- **다른 경로**: 끌기 이동은 표시 유지(짝과 떨어졌다고 알림), 끌기 복사·지난달 복사는 표시 없이(1회성). 실행 취소·이달 삭제 되돌리기·
  시나리오 반영/복구·시나리오 스냅샷 정규화는 표시를 실어 보낸다. 시나리오 자연 키·지문에 표시를 넣었다(지문은 표시가 있을 때만 — 기존 baseline 불변).
  자동 생성·패턴 편차 학습에서 2인 근무를 뺀다.

## 2026-10-27 사용 설명서 · 따라 하기 연습 (`/help`)

고령 지원인력·사회복지사가 설명서를 보면서 **실제 배포 화면에서 바로 연습**할 수 있게 했다. 새 구독·조회·쓰기 없음.

- **설명서 화면** `/help`: 역할별 짧은 연습 카드(화면 둘러보기·근무표 읽기 / 지원인력: 내 근무 시간 / 주거코치: 근무 보기 /
  사회복지사·관리자: 근무 넣기·끌기 연습, 현황·인쇄, 관리 화면 둘러보기 / 관리자: 정산·시스템 둘러보기). 인쇄 가능.
  내용 정본은 `features/help/manualLessons.ts`.
- **따라 하기 창**(`PracticeCoach`, AppShell에 상주): "따라 하기 시작"을 누르면 그 화면으로 가고, 어느 화면으로 옮겨도
  구석에 단계·체크·"이 화면 열기" 단추가 떠 있다. 접기·좌우 위치 바꾸기·그만하기. 진행은 이 브라우저 localStorage에만 남긴다.
- **안전한 연습**: 근무를 바꾸는 연습은 전부 **시나리오(복사본)** 안에서만 하도록 썼다(노란 띠 확인 → 편집 종료 → 시나리오 삭제).
  보기 연습은 아무것도 바꾸지 않는다. 시나리오에서도 실제로 저장되는 할 일·‘실제로 적용’은 하지 말라고 적었다.
- 진입점: 데스크톱 왼쪽 메뉴 이름 카드 위 "사용 설명서 · 연습", 모바일 머리줄 책 단추, 첫 로그인 안내 마지막 장.

## 2026-10-21 화면 배치 개편 — 한 겹 메뉴·근무표 상단 목적별 정리·홈 바로 가기

기능이 어디 있는지 찾기 쉽고 클릭이 줄도록 배치를 바꿨다. 데이터 조회·저장 경로와 계산은 그대로다
(새로 거는 구독·조회 없음). 시안은 코드 전에 사용자와 확인했다.

- **한 겹 메뉴**: "운영 관리"를 누른 뒤 안쪽 메뉴를 또 고르던 구조를 없앴다. 왼쪽 메뉴에 홈·근무표 아래로
  사람(대상자·지원인력·계정·근무 불가·근태) / 근무 기준(반복 패턴·주거코치 근무표·공휴일) / 정산(급여·자부담·단가표) /
  시스템(관리 개요·데이터·변경 이력)을 바로 늘어놓는다. 관리 화면은 화면마다 주소가 있다(`/settings/{화면}` —
  뒤로 가기·즐겨찾기가 되고, 홈의 "승인하기"가 localStorage로 우회하던 것을 주소로 바꿨다). `/settings`·모르는
  화면·권한 밖 화면은 역할의 첫 화면 주소로 바뀐다(`resolveSettingsTab`). 글자 크기·로그아웃은 이름 카드 하나로 합쳤다.
- **이름 통일**: 통합 달력·달력 → 근무표, 운영 관리·설정 → 관리(모바일 탭), 가용성 → 근무 불가, 감사 → 변경 이력,
  패턴 → 반복 패턴, 계정 → 지원인력·계정, 개요 → 관리 개요.
- **근무표 상단**: "더보기" 12개를 목적별로 나눴다(데스크톱). `이달 채우기 ▾`(지난달 복사·반복 패턴·파일 가져오기 /
  바우처 조정 제안·자동 생성, 한 줄 설명 포함), 끌기 `옮기기|복사`와 `범위 선택`은 늘 보이는 토글, 인쇄는 누르면
  마지막 형식으로 바로(형식은 ▾), `⋯`에는 시나리오 비교·이달 근무 삭제만. 모바일은 종전처럼 한 줄 + "더보기".
- **필터 줄**: 왼쪽 "보는 대상"(대상자·지원인력·바우처·다른 팀 근무표), 오른쪽 "표시"(근무·할 일·주거코치, 색 서비스별|인력별,
  범례, 도움말). 팀은 별도 필터가 아니라 대상자 드롭다운 위의 "팀으로 한 번에" 단추다 — 여전히 대상자 선택만 바꾼다.
- **빈 달 안내**: 고른 대상자의 이달 근무가 비어 있으면 달력 위에 지난달에서 복사·패턴으로 채우기·자동 생성 버튼을
  낸다. 일부만 비었으면 먼저 대상자 선택을 빈 대상자로 좁힌다(이미 채운 대상자에 한 벌 더 들어가는 것 방지).
- **날짜 칸 `+`**: 마우스를 올리면 보이는 버튼으로 그 날 근무 추가 창을 바로 연다(칸 클릭은 종전 메뉴).
- **홈**: 검색을 머리줄로 올리고, 역할별 바로 가기 4개(사회복지사: 근무 추가·담당 대상자 근무표·근무 불가 등록·
  다른 팀 근무표 / 관리자: 가입 승인·대상자·급여·주거코치 근무표), 담당 대상자 카드에 [근무표] [현황]. 근무표는
  `?open=add|summary|worker-schedule`을 받아 해당 창을 연 채 시작하고 연 뒤 주소에서 지운다(`features/calendar/calendarLaunch.ts`).

## 2026-10-16 오늘 읽기량 카드를 홈에서 운영 관리 › 시스템 › 데이터로

관리자 홈에만 있던 "오늘 Firestore 읽기" 카드(Cloud Monitoring 기준, 무료 한도 50,000 대비)를
운영 관리 › 시스템 › 데이터 화면 맨 위로 옮기고 홈에서는 뺐다. 설정 기능에서 가져다 쓸 수 있게
카드를 `features/dashboard/components/`에서 `features/dashboard/FirestoreUsageCard.tsx`(공개 경로)로
옮겼다. 조회는 Monitoring API라 Firestore 읽기를 쓰지 않는다.

## 2026-10-16 지원인력 근무표 열람 — 달력의 대상자별 색 구분

열람 달력은 근무를 모두 같은 색으로 그려서 어느 대상자의 근무인지 구분할 수 없었다.
현황 응답(`/api/schedules/worker-summary`)의 대상자 행에 근무 id(`shiftIds`)를 실어,
달력이 근무를 대상자별 색으로 칠하고 범례(담당·팀 대상자는 이름, 나머지는 "다른 팀 대상자 A")를
단다. 근무 id는 `by-workers`가 이미 주는 값이라 새로 드러나는 정보는 없다. 현황은 이제 탭이
아니라 인력을 고를 때 한 번 받고, 현황 탭은 같은 결과를 재사용한다.

## 2026-10-16 현황 이월 캐시: 바뀐 대상자만 다시 계산 (읽기 감축 2단계 5.1)

- **조직 월 게이트에 대상자 맵**: `reportSources/schedules-{YYYY-MM}`이 `version`과 함께 `clients.{clientId}`·
  `trackedVersion`을 싣는다(`server/cache/scheduleMonthGate.ts`). 저장·삭제·마이그레이션 헬퍼가 같은 함수로
  올리고 쓰기 수는 그대로다. 대상자 없는 항목이 섞인 달은 맵을 올리지 않는다(읽는 쪽이 전체 재계산).
- **현황 이월 증분 재계산**: `monthlyUsage-{YYYY-MM}` 캐시가 계산 때의 맵(`gates`)을 저장하고, 미스 때 값이 달라진
  대상자만 `clientId in`으로 읽어 그 대상자 항목만 바꾼다(그 달 전체 ≈6,200건 → 대상자당 ≈62건).
  공휴일 변경·대상자를 모르는 변경·옛 캐시·40명 초과는 전체 재계산. 캐시의 `recompute`가 어느 쪽인지 남긴다.
  월별 사용량 캐시는 `server/cache/monthlyUsageCache.ts`로, 공용 저장소 함수는 `reportCacheStore.ts`로 분리했다.
- **보고서 캐시 공휴일**: 연도마다 `holidays` 범위(15~20건) 대신 `holidayIndex/{YYYY}` 1건(`complete`일 때만,
  아니면 종전 조회). 읽은 근무가 없는 달은 공휴일을 읽지 않는다.
- 하지 않은 것: `by-clients`·`/mine` 게이트 전환(1-1 뒤 이득이 작고 배포 직후 캐시가 한꺼번에 식는다),
  급여·자부담 증분(대상자로 분리되지 않는다). 계획 문서 5.1.

검증: 통합 테스트(대상자 이동·형제 재배분·전월 말일 야간·삭제마다 "증분 = 전체", 대상자 모르는 변경 → 전체),
단위(게이트 쓰기·비교, 병합 동일성, 증분 조회 범위, 공휴일 색인).

## 2026-10-16 급여·자부담 미스 범위 · 저장 공휴일 색인 · 운영 스크립트 가드

- **급여·자부담 캐시 미스**: 급여는 급여 대상 서비스만, 자부담은 자부담 근무 + 그 근무자들의 같은 범위
  근무만 읽는다(예전엔 그 달 전 서비스 ≈6,000건 + `clients` 전체). 대상자 이름은 자부담 대상자만 `getAll`.
  인덱스 `schedules (service, date)` 추가 — 아직 없으면 종전 조회로 폴백한다(결과 동일, 배포 순서 사고 없음).
  `tests/integration/reportCache.route.test.ts`가 "좁힌 조회 = 전체 조회" 요약을 고정한다.
- **저장 transaction 공휴일**: 날짜별 `holidays/{date}`(없는 문서도 과금, 단건 6·청크 ≈35) 대신 연 색인
  `holidayIndex/{YYYY}` 1~2건. `complete`가 없는 해만 날짜별 원본으로 폴백.
- **운영 스크립트**: `measure:schedule-api`가 올해 근무 전체(10월 ≈57,000건 — 1회로 한도 초과)를 받던 것을
  count() 집계 + 돌봄코치 `clientId`만으로. 마이그레이션·백필·백업은 예상 읽기를 세어 보여주고 `--yes`가
  있어야 진행(`confirmEstimatedReads`, 백업은 같은 방식). `release:verify`의 마이그레이션 dry-run은 `--yes`로 호출.

검증: 통합 테스트(급여·자부담 동일성 2, 공휴일 색인 2) · 에뮬레이터에서 측정 스크립트 수치와 가드 동작 확인.

## 2026-10-16 검증 조회 범위 · 사회복지사 홈 · 지원인력 달력

- **패턴 적용**: 축을 센터 전체 활성 패턴이 아니라 **적용할 수 있는 패턴**(고른 대상자의 패턴)에서 만든다.
  대상자 몇 명만 골라도 두 축이 센터를 덮어 월을 두 번(≈12,000건) 읽던 원인이다.
- **넓은 축은 범위 1회로**: 대상자 축이 활성 대상자의 40% 이상이면(`prefersWholeRange`) 두 축 대신
  날짜 범위 1회로 읽는다(같은 근무 이중 과금 방지). 패턴 적용·지난달 복사가 `totalClients`를 넘긴다.
- **일괄 작성·수정**: 손대는 근무의 대상자·근무자 축만 읽는다(예전엔 축 없이 그 날짜들의 센터 전체).
  작성 화면은 대상자를 고르기 전에는 읽지 않고, 사회복지사는 지원인력을 바꿔도 다시 읽지 않는다.
- **사회복지사 홈(오늘~7일)**: 원본 8일치 구독(≈240건) 대신 달력과 같은 대상자-월 캐시
  (`subscribeClientRangeSchedules`) — 홈 ↔ 달력 이동은 요청 0.
- **지원인력 달력(`/mine`)**: `focus` 재요청을 빼고 `visibilitychange`만, 10분 안이면 탭 메모리 캐시.
  같은 달 재구독(진입 때 스코프 키 변경으로 2회 받던 것)도 캐시로 처리한다.

검증: lint · tsc · vitest 1260 · build · 에뮬레이터 e2e 10 로컬 통과.

## 2026-10-16 달력: 바뀐 대상자-월만 받기 (신호 월별 카운터 + 브라우저 캐시)

달력이 고른 대상자의 월 근무를 **창 포커스·탭 복귀(2회)·신호 1건마다 전원** 다시 받고, 받은 결과를
브라우저에 남기지 않았다(사회복지사 15명 기준 1회 76건). 신호는 이미 "어느 대상자가 바뀌었는지"를
알려주는데 받는 쪽이 그것을 쓰지 않았다.

- **신호에 월을 싣는다.** `scheduleVersions/{clientId}`에 `months.{YYYY-MM}`(근무 시작일의 월)과
  `trackedVersion`을 같은 `set(merge)`로 올린다 — 쓰기 횟수·rules는 그대로.
- **도장 비교.** 보고 있는 달의 전월·당월·익월 카운터 + `version − trackedVersion`(월 모름)을 묶어,
  들고 있는 결과의 도장과 다른 대상자만 `/api/schedules/by-clients`로 받는다. 다른 달 저장·창 전환·
  탭 복귀·새로고침은 요청 0. 요청 직전 도장을 기록하므로 최악이어도 한 번 더 받을 뿐 낡지 않는다.
- **브라우저 캐시.** 대상자-월 결과를 메모리 + IndexedDB에 둔다(키에 uid, 24시간, 300건, 영속 캐시를 끈
  배포는 메모리만, 공유 PC 정책이면 로그아웃 때 삭제). 권한 밖이 된 대상자는 응답 기준으로 지운다.
- **30명 분할.** 서버 상한(30)씩 나눠 보낸다. 원본 폴백은 30명 이하일 때만 — 관리자 전체 선택(100명)이
  원본 월 구독(≈6,500건)으로 떨어지던 경로가 없어졌다.
- 모든 대상자가 모이기 전에는 그리지 않는다(일부만 보이면 근무가 없는 것처럼 보인다).
- 주거코치(신호 없음)는 진입 때 받고, 화면 복귀 때 5분이 지났으면 다시 받는다.
- 구독은 `services/client-month-schedules.service.ts`로 옮기고 `schedule.service.ts`가 다시 내보낸다.

검증: 단위 테스트(도장 7·구독 10), 통합 테스트(월별 카운터 — 이동·삭제 포함), IndexedDB는 실제
Chromium에서 재방문·사용자 분리·만료·상한·로그아웃 삭제 확인, 에뮬레이터 rules 44 · integration 23 · e2e 10.

## 2026-10-16 마이그레이션 캐시 무효화를 세 축 + 신호로

5차(대상자·근무자 축 캐시, 달력 신호)가 생긴 뒤에도 마이그레이션 헬퍼 `bumpScheduleMonthVersions`는
조직 단위 `reportSources/schedules-{월}`만 올렸다. 그래서 `migrate:recalc-surcharge-break`·
`migrate:midnight-split`가 근무의 가산을 고쳐도 **달력(`by-clients`)과 지원인력 달력(`/mine`)은
그 대상자·근무자가 다시 저장될 때까지 옛 값을 보여줬다.** `migrate:day-activity-extended`는 서비스명을
바꾸면서 아무 캐시도 올리지 않았고, `backfill:client-names`는 게이트는 올렸지만 신호를 올리지 않았다.

- `bumpScheduleCacheSources(db, 고친 근무, now)`로 교체 — 저장 경로의 키 함수를 그대로 불러
  조직·대상자·근무자 게이트와 `scheduleVersions` 신호를 함께 올린다(배치 400건씩).
- 네 스크립트 모두 이 헬퍼를 쓴다. 개명 백필은 `clientNames-all`을 추가 소스로 넘긴다.
- `tests/scripts/migrationRunner.test.ts`가 키 모양·배치 상한을 고정한다. 에뮬레이터에서
  실제 마이그레이션을 돌려 세 게이트와 신호가 오르는 것도 확인했다.

## 2026-10-15 읽기 한도 재초과 — 대응 계획 · 관리자 홈 "오늘 읽기량" 카드

한도(읽기 50,000/일)를 다시 넘어 원인 후보를 전수 조사했다(`docs/firestore-read-reduction-plan-2026-10-15.md`).
5차 모델이 세지 않는 경로 — 포커스·신호마다 선택 대상자 전원을 다시 받는 재요청 증폭, 30명 초과 폴백·
패턴 적용·조직 단위 리포트 미스 같은 1회 6,000~12,000건 조회 — 가 후보다.

계측의 첫 조각으로 관리자 홈에 **"오늘 Firestore 읽기" 카드**를 붙였다.
- 출처는 콘솔 사용량 탭과 같은 **Cloud Monitoring**이다(`server/monitoring/firestoreUsage.ts`).
  Firestore를 읽어서 세면 그 자체가 읽기라서다. 인증용 users 문서 1건만 읽는다.
- 한도의 하루는 **태평양 자정**(한국 16:00, 서머타임 해제 기간 17:00)에 바뀐다. 서머타임이 바뀌는
  23·25시간짜리 날도 `domain/shared/firestoreQuota.ts`의 `quotaDayStart`가 맞게 잡는다.
- 1분 정렬 점을 받아 서버가 한도 하루 시작 기준 1시간 칸으로 묶는다 — 몇 분 사이에 튄 것인지,
  업무 시간 내내 오른 것인지가 보인다.
- 지표 이름은 현행(`document/read_ops_count`)을 먼저, 없으면 예전 이름(`document/read_count`)을 쓴다.
  둘을 합치지 않는다.
- 진입 1회와 새로고침 버튼으로만 받는다. 포커스 재요청은 이번 조사의 주범이라 넣지 않았다.
- 권한·API 미사용·결제 필요는 안내 문구로, 에뮬레이터(자격증명 없음)는 카드 숨김으로 처리한다.
  제공자 오류 원문은 노출하지 않는다.

## 2026-10-16 지원인력 근무표 열람 — 대상자별 현황

다른 팀 지원인력 열람 창은 날짜·시각·서비스만 보여줘서, 그 인력이 대상자별로 바우처마다
몇 시간(장기요양은 금액) 일하는지 알 수 없었다. 창에 "대상자별 현황" 탭을 더했다.

- `GET /api/schedules/worker-summary` — by-workers와 같은 `workerMonth` 캐시에 그 달 대상자
  문서만 더 읽어 대상자 → 서비스별 실근무·가산·건수·장기요양 금액을 낸다. 요양급여 근무가
  있을 때만 그 해 단가와 그 달 공휴일을 읽는다. 탭을 열 때만 부른다.
- **대상자 범위는 그대로다.** 담당 ∪ 팀 대상자만 이름으로, 나머지는 이름·id·등급 없이
  "다른 팀 대상자 A"로 낸다. 금액에 등급이 필요해서 금액까지 서버가 계산한다.
- 요양 금액 계산은 `ltcScheduleAmount`로 뽑아 바우처 현황(`computeVouchers`)과 공유한다.

## 2026-10-16 시나리오 반영 — 작성 뒤 바뀐 근무는 확인 후 삭제

시나리오를 만든 뒤 실제 근무가 바뀌면 "원본 범위를 확인할 수 없거나 … 새 시나리오를
만들어" 문구로 반영이 막혔다. 실사용에서 두 가지가 문제였다.

- **오탐**: 판정이 `updatedAt` 비교라, 같은 인력의 다른 근무를 저장해 서버가 가산을
  재배분하며 `bonusHours`·`updatedAt`만 고친 근무도 "변경됨"이 됐다. 복제 당시
  `updatedAt`이 없던 예전 문서는 `""` ↔ `undefined` 불일치로 항상 막혔다.
  → baseline에 사람이 바꾸는 내용만의 지문(`fingerprint`)을 함께 기록하고 그것으로 판정한다.
  지문이 없는 예전 시나리오는 `updatedAt`으로 판정하되 빈 값을 맞춰 비교한다.
- **막다른 길**: 정말 바뀐 근무가 있으면 새로 만드는 수밖에 없었다.
  → 확인이 필요한 삭제를 모달에 목록(작성 후 추가·작성 후 수정·원본 기록 없음)으로 보이고,
  체크하면 시나리오대로 반영한다. 확인은 목록 서명에 묶여 실시간으로 목록이 바뀌면 풀린다.

## 2026-10-01 Gemini 무료 등급 AI 전환

근무표 자연어 조정과 근무 불가 문장 해석을 `GEMINI_API_KEY` 서버 환경 변수와
`gemini-3.5-flash-lite`로 전환했다. SDK 없이 REST 구조화 JSON을 호출하고, 기존 도메인
검증을 통과한 결과만 사람이 검토할 시나리오로 만든다. 키가 없으면 호출 한도 문서를
읽거나 쓰지 않으며, 제공자 한도 초과 시 재시도나 다른 모델로의 자동 전환을 하지 않는다.
키·제공자 오류 원문을 노출하지 않고, 무료 등급 입력의 제품 개선 사용을 화면에 안내한다.
무료 이용 여부와 실제 할당량은 Google 프로젝트의 결제 등급·설정에 따른다.

## 2026-09 통합 브랜치

`master`에서 갈라진 10개 독립 수정 브랜치를 하나로 통합했다. 근무 저장의 형제 가산 재배분과
월말 자정 근무 캐시, 가용성 달 이동 경합, 초기화 누락, 담당·팀 대상자 접근 범위, 서비스
규칙 표, 미배정 근무 가산, 일괄 작업의 일일 한도 경고, 대상자 개명 표시, 운영 마이그레이션
TypeScript화를 함께 적용했다.

- 이월 초기값은 설정한 연도에만 사용하며 이후 연도는 1월부터 실제 잔여를 누적한다.
  새 초기값을 저장할 때 시작 연도를 요구하고 연도 없는 기존 문서는 유지한다.
- 미배정 근무는 근무자별 가산 캡에 넣지 않는다. 두 가산 마이그레이션도 배분 맵에 없는
  미배정 근무의 자체 가산을 유지한다.
- 자부담 명세서는 현재 대상자 이름으로 계산하고 개명 시 캐시를 무효화한다.
  `backfill:client-names`는 과거 근무·할일·패턴의 이름을 재시작 가능한 방식으로 정리한다.

## 홈 달력 링크 · 메모 삭제 · 설정 목록 페이지 (claude/home-calendar-memo-settings-4pi8qh)

실사용에서 나온 세 가지. 셋 다 화면 문구·조작 이야기처럼 보이지만, 두 번째는 파생 요약
문서의 병합 규칙 버그였다.

- **홈 헤더 링크를 "달력 열기"로** — `sm` 이상에서만 붙던 `통합` 접두어를 지웠다
  (`DashboardView.tsx`). 좁은 화면에서 이미 "달력 열기"였으니 넓은 화면에서만 이름이
  달라지던 셈이다. 사이드바 메뉴 라벨(`통합 달력`)은 그대로 뒀다 — 거기서는 달력·할일·
  주거코치 근무를 한 화면에 겹쳐 본다는 뜻이 여전히 유효하다.
- **담당 지원인력 메모 삭제** — 사회복지사가 홈에서 저장한 메모를 지울 수 없었다.
  ⚠️ 원인은 화면이 아니라 **`directories/workers` 증분 갱신**이었다. `set(..., { merge: true })`는
  맵 필드를 **깊게 병합**하므로, 항목에서 `memo` 키를 빼는 것만으로는 요약의 옛 값이
  지워지지 않는다. 원본 `users.memo`는 빈 문자열로 잘 저장됐는데도 홈 카드는 요약을 읽으니
  옛 메모가 그대로 떴다(= "지워지지 않는다"). 선택 필드의 "없음"을 `FieldValue.delete()`로
  **명시**하는 `directoryEntryMergePayload`(`server/directory/entryMerge.ts`)를 만들어
  `queueWorkerDirectoryUpdate`가 거치게 했다. 같은 버그가 있던
  `queueClientDirectoryUpdate`의 `team`도 함께 고쳤다 — 팀을 비워도 검색 요약에 옛 팀이
  남던 상태였다. 지워야 할 선택 필드 목록은 항목 인터페이스 옆
  (`WORKER_DIRECTORY_OPTIONAL_FIELDS`·`CLIENT_DIRECTORY_OPTIONAL_FIELDS`)에 둬서 필드를
  늘릴 때 같이 보이게 했다.
  그 위에 조작을 보이게 했다: 홈 편집 모달에 **🗑 메모 삭제**(확인 후 `memo`만 부분 갱신 —
  소속 입력을 건드리지 않는다), 관리자 계정 편집 모달에는 입력을 비우는 **🗑 메모 지우기**
  (그 모달은 저장이 한 번에 일어나므로 로컬 초기화만 한다).
- **설정 대상자·계정 목록을 "더 보기"에서 페이지로** — 20건씩 누적하던 목록이라 100명
  뒤를 보려면 다섯 번 누르고 그만큼 스크롤해야 했고, 지금 몇 번째인지도 알 수 없었다.
  순수 계산은 `domain/shared/pagination.ts`(`pageCountOf`·`clampPage`·`pageItems`·
  `pageTokens`), 렌더는 `components/ui/Pagination.tsx`로 나눴다. 버튼은 44px 이상이고
  현재 위치를 "3 / 7 페이지"로 말해준다. 페이지가 1개면 아무것도 그리지 않는다.
  ⚠️ `clampPage`가 있는 이유: 마지막 페이지에서 검색·삭제로 항목이 줄면 빈 화면이 남는다.
- **계정 검색에 초성** — 앞 브랜치가 초성 검색을 다섯 군데에 붙였는데 설정 **계정** 목록만
  빠져 있었다(`name + loginId` 부분일치). 이름은 `matchesNameQuery`(부분일치+초성),
  아이디는 초성 개념이 없으니 그대로 부분일치로 본다.

검증: lint · tsc · vitest **108 files / 898 tests**(신규 11건: `pagination` 7 ·
디렉터리 병합 삭제 4) · build · smoke:http · diff check 로컬 통과.
에뮬레이터 테스트와 `measure:read-budget`는 이 브랜치에서 돌리지 못했다(전자는 Java 21,
후자는 실 Firebase 자격증명 필요).

## 모바일 달력 다듬기 · 홈 카드 반올림 (claude/mobile-calendar-polish-17092)

앞 브랜치(초성 검색·모바일 간소화)가 병합된 뒤 실사용 중 나온 네 가지 다듬기.

- **월/목록 토글을 버튼 하나로** — 모바일에서 두 버튼(월·목록)이 따로 있던 걸 하나로 접었다.
  라벨은 **지금 화면이 아니라 누르면 바뀔 화면**을 보여준다(월 화면이면 버튼은 "목록").
  `CalendarViewSwitch`가 모바일 전용 단일 버튼(`md:hidden`)과 데스크톱 3버튼 그룹
  (`hidden md:flex`)을 함께 렌더하고 CSS로 화면 폭에 따라 하나만 보인다 — `표`는
  애초에 모바일 토글에 없다(관리 전용 + 130행×31열은 휴대폰에서 못 읽는다).
  ⚠️ **모바일 기본 뷰를 월로 바꿨다** — `useCalendarPreferences.ts`의
  `window.matchMedia("(max-width: 767px)")` 분기를 지웠다. `isWorkerOnly` 기본값(목록)은
  그대로 뒀다 — 지원인력은 본인 근무만 보는 화면이라 격자보다 목록이 낫다는 이유가
  화면 폭과 무관해서다.
- **필터 순서를 대상자·지원인력·바우처·팀으로** — 팀을 필터 패널로 옮긴 지난 브랜치에서
  팀이 맨 앞에 있었다. `CalendarFilterBar.tsx`에서 JSX 순서만 바꿨다(로직 불변).
- **홈 담당 대상자 카드 시간 반올림** — `clientStats.todayHours`가 여러 근무의
  `hours + bonusHours` 합계라 `0.1 + 0.2 = 0.30000000000000004` 같은 부동소수점 자리가
  그대로 카드에 노출됐다. `workCalculation.ts`의 비공개 `roundHoursToOneDecimal`을
  export해 `ClientCard`(`cards.tsx`)에서 표시 직전에만 적용했다 — 저장값·다른 계산 경로는
  손대지 않았다(표시 전용 반올림, `getCalendarDisplayHours`류와 같은 패턴).
- **"대상자 선택하기" 버튼이 모바일에서 죽어 있던 버그** — 버튼은 `clientFilterOpenSignal`을
  올려 `MultiSelectFilter`의 내부 `open` 상태만 열었는데, 그 드롭다운을 담은
  `CalendarFilterBar`의 모바일 접힘 패널(`mobileOpen`, 로컬 상태였다)은 안 열려서
  드롭다운이 통째로 `hidden` 밑에 숨어 있었다. `mobileOpen`을 `CalendarFilterBar` 로컬
  상태에서 `useCalendarFilters` 훅으로 끌어올리고, `clientFilterOpenSignal`이 오르면
  같이 열리게 이펙트를 달았다. 같은 상태를 `AssignedClientFilterBar`("내 담당" 칩 줄,
  평소엔 모바일에서 숨김)에도 넘겨 버튼을 누르면 담당 대상자가 클릭 가능한 칩으로
  먼저 보이고, 동시에 대상자 검색 드롭다운도 열리게 했다.

검증: lint · tsc · vitest **106 files / 887 tests**(신규 16건: `CalendarViewSwitch` 4 ·
`useCalendarFilters` 4 · `ClientCard` 반올림 3 · 팀 순서 회귀 없음 확인) · build · smoke:http ·
diff check, 에뮬레이터 rules 44 · integration 19 · e2e 10 전부 로컬 통과. Playwright로 390×844
실렌더 확인 — 기본 월 뷰, 토글 라벨 스왑, 필터 순서, CTA 클릭 시 검색창+담당 대상자 칩 동시
노출, 스태프 홈 카드 "오늘 0.3h" 표시까지.

## 초성 검색 · 모바일 간소화 (claude/initial-search-mobile-ui-dsqhjd)

두 갈래다. **초성 검색**은 이미 있던 규칙을 안 쓰던 화면에 마저 붙인 것이고,
**모바일 간소화**는 "휴대폰은 근무 일정을 읽는 화면"이라는 방침을 화면에 반영한 것이다.

### 초성 검색

`matchesNameQuery`(부분일치 + 초성, `domain/shared/nameSearch.ts`)는 담당자 선택기 한 곳에서만
쓰이고 있었다. 나머지는 전부 `name.toLowerCase().includes(q)`였다 — 이름이 대개 세 글자라
"김"으로 시작하는 수십 명이 그대로 남는 검색이다. 다섯 군데를 같은 헬퍼로 통일했다:
홈 대상자 검색(`ClientSearchBox`) · 달력 필터 4종(`MultiSelectFilter`) · 주거코치의 서버 검색
(`clientDirectory.searchClientDirectory`) · 설정 대상자 목록 · 계정 편집의 담당 대상자 배정.

- 서버(`clientDirectory`)까지 바꾼 이유: `MultiSelectFilter`가 `onSearch`를 받으면 목록을
  서버에서 받아오므로 로컬 필터를 안 탄다. 서버가 초성을 모르면 **주거코치만** 초성이 안 된다.
- ⚠️ `matchesNameQuery`는 빈 검색어를 전부 통과시킨다. `searchClientDirectory`의
  `needle.length === 0 → []` 가드를 그대로 남겼다 — 없애면 검색 API가 센터 전 대상자를 뱉는다.
- `MultiSelectFilter`에 `searchLabel`을 추가해 **접근성 이름과 안내 문구를 분리**했다.
  예전엔 `aria-label={placeholder}`라 문구를 바꾸면 스크린리더가 부르는 이름과 e2e
  로케이터가 함께 깨졌다.

### 모바일 간소화

모바일 달력은 상단 크롬이 300~400px(844px 화면의 절반 가까이)였다. 명령 툴바가 3줄로
접히고 그 아래 필터 토글·내 담당 칩·팀 칩·범례가 각각 한 줄씩 쌓였다. 지금은 **162px**이고
일정 영역이 618px(73%)이다.

- **명령 줄 한 줄** — 모바일은 `연월 · 보기 방식 · 더보기`만. 근무 추가·현황·오늘·실행 취소는
  `더보기` 안으로 내렸고, 우하단 FAB(`MobileAddScheduleFab`)은 지웠다(근무 추가가 세 군데에
  있었다). 데스크톱은 종전 그대로다.
- ⚠️ **가로 스크롤은 "더보기"를 뺀 안쪽 묶음에만** 건다. `overflow-x`를 걸면 CSS 규칙상
  `overflow-y`가 `visible`에서 `auto`로 계산돼 드롭다운 메뉴가 71px 줄 안에 잘린다.
  연월 묶음은 `sticky left-0`이라 글씨를 키워 줄이 넘쳐도 "지금 몇 월인지"는 안 사라진다.
- **팀 필터를 필터 패널로** — 상시 노출 칩 줄(`TeamFilterBar`)을 지우고 `MultiSelectFilter`로
  옮겼다(전 화면 크기 공통). ⚠️ 팀은 **4번째 필터 축이 아니라 대상자 선택기**다 — 고르면
  `filterClients`를 채우고 체크 상태는 현재 대상자 선택에서 파생한다
  (`clientIdsForTeams`/`fullySelectedTeamNames`). 축을 늘렸다면 인쇄·CSV·이달 삭제·시나리오
  복제·지난달 복사 다섯 소비처를 함께 고쳐야 했다.
- **모바일에서 감춘 것**: 내 담당 칩 줄(대상자 필터의 "담당 대상자 전체 선택"이 같은 일을 한다) ·
  드래그 안내 · 표(matrix) 뷰(130행 × 31열) · 일괄 작업 전부(패턴·지난달 복사·자동 생성·
  바우처 제안·복사/범위 선택·가져오기·시나리오·이달 삭제). 인쇄·엑셀 저장은 남겼다.
  범례는 **저장값이 없을 때만** 모바일 기본 접힘이다 — 한 번 토글하면 그 선택을 따른다.
- **홈**: 날짜를 `"9월 1일(화)"`로, 링크를 `"달력 열기"`로 줄였다(글씨 크기 "아주 크게"=125%에서
  잘렸다). 통계 카드 4종과 담당 지원인력 그리드는 모바일에서 감추고, 잃는 정보는
  `NextShiftHero`의 `오늘 근무 N건 · Nh` 한 줄로 접었다.

### 곁다리로 고친 것 — 모바일 세로 64px 유령 스크롤

달력에서 스크롤하면 명령 줄이 sticky 앱셸 헤더 뒤로 숨었다. `main`이 `min-h-screen`인데
그 위의 모바일 헤더(`h-16`)가 흐름에 남아 있어 페이지가 정확히 64px 넘쳤다(측정: `scrollHeight`
908 vs `innerHeight` 844). `main`을 `min-h-[calc(100dvh-4rem)]`으로, 달력 작업영역을
`h-[calc(100dvh-8rem-env(safe-area-inset-bottom))]`으로 맞춰 0으로 만들었다. 이 방침 이전부터
있던 버그다.

### 손대지 않은 것

**장기요양 방문요양 일요일 가산**은 이미 1.3이다 — `workCalculation.ts:82`가 요양급여 금액
×1.3(공휴일 1.5), `:145`가 근로시간 가산 +0.3(=1.3배). 저장소 전체에 `1.2`는 없고
`git log -S"1.2"`도 비어 있다. 나머지 장기요양 규칙은 다음 브랜치에서 받는다.

검증: lint · tsc · vitest **103 files / 876 tests** · build · smoke:http · diff check,
에뮬레이터 3종(rules **44** · integration **19** · e2e **10** — 모바일 상단 높이·유령 스크롤
회귀 테스트 1건 추가) 전부 로컬 통과.

## 근무표 자동 생성 1~6단계 (claude/schedule-ai-automation-plan-6a8muo)

"버튼 하나로 근무표"를 만들려면 먼저 없는 데이터를 채워야 했다. 저장소를 조사해 보니 자동
배치 엔진은 이미 넷 있었고(`buildPatternBudgetPlan`·`buildVoucherFillPlan`·
`buildCoachBackfillPlan`·`suggestWorkers`), 빠진 축은 **가용성** 하나였다. 지원인력의 개인
사정은 `users.memo`에 자유 문장으로만 있어 배정 로직이 읽지 못했고, 대상자 쪽은 아예 없어
잔여 채우기가 과거 조정 이력에만 의존했다 — 이력이 없는 신규 대상자는 한 건도 못 채웠다.

이번 단계는 **데이터만** 만든다. 배정 엔진은 3단계다. 근무 저장 경로(이 저장소에서 가장
복잡한 경로)는 건드리지 않았다.

- **`workerAvailability` 컬렉션 신설** — `{YYYY-MM}`(월 근무 불가)와 `weekly`(상시 요일)
  **2문서뿐**이다. 인력마다 문서를 나누지 않은 것은 읽기 예산 때문이다(규칙 3: 전원이
  똑같이 읽는 데이터는 문서 1건으로 접는다). ⚠️ 대신 한 문서를 여럿이 함께 쓰므로 쓰기는
  `merge: true`가 아니라 **`mergeFields`로 `byWorker.{uid}` 경로만** 교체한다 — `merge: true`는
  맵을 깊게 병합해서, 상시 가용성에서 사용자가 지운 요일이 되살아난다.
- **대상자 `availableWindows`·`defaultSessionHours`** — 이용 가능 시간대(요일별 여러 구간,
  서비스 구분 없음)와 1회 이용시간. 1회 이용시간은 패턴·이력에서 중앙값으로 유추하고
  (`sessionLength.ts`), 유추가 안 되는 신규 대상자만 직접 입력한다.
- ⚠️ **"미설정"과 "불가"를 가르는 규칙**(`domain/schedule/availability.ts`)이 이번 변경의
  핵심이다. 필드 자체가 없으면 **제약 없음**, 필드가 있는데 그 요일 키가 없으면 **그 요일 불가**다.
  기존 문서 전원에 이 필드가 없으므로 undefined를 "불가"로 읽으면 배포 즉시 전원이 배정
  불가가 된다. 대상자 편집에서 요일을 전부 끄면 빈 객체가 아니라 키 삭제로 보낸다.
- **자정 넘김은 두 날짜 모두 판정한다** — `splitAtMidnight`로 쪼갠 조각이 각자 자기 날짜의
  구간·불가 블록에 걸린다. 시작일만 보면 익일 새벽이 상대의 불가 시간대에 겹쳐도 통과했다
  (2026-08-09 자정 분할 가산 사고와 같은 계열).
- **rules**: `workerAvailability` 읽기는 admin·staff만. 문서 1건에 전 인력의 불가 일정과
  사유가 들어 있어 coach·worker에게 열면 인력 명단 열거와 개인 사정 노출이 함께 일어난다.
  감사 로그에는 사유·날짜를 남기지 않고 건수만 남긴다.
- 화면: 설정에 **가용성** 탭 신설(인력 선택 → 달력 클릭 + 상시 요일), 대상자 편집기에
  이용 가능 시간대 섹션. 요일 구간 편집기(`WeeklyWindowsEditor`)는 둘이 공유한다.


### 2단계 — 인력축 조회 API

- **`GET /api/schedules/by-workers`** 신설. 사회복지사는 rules상 담당 ∪ 팀 대상자만 읽는데,
  같은 인력이 다른 사회복지사의 대상자에도 배정돼 있으면 그 근무가 안 보여 **겹침 검사와
  주 52시간 합계가 조용히 틀렸다**(남은 과제 #2). 서버가 인력 축으로 읽어 돌려준다.
- ⚠️ 응답에서 **clientId·clientName을 뺀다.** 이 축소가 담당 밖 대상자 명단을 지키는
  유일한 장치다 — 필드를 늘릴 때 이 근거가 유지되는지 다시 봐야 한다.
- 캐시는 `/api/schedules/mine`이 쓰던 `workerMonth-{uid}-{YYYY-MM}`를 그대로 재사용한다.
  인력별 게이팅이라 남의 근무가 저장돼도 히트를 유지한다.

### 3단계 — 배정 엔진

`domain/schedule/autoRoster{Types,Candidates,Constraints,Plan}.ts` 4파일 + 달력의
"자동 생성" 패널. 여기서 처음으로 **버튼 하나로 초안**이 나온다.

- **후보 근거 셋**: 활성 패턴 → 과거 조정 이력 → 이용 가능 시간대. 세 번째가 1단계에서
  넣은 축이고, 패턴도 이력도 없는 신규 대상자의 유일한 근거다. 1회 이용시간은 패턴·이력의
  중앙값으로 유추하고, 유추가 안 되면 대상자 입력값을 쓴다.
- **날짜 순 순회**. 근거 순으로 돌면 배정이 월초에 몰린다(patternBudgetPlan이 같은 이유로
  택한 순서다).
- **제약은 저장 경로와 같은 함수**를 쓴다 — 겹침·일 한도·연간 한도·주 52시간·가용성.
  자동 배치가 자기만의 판정을 들면 "제안은 됐는데 저장은 거부되는" 상태가 생긴다.
- **소멸분 먼저** 채운다. 복지부 활동지원은 이월되지만 서울시·지역구·장기요양은 그 달에
  사라진다. ⚠️ 그리고 **안전 여유 2%**를 남긴다 — 가산을 서버가 재배분하므로 이 계산은
  추정치라 가득 채우면 저장 후 체계적으로 배정 초과가 난다.
- **1안/2안**. 1안은 패턴만 재현하고 기존 근무를 건드리지 않는다. 2안은 1안 뒤에도 소멸
  잔여가 4h 이상일 때만 만들고, 담당 인력이 안 되는 날 **같은 대상자의 다른 담당 인력**으로
  대체한다(담당 밖으로는 나가지 않는다 — 모르는 사람이 배정되면 제안을 통째로 못 믿는다).
- **못 만든 자리를 이유와 함께 돌려준다**(`SkipReason` 11종). 화면이 종류별로 묶어 보여준다.
- 산출은 **시나리오**다. 실제 근무는 바뀌지 않고, 사람이 달력에서 검토한 뒤 반영한다.

구현 중 테스트가 잡은 버그 하나: 배정 현황을 "쓴 것만" 돌려주면 **한 건도 못 만든 대상자가
빠진다**. 그 대상자가 잔여를 통째로 들고 있어 2안이 가장 필요한 경우인데, 그 잔여가 안
보여 2안이 만들어지지 않았다.

`UnifiedCalendar.tsx`가 파일 크기 래칫(625줄)에 걸려, 일괄 작업 드로어 5개의 열림 여부와
닫기 콜백을 개별 prop 10개로 넘기던 것을 객체 하나로 접었다(621줄).


### 4단계 — diff 반영

시나리오 반영이 "대상 대상자의 그 달 근무를 **전부 지우고 스냅샷 전체를 다시 저장**"하는
전체 교체였다. 사람이 몇 건 손본 시나리오에서는 티가 안 났지만, 자동 생성이 만드는 수백 건
규모에서는 셋이 한꺼번에 나빠진다 — ① 바뀌지 않은 근무까지 문서 id가 새로 생기고 감사
로그가 2배 ② 삭제·저장이 각각 150건 청크로 쪼개져 부분 실패 ③ 영향 월의 reportSources
버전이 전부 올라 캐시가 통째로 식음.

- **`domain/scenario/scenarioPromote.ts`** 신설 — `buildScenarioPromotePlan(실제, 스냅샷)`이
  `{deleteIds, writes, keptCount, restores}`를 낸다. `buildScenarioDiff`는 이미 있었고
  **표시용으로만** 쓰이고 있었다. 그것을 쓰기 경로에 연결한 것이다.
- ⚠️ **삭제가 먼저다.** 시간이 바뀐 근무는 diff에서 삭제+추가로 나오는데(자연 키 매칭),
  저장을 먼저 하면 옛 근무와 겹쳐 서버가 거부한다. 통합 테스트 2건으로 이 순서의 근거를
  서버 동작으로 고정했다.
- **재실행이 안전하다.** 계획을 매번 그때의 실제 근무에서 다시 계산하므로, 청크가 중간에
  실패해 일부만 반영된 상태에서 다시 눌러도 이미 저장된 것은 "유지"로 잡혀 중복이 안 생긴다.
  `saveSchedulesBatch`/`deleteSchedulesBatch`에 진행률 콜백을 붙여 "몇 건까지 반영됐는지"를
  실패 메시지에 담는다 — 부분 실패가 미궁이 되지 않아야 다시 누를 수 있다.
- 되돌리기 목록도 그 달 전체가 아니라 **실제로 지운 것**만이라 복구가 가볍다.
- 반영 확인 모달 문구를 실제 동작에 맞췄고("교체" → "바뀐 것만"), 삭제 건수가 있으면
  경고를 띄운다 — 화면 필터를 걸고 만든 시나리오는 걸러져 보이지 않던 근무가 삭제 대상에
  들어올 수 있다.


### 6단계 — 근무 불가 자연어 해석 (A안의 파싱만)

B안(규칙 기반)이 자리를 잡은 위에, 사람이 손으로 옮기던 한 가지만 LLM에 맡긴다:
카톡·문자로 받은 "15일, 20일은 병원이라 안 됩니다"를 구조화하는 일. **배정은 여전히
결정론적 엔진이 한다** — 산술·제약 문제라 LLM이 오히려 약한 영역이다.

설계 원칙 넷이 이 기능의 정확도와 안전성을 정한다.

1. **모델은 날짜를 계산하지 않는다.** "셋째 주 화요일"이라는 *표현*만 뽑고 실제 날짜는
   `domain/availability/relativeDate.ts`가 만든다. 산술을 코드로 밀어야 정확해진다.
   그 달에 없는 표현(다섯째 주 목요일)은 억지로 밀지 않고 "해석 0건"으로 남긴다.
2. **모델은 이름을 확정하지 않는다.** 후보 명단을 주되 확신이 없으면 `workerId`를 null로
   두게 하고, 명단에 없는 id가 오면 **거부가 아니라 강등**해 사람이 고르게 한다.
   조용히 찍으면 엉뚱한 사람의 근무가 빠진다.
3. **원문 문장을 함께 받는다.** 검토 화면이 "이 문장 → 이 날짜"를 나란히 보여준다.
   근거 없이 날짜만 나오면 사람이 확인할 방법이 없다.
4. **확인한 행만 저장한다.** 해석은 아무것도 저장하지 않는다. 기존 목록에 **합치고**
   덮어쓰지 않는다 — 달력에서 찍어 둔 것이 사라지면 안 된다.

⚠️ `polarity` 구분이 특히 중요하다. "오후만 가능"은 *가능한* 시간이라 그 **밖이** 불가다.
이 구분이 없으면 정반대 근무표가 나온다. 코드가 뒤집고 테스트가 고정한다.

- `strict: true` 도구 호출로 출력 모양을 강제하되, **의미는 다시 검증한다** — 스키마는
  없는 인력 id나 시각 역전을 막지 못한다. 시각이 이상하면 시간만 버리고 날짜는 살린다.
- `ANTHROPIC_API_KEY`는 **선택**이다. 없으면 붙여넣기 입력창이 숨겨질 뿐 자동 생성은
  그대로 동작한다. ⚠️ `NEXT_PUBLIC_` 접두사 금지 — 붙이면 브라우저 번들로 샌다.
- 프라이버시: 붙여넣은 텍스트가 외부 API로 나간다. 프롬프트가 상세 병명 대신 짧은 라벨만
  쓰게 지시하고, **감사 로그에는 본문·이름·사유를 남기지 않고 글자 수와 항목 수만** 남긴다.
- 레이트리밋 분당 10회(`consumeScopedRateLimit`), 입력 4,000자 상한.
- 어떤 실패든 "달력에서 직접 입력할 수 있습니다"로 끝난다 — 해석은 편의 기능이고 대안이 있다.

검증: lint · tsc · vitest 100 files / 849 tests · build · smoke:http · diff check,
그리고 에뮬레이터 3종(rules 44 · integration 19 · e2e 9) 로컬 통과.
`npm audit --audit-level=high`는 기존과 같이 실패한다(next·firebase-tools dev 체인).
`@anthropic-ai/sdk`발 취약점은 없고, CI에 audit 게이트는 없다.

## 달력 바우처 필터 · 담당자 찾기 · 인쇄 요일 (claude/calendar-settings-ui-improvements-4g8ifk)

인력·대상자 수가 늘면서 "목록에서 사람을 찾는" 화면 넷이 동시에 불편해졌다는 현장 피드백.
계산·저장 규칙은 건드리지 않고 **고르는 방법과 보이는 방법만** 바꿨다.

- **달력 지원인력 필터에서 주거코치 제외**(대상자를 골랐을 때만): 주거코치 근무는 `coachId`로만
  좁혀지고 대상자 배정과 이어지지 않아, 대상자를 고른 목록에 남으면 "이 대상자와 관계있는
  인력"이라는 뜻이 깨졌다. 대상자 미선택(코치 근무만 보는 화면)·이미 필터에 걸린 코치·겸직
  계정은 그대로 남는다 — 지우면 해제할 수 없거나 담당자가 사라진다.
- **달력 툴바에 바우처 필터**(대상자·지원인력 오른쪽): 서비스 9종 다중선택(검색 포함).
  "화면에 보이는 것"을 정하는 축이 하나 늘었으므로 **인쇄·CSV·이달 삭제·시나리오 복제·지난달
  복사**가 모두 같은 값을 본다 — 이달 삭제만 반영하지 않으면 화면에 없는 근무가 지워진다.
  할 일·주거코치 근무에는 바우처 축이 없어 레이어 토글이 계속 맡는다.
- **설정-대상자 담당자 선택**(`AssignedStaffPicker`): 활성 인력 150명을 그대로 흘리던 체크박스
  줄을 검색(부분일치 + **초성**, `domain/shared/nameSearch`) · 배정된 사람 칩 줄 · 높이를 묶은
  후보 목록으로 나눴다. 칩은 검색어와 무관하게 항상 보여 "지금 누가 담당인지"와 해제가 한
  자리에서 끝나고, 후보가 한 명만 남으면 Enter로 지정된다.
- **인쇄 요일 머리글**: 근무 카드의 이름·시간과 같은 크기·굵기·먹색으로 올렸다(시간만 크게
  내는 `.print-time-only`에서는 13px/800까지 함께). 일·토의 빨강·파랑은 뜻이 있어 남기고
  인쇄용으로 더 진한 톤만 썼다. 인쇄 창(`calendar-print.ts`)과 직접 인쇄(`globals.css`) 양쪽.
- 곁다리: `UnifiedCalendar`의 "대상자를 먼저 고르세요" 안내가 세 곳에 복제돼 있어 한 곳으로
  모았고(`promptClientSelection`), 팀 묶기를 `helpers/teamGroups`로 빼 테스트를 붙였다
  (줄 수 래칫이 이 파일의 증가를 막는다 — 기능을 얹으려면 그만큼 실제로 줄여야 한다).

## Firestore 읽기 5차 최적화 · 주거코치 열람 축소 (claude/firebase-read-optimization-7elqpz)

4차가 "남은 항목"으로 넘긴 **대상자 여러 명 한 달 조회**를 접고, 함께 주거코치 열람을
검색 기반으로 좁혔다(같은 엔드포인트·같은 rules 배포라 나누지 않았다).
상세는 `docs/deployment/firestore-free-tier-optimization.md` 5차 절.

- **대상자별 월 캐시 + 라이브 dirty 신호**: 무거운 payload는 `clientMonth-{clientId}-{YYYY-MM}`
  캐시로(게이트 `schedulesClient-{clientId}-{YYYY-MM}`), 실시간으로는 `scheduleVersions/{clientId}`
  신호 1건만 듣는다. 신호는 대상자 단위(rules가 단순해지고 `in` 하나로 15명), 게이트는 월 단위
  (다른 달 저장이 이 달 캐시를 안 깬다). 담당 15명 기준 ≈900건 → ≈45건.
- **`GET /api/schedules/by-clients`**: 최대 30명, 역할별 재인가(admin 전체 / staff 담당 ∪ 팀 /
  coach 활성 대상자 / worker 거부). 인가는 **원본 `clients` 문서**로 하고 거부 대신 **필터**한다.
- **주거코치 열람 축소**: rules의 `clients`·`schedules`·`todos`에서 `isCoach()` 제거 —
  `get`도 `list`도 안 된다. 규칙은 "검색으로 찾았는지"를 판단할 수 없으므로 **열거를 막고
  서버 경계를 거치게** 하는 방식으로 강제했다. `GET /api/clients/search`가 `directories/clients`
  요약 1건에서 `{id,name,team}`만 최대 20건 돌려준다. 할일은 센터 공통까지 제외.
- ⚠️ **`directories/{id}` 규칙을 `id == "workers"`로 못 박았다**: 새 요약(`clients`)이
  와일드카드를 타고 같은 범위로 새어 나가 `clients`의 담당 ∪ 팀 스코프를 무너뜨릴 뻔했다.
- **이력 캐시 선택적 무효화**: 저장 응답의 `affectedMonths`와 캐시 키 커버 범위를 교차 비교해
  관계된 달만 지운다. 당월 저장은 이월 결과를 바꾸지 않는데도 매번 재조회하던 것을 없앴다.
- **`PatternList` 무필터 구독 제거**: `subscribeClients` → `subscribeClientsForUser`
  (rules상 staff에게 쿼리 전체가 거부되던 버그도 함께 풀렸다).

모델 기준 담당 15명·세션 2회에서 73,200(146%) → 27,500(55%). 대상자를 몇 명 열든 근무 읽기가
대상자당 5건으로 고정돼 **표의 기울기 자체가 사라졌다**. 이제 최대 항목은 저장 경로의 검증
조회(≈9,000/일, 총합의 40%)다.

## Firestore 읽기 4차 최적화 (claude/firebase-read-optimization-7elqpz)

관리자 4 + 사회복지사 6명인데도 한도(읽기 50,000/일)에 근접했고 목표는 175명이다.
3차 문서가 "달력의 본질적 데이터라 유지"로 남긴 전제가 **틀렸다** — 달력은 대상자를
고르기 전에 근무를 한 건도 그리지 않는데(`useCalendarViewModel`의 `filteredSchedules`),
`getVisibleClientScope`가 빈 선택을 admin·coach에게 `null`(무스코프)로 돌려줘 월 전체
≈6,000건을 읽고 통째로 버렸다. 상세는 `docs/deployment/firestore-free-tier-optimization.md` 4차 절.

- **1단계 · 그리지 않는 것은 읽지 않는다**: `getCalendarClientScope`(`null` 반환 없음),
  코치 레이어가 켜졌을 때만 주거코치 구독, 인력 디렉터리·패턴 이펙트 분리,
  `historicalCacheKey`에서 스코프 제거, 관리자 대시보드를 오늘까지로.
- **2단계 · 검증 조회를 관여 축으로**: `fetchSchedulesForMutationScope`(대상자+근무자 축),
  `fetchSchedulesForRangeValidation`(축 선택적), 일괄 패널은 손대는 날짜 범위만,
  `refresh=1` admin 전용, reportCache single-flight.
  staff·worker는 종전 스코프 유지 — rules는 필터가 아니라 거부기다.
- **3단계 · 참조 데이터를 문서 1건으로**: `holidayIndex/{YYYY}`(2개년 30여 건 → 2건),
  `directories/workers`(≈150건 → 1건, loginId·email 노출도 함께 제거).
  원본 쓰기와 같은 커밋에서 증분 갱신하되, **`complete` 표시는 전체 재작성만 찍는다** —
  증분 갱신은 `merge`라 문서가 없으면 만들어버려, 표시가 없으면 "조각"이라는 뜻이기 때문이다.
  조각·누락이면 원본으로 폴백하고 `POST /api/directories/rebuild`로 **자가 치유**한다
  (운영자가 할 일은 rules 배포뿐 — CLI 백필 스크립트는 두지 않는다).
- **4단계 · 지원인력 월 근무 캐시**: `workerMonth-{uid}-{YYYY-MM}` + 근무자별 버전
  (`schedulesWorker-{uid}-{YYYY-MM}`). ≈40건 → ≈6건. 게이트가 근무자별이라 다른 사람
  근무가 저장돼도 히트를 유지한다. DELETE 트랜잭션에 쓰기 상한 검사 추가.
- **0단계 · 예산 측정기**: 동작 1회당 읽기만 세던 것을 **일일 총합**(인원 × 세션) 게이트로.

모델 기준 167,700(335%) → 20,500~49,200(41~98%). 남은 항목은 사회복지사·관리자가
대상자 여러 명의 한 달을 펼치는 조회로, 실시간 리스너를 쓰는 한 문서당 1 읽기가 불가피하다
(다음 단계 2안을 문서에 남겼다).

## 바우처 현황 표 통일 · 달력 다중 선택 · 패턴 부분 적용 (claude/voucher-schedule-improvements-djs06d)

운영자가 매일 보는 세 자리를 손봤다. ① 현황 표의 어휘가 앱 안에서 갈라져 있었고,
② 같은 숫자가 표와 chip으로 흩어져 있었고, ③ 달력에서 여러 날을 한 번에 처리할 수 없었고,
④ 패턴 적용이 월 배정을 모른 채 초과 생성하거나 반대로 배치 전체를 취소했다.

- **현황 표 열 재구성**(`helpers/voucherTable.ts` 신규 + `summary/summaryShared.tsx`):
  `배정/사용/추가/잔여` → **`배정/실근무/가산/사용/잔여`**. `실근무` 열을 새로 만들고
  `추가`를 `가산`으로 고쳤다 — `WorkerSummaryPanel`·인쇄 머리글이 이미 쓰던 어휘다.
  `사용`은 이름 그대로 잔여 옆에 남기고(`사용 = 실근무 + 가산`), 표 아래 총합 행 라벨
  `합계`도 그대로 뒀다. 계산값은 하나도 바뀌지 않았다 — `usedHours`가 이미 가산을
  포함하고 있어서 `실근무 = usedHours − bonusHours`로 파생된다.
- **지원인력을 표 안 하위 행으로**: chip(`WorkerChips`, 삭제)이 보여주던
  `이름 실근무h (가산 N)`을 바우처 행 아래 하위 행으로 옮겼다. 배정·잔여는 인력 단위로
  의미가 없어 `—`. 이월·확장형·명절 추가·연간 사용 주석은 표 바로 아래 각주로 유지
  (문구·색·도움말 그대로). `요양급여 합산`은 금액(한도/사용/잔여)만 남기고 방문 횟수는
  표 라벨(`방문요양 · 12회`)로 옮겼다. 인쇄 머리글도 `실근무/가산/사용`으로 통일.
- **월 뷰 다중 선택**(`useCalendarSelection.ts`·`helpers/dateSelection.ts` 신규):
  날짜 셀을 **shift+클릭**하면 기준 날짜부터 구간이 잡히고, `더보기 ▸ 범위 선택`을 켜면
  shift 없이 클릭만으로 누적 선택된다(복사 모드와 같은 토글 방식). 기준점은 엑셀처럼
  shift+클릭으로 움직이지 않으므로, 떨어진 구간을 이어 붙이려면 범위 선택 모드의 평소
  클릭으로 새 기준을 잡는다. 달을 넘기거나 쓰기 권한을 잃으면 선택을 비운다.
- **일괄 작성·수정**(`BulkSchedulePanel.tsx` + `domain/schedule/bulkSchedulePlan.ts` 신규):
  선택 바의 `일괄 작성`·`일괄 수정` 버튼 또는 **Ctrl+Enter**로 열린다(입력칸 포커스·모달
  열림 시에는 무시 — `useUndoStack`의 Ctrl+Z와 같은 가드). 작성은 선택 날짜마다 1건,
  수정은 **체크한 항목만**(지원인력/서비스/시작·종료/메모) 덮고 나머지는 문서값을 남긴다.
  겹침·시니어 일 3h는 **그 날짜만 건너뛰고** 미리보기에 이유를 표시한다.
  값이 실제로 바뀌지 않는 근무는 항목에서 빼 감사 로그를 늘리지 않는다.
- **패턴 적용을 "되는 날까지"로**(`domain/voucher/patternBudgetPlan.ts` 신규):
  예전에는 월 배정(활동지원 시간·장기요양 금액·돌봄코치 월/연)을 **아무도 검사하지 않아**
  초과 생성됐고, 시니어 일 3h·돌봄코치 연 240h는 걸리면 `throw`로 **배치 전체가 취소**됐다.
  이제 패턴×날짜를 평평하게 펴 **날짜 순**으로(예전은 패턴 우선 순회) 배정을 소진하며,
  남은 배정에 들어가지 않는 날짜만 건너뛰고 계속 간다. 배정은 현황 패널·바우처 제안과
  같은 `computeVouchers`, 소비량은 같은 `costInVoucher`를 쓴다(사본이던
  `voucherAutoFill.costInVoucher`를 `voucherUsage`로 옮겨 export). 패널에 `배정 부족 N건
  건너뜀`과 `적용 후 배정 잔여(예상)`를 표시한다.
  ⚠️ `UnifiedCalendar`의 이월 히스토리 구독 조건에 `showPatternPanel`을 추가했다 —
  안 읽으면 이월이 0으로 잡혀 배정이 실제보다 작아진다.
- **한계(의도적)**: 서버에는 여전히 월 배정 하드 가드가 없다. 이번 것은 패턴 적용·일괄
  작업 경로의 **사전 검사**이고, 모달 단건 저장·드래그·CSV로는 배정을 넘길 수 있다.
  활동지원 배정은 `실근무 + 가산`으로 소진되는데 가산은 서버가 근무자·하루 4h 공유 캡으로
  재배분하므로(`allocateTypeADayBonusMinutes`) 미리보기가 최종 저장값과 조금 다를 수 있다.
- **분해**: 600줄 래칫을 지키기 위해 `UnifiedCalendar`의 인라인 지원인력 범례 →
  `WorkerLegend.tsx`, 드래그 안내 배너 → `DragHintBar.tsx`, 시나리오 드로어·모달 3종 →
  `CalendarScenarioPanels.tsx`로 옮겼다(순수 JSX 이동). 일괄 패널 마운트는
  `CalendarBulkPanels`(지연 로드)가 맡는다. 래칫 642 → 641.
- 검증: lint · tsc · vitest **80 files / 616 tests** · build · test:rules 36 ·
  test:integration 14 · test:e2e:emulator 9 · diff check 통과.
  `/calendar` 첫 로드 JS 325 → 328kB(선택 훅·선택 바 추가, 일괄 패널은 지연 로드).

### 프리뷰 리뷰 후속 (같은 브랜치)

- **근무 카드 단위 선택**: 날짜 셀만 고를 수 있어 "하루 3건 중 1건만 인력 교체"가 안 됐다.
  이제 근무 카드를 shift(또는 ctrl)+클릭하면 그 근무만 선택된다. 카드는 구간이 아니라
  **하나씩** 토글한다(카드에는 "사이"라는 순서가 없다). 일괄 수정 대상은 **근무를 직접
  골랐으면 그것만**, 날짜만 골랐으면 그 날짜의 근무 전부다 — 선택 바가 어느 쪽인지
  건수와 함께 밝힌다. 선택을 지원하지 않는 뷰(아젠다·표)는 modifiers 없이 호출하므로
  `범위 선택`이 켜져 있어도 늘 편집 모달이 열린다(테스트로 고정).
- **이월 조회 실패를 조용히 넘기지 않는다**: 프리뷰에서 "복지부 180h + 이월 360h"가
  경고 없이 나왔다. 원인은 계산이 아니라 **입력**이었다 — `fetchMonthlyUsage`가 실패하면
  `historicalSchedules`가 `[]`가 되고, 과거 월 사용량이 0으로 잡혀 월 배정이 그대로 잔여로
  누적된다(8월 시작·복지부 180h면 10월 이월이 정확히 360h). 기존 코드는 이 실패를
  `describeOperationError` 반환값을 버리며 삼켰고, 주석은 "실패하면 이월이 0으로 보인다"고
  **반대로** 적혀 있었다. 이제 `useCalendarData`가 실패를 상태(`historicalLoadFailed`)로
  노출하고 토스트를 띄우며, 현황 패널은 경고 배너를 띄우고 이월·다음달 이월 예상 줄을
  **감춘다**(틀린 숫자를 근거로 쓰지 않게). 패턴 적용 패널도 배정이 부풀 수 있다고 경고한다.
  위험 방향은 `carryover.test.ts`에 회귀 테스트로 고정했다.
- **방문 횟수를 근무자별 실적으로**: 바우처 표 라벨의 `· N회`가 22rem 도킹 폭에서
  서비스명을 잘라("방문요양 · …") 정작 필요한 이름을 못 읽게 했다. 라벨은 서비스명만 두고,
  건수는 `buildWorkerMonthStats.countByService`로 근무자별 실적 줄에 `방문요양 34.8h (12회)`
  형태로 표시한다.
- **분해**: 줄 래칫을 지키려고 `UnifiedCalendar`의 편집 모달 3종 → `CalendarEditModals`,
  모바일 FAB → `MobileAddScheduleFab`로 옮겼다. 래칫 641 → 634.
- **지원인력 필터를 대상자 기준으로 좁힌다**(`helpers/workerFilterOptions.ts` 신규):
  대상자를 골라 놓고도 툴바 `지원인력` 검색이 센터 전체 인력을 쏟아 훑기 어려웠다.
  대상자를 고르면 그 대상자와 관계있는 인력만 남긴다 — ① 담당(`assignedStaffIds`),
  ② 이번 달 그 대상자의 근무에 실제로 등장하는 인력(배정이 바뀌어 담당에서 빠졌어도 카드는
  달력에 남아 있다), ③ 지금 필터에 선택된 인력(목록에서 사라지면 **해제할 수도 없다**).
  주거코치는 대상자 배정과 무관하게 `coachId`로만 좁히므로 그대로 남긴다.
  좁혀졌을 때 검색 안내를 `담당 지원인력 검색`으로 바꿔 "왜 안 보이지"를 막는다.
  겸직(주거코치+지원인력) 계정이 `workers`·`coaches` 두 디렉터리에 모두 들어 있어
  목록에 **두 번** 나오던 문제도 id 병합으로 함께 고쳤다.
  이름 조회용 전체 목록(인쇄 제목·이달 삭제)은 종전 그대로 유지한다.
- 검증: lint · tsc · vitest **81 files / 638 tests** · build · test:rules 36 ·
  test:integration 14 · test:e2e:emulator 9 · diff check 통과.

## 대상자 담당자 목록 이름순 정렬 (claude/beneficiary-management-sorting-cycn3m)

설정 → 대상자 관리에서 담당 사회복지사·지원인력을 체크할 때 목록이 Firestore가
돌려준 문서 순서 그대로라 사람을 눈으로 찾기 어려웠다. 다른 목록 구독은 이미
`localeCompare(..., "ko")`로 정렬해 두고 있어 같은 방식을 맞췄다.

- `services/settings.service.ts`: `subscribeStaffAndWorkers`(admin)·
  `subscribeAssignableWorkers`(staff) 스냅샷을 이름 순으로 정렬해서 넘긴다.
  → `ClientInlineEditor`의 사회복지사·지원인력 체크박스가 이름 순으로 나온다.
- `client/clientParts.tsx`(`AssignedStaffView`)·`ClientList.tsx`의 담당자 이름 표시도
  `assignedStaffIds` 배정 순서가 아니라 이름 순으로 정렬한다.
- 표시 순서만 바뀐다 — 저장되는 `assignedStaffIds` 값·순서는 그대로다.
- 검증: lint · tsc · vitest(75 files / 547 tests) · build · diff check 통과.

## 데이케어·주간활동 동시 이용 허용 (claude/daycare-activity-concurrent-support-04yfyj)

센터(데이케어·주간활동) 근무는 한 지원인력이 모여 있는 여러 이용자를 함께 돌본다.
그런데 근무자 겹침 검사가 서비스를 보지 않고 "한 사람은 한 번에 한 명"만 허용해서,
같은 센터를 같은 시간에 이용하는 대상자 2명을 같은 인력에게 배정할 수 없었다.

- **근무자 겹침 예외**(`domain/schedule/overlap.ts`): `allowsConcurrentClients(service)`
  (주간활동·데이케어)를 추가하고, **같은 기관 서비스 + 서로 다른 대상자**인 조합만
  근무자 축 충돌에서 제외한다. 서비스가 다른 조합(데이케어 ↔ 활동지원, 데이케어 ↔
  주거코치 근무)과 같은 대상자의 중복은 그대로 차단 — 겸직 이중배정 검사는 그대로다.
  대상자 겹침 검사(`checkClientOverlap`)는 손대지 않았다.
- **일일 한도 합산 축**(`domain/schedule/workCalculation.ts`): `matchesDailyLimitScope`를
  추가해 방문형은 근무자 축, 기관형은 **대상자 축**으로 합산한다. 동시 담당을 허용하면
  근무자 축 합산이 남의 이용시간까지 더해 데이케어 8시간을 늘 넘기게 되는데,
  이 한도는 원래 이용자 1명의 하루 이용시간 제한이다.
  합산 축이 흩어져 있던 4곳(`/api/schedules`·`ScheduleModal`·`useCalendarDrag`·
  `voucherAutoFill`)을 이 함수 하나로 모았다.
- 검증: lint · tsc · vitest(75 files / 547 tests) · build 통과. 인덱스·마이그레이션 없음.

## Firestore 읽기 3차 최적화 (claude/free-read-limit-exceeded-nbd2wm)

실사용자 1~10명인데 무료 한도 50,000 읽기/일을 초과했다. 원인은 사용자 수가 아니라
**동작 1회당 읽기량** — 남아 있던 무스코프 13개월 스캔 3종이었다.
역할별 진단(admin ≈ coach > staff > worker)과 조치 상세는
`docs/deployment/firestore-free-tier-optimization.md`의 "3차 최적화" 절에 있다.

- **S2 돌봄코치 연간 검증**: `fetchSchedulesForYearValidation`(무필터 1년치) →
  `fetchCareCoachAnnualSchedules(year, clientId)`. 서버가 이미 쓰던 쿼리를 미러링.
  패널 2곳은 충돌 검사(월 범위)와 연간 한도(대상자별)로 분리. 25,000~45,000 → 수십 건.
- **S1 이월 요약**: `monthlyUsage` 캐시를 연 1건 → 월 13건으로 분할해 무효화 입도를 월로 낮췄다.
  `through` 파라미터로 편집 중인 당월을 조립에서 제외 → 당월 저장이 캐시를 깨지 않는다.
  `monthlyUsageFetchRange`로 문서 집합을 기존과 동일하게 유지(숫자 불변, 테스트로 고정).
- **S3 삭제 형제 재배분**: 무필터 날짜 범위 → 근무자 축(`collectTypeAWorkerIds`).
  가산 캡 그룹 키가 `근무자|날짜`라 무손실. POST에만 있던 스코프화를 DELETE에도 맞췄다.
- **캐시 수명**: 로그아웃 시 IndexedDB 삭제를 `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1` opt-in으로
  전환(개인 기기 위주 운영), `cacheSizeBytes: CACHE_SIZE_UNLIMITED`로 LRU 축출 방지.
- **구독 정리**: `useValidationClientScope`로 재구독 재과금 차단(2차 누락분), 설정 개요의
  `users`·`patterns` 전체 구독 → 집계 쿼리(`countUsers`/`countPatterns`), 근태 패널 →
  `subscribeAdminAndStaffUsers`, 공휴일 관리 → 연도 선택 + 연도별 구독,
  점검 플래그 10초 TTL 캐시(모든 `/api/*` 호출당 1읽기 제거).
- 신규 진단 도구 `npm run measure:read-budget`. 신규 인덱스 없음(배포 순서 위험 없음).

## 최근 통합 (claude/gifted-volta-l7HpC → master, 2026-06-09)

codex hardening(서버 API·감사로그·근태·급여 등)을 기준(master)으로 두고, 아래 고유 개선을 추가 병합:

- **자부담 = 활동지원 계산식 동일화**(`utils/workCalculation.ts`): `자부담`을 `BREAK_SERVICES`에서 제거(휴게 공제 없음) + `TYPE_A_SERVICES`에 추가(가산 일 4h 캡). `calcWork(자부담) ≡ calcWork(활동지원)`. (⚠ 이때 `HALF_HOUR_ROUNDING_SERVICES`에는 넣지 않아 등식이 실제로는 성립하지 않았다 — 2026-08-09에 해소, 아래 섹션 참조.)
- **활동지원 이월 연도 경계 처리**(`utils/carryover.ts`): 이월 시작월이 연 후반(예 10월)이면 전년도→당해로 누적. `UnifiedCalendar` 이월 히스토리 로드가 필요 시 전년도 데이터까지 포함.
- **자동 배치 추천**(`utils/workerSuggestion.ts` + `ScheduleModal`): 해당 시간 배정 가능 여부 + 당일 부하 기준 지원인력 추천(✅/⛔ 칩 UI).
- **CSV 파서 RFC 4180 준수**(`utils/csv-parser.ts`): 따옴표·이스케이프(`""`)·필드 내 쉼표/줄바꿈/CRLF 처리.
- 단위 테스트 추가: `carryover`(연도 경계), `csv-parser`, `workerSuggestion`, `workCalculation`(자부담=활동지원).
- 참고(종결): `api/schedules/route.ts` DELETE 핸들러의 `돌봄코치` 인코딩 깨짐 의혹은 2026-07-04 전수 스캔(U+FFFD·모지바케 패턴 0건)으로 **현재 코드에 존재하지 않음을 확인**. `route.ts:467` 정상 인코딩.

## 멀티롤(겸직 계정) 도입 (claude/jolly-brahmagupta-4za4s1)

주거코치가 지원인력(활동지원)을 겸할 때 계정 2개가 필요하던 문제를 해결. `role` 단일값을 `roles: UserRole[]`로 확장(완전 멀티롤).

- **데이터 모델**: `users.roles` 정본 + `role`(대표) 유지. 신규 헬퍼 `src/utils/roles.ts`. 레거시 `role`-only 문서는 `[role]`로 폴백.
- **서버 경계**: `/api/schedules`·`/api/patterns`는 `hasRole(worker,"worker")`, `/api/house-coach-shifts`는 `hasRole(coach,"coach")`로 배정 검증. `requireScheduleEditor`/`requireAdmin`은 `roles` 기반. `/api/admin/accounts`는 `roles` 배열을 받음.
- **교차 이중배정 방지**: 같은 사람의 주거코치 근무(`houseCoachShifts`)와 지원인력 근무(`schedules`)가 시간상 겹치면 양쪽 API에서 거부(교차 컬렉션 overlap 검사 추가).
- **디렉터리 쿼리/Rules**: `users` 조회를 `roles array-contains[-any]`로 전환. Rules `users.list`는 `resource.data.roles.hasAny([...])`. `firestore.indexes.json`에 `roles(CONTAINS)+isActive` 인덱스 추가.
- **UI**: 계정 생성/CSV에서 역할 다중 선택(CSV는 `coach/worker`처럼 `/` 구분). 배지/라벨 다중 표시.
- **검증**: lint·`vitest`(25 files/109 tests)·build·`test:rules`(23 tests)·`smoke:http` 통과.
- **⚠ 배포 필수 단계**: 새 코드/규칙 배포와 함께 **`npm run migrate:roles`** 를 실행해 기존 `users`에 `roles`를 백필해야 합니다(미실행 시 인력/코치 선택 목록이 비어 보임). 자격증명은 서버와 동일한 `FIREBASE_*` env 사용, `--dry-run` 지원.

## 주간활동(확장형) 폐지 + 디자인 개선 (claude/wizardly-heisenberg-2ik2k1)

- **주간활동(확장형) 서비스 폐지**: SERVICES/SERVICE_ABBR/SERVICE_COLORS, `workCalculation` NO_BONUS, `overlap` FACILITY에서 제거. 대신 대상자 한도(설정→대상자→한도)에서 주간활동 옆 **"확장형" 체크 + 시간 입력**(`clients.주간활동ExtendedHours`) → **활동지원 월 한도에서 자동 차감**(`src/utils/clientLimits.ts`, SummaryPanel 배정/잔여에 반영). 복지부 이월 계산(`carryover.ts`)은 변경하지 않음.
- **⚠ 배포 필수 단계**: 새 코드 배포 "전에" **`npm run migrate:day-activity-extended`** 실행(미실행 시 기존 확장형 일정의 수정·패턴 적용이 `invalid-schedule-input`으로 거부됨). `schedules`/`patterns`의 service를 `주간활동`으로, `clients.serviceLimits["주간활동(확장형)"]`을 `주간활동ExtendedHours`로 변환. `--dry-run` 지원.
- **디자인 개선(달력)**: ScheduleCard 색상 반전(연한 틴트 카드+진한 글자+솔리드 약어 배지, `SERVICE_COLOR_STYLES` 대비 ≥4.5:1), 이름 표시 모드(`scheduleDisplay.ts` — worker는 대상자명, 복수 대상자는 "대상자·인력"), 색상 범례(`ServiceLegend`), 아젠다 목록 뷰(`AgendaView`+`utils/agenda.ts`, worker/모바일 기본·localStorage `calendarViewMode` 영속), dnd-kit Mouse/Touch 센서 분리(터치 스크롤 허용, 250ms 롱프레스 드래그), worker `/calendar` 직접 진입 빈 화면 수정.
- **PWA**: `src/app/manifest.ts`(standalone, start_url=/dashboard) + `public/icons/*`(재생성: `node scripts/generate-pwa-icons.js`, sharp는 Next 동반 의존성) + iOS `appleWebApp` 메타 + 대시보드 `InstallPrompt`(Android beforeinstallprompt / iOS 수동 안내). 서비스 워커는 의도적으로 미도입(인증 HTML 캐싱 리스크) — 오프라인 열람이 필요해지면 Firestore `persistentLocalCache` 또는 serwist를 별도 검토. 스토어 출시가 필요해지면 Capacitor 래핑(4~6주, Apple $99/yr + Play $25)을 별도 프로젝트로 진행.
- `smoke:http`가 `/manifest.webmanifest`도 점검.

## 디자인 개선 2차 (claude/wizardly-heisenberg-2ik2k1, 2026-06-12)

리서치(Material 3·KWCAG 2.2·토스/Deputy 패턴) 기반 앱 전반 개선. **다크모드는 의도적 제외**(고령 사용자 연구: 인지 성능 저하·글자 후광 — 라이트 기본, 추후 선택 옵션만 검토).

- **모바일 하단 탭 바**: `layout/BottomTabBar.tsx`(+`utils/navigation.ts` getBottomTabs — worker/coach 2탭, admin/staff 3탭), 아이콘+라벨 상시, safe-area 보정, md 이상은 기존 헤더 내비(`hidden md:flex`). 설정 탭바에 우측 페이드 스크롤 단서 + 활성 탭 자동 노출. 로그아웃 확인 모달.
- **폼 표준**: `.form-input`/`.form-select`(h-11=44px 터치, **text-base=iOS 포커스 줌 방지**)/`.form-label`/`.form-error` + `aria-invalid` 스타일 — 모달/로그인용. 밀집 설정 화면은 `.settings-input`(h-9) 유지(후속 통합 과제). `ui/PasswordInput`(표시 토글), 로그인·비밀번호 변경·모달 3종 htmlFor/id 연결, 한도 모달 필드 단위 오류. `ui/Modal`은 role=dialog + 44px 닫기 + Esc isOpen 게이트 + 80dvh.
- **글자 크기 설정**: `ui/FontSizeControl`(대시보드 하단 — worker/coach 도달 가능 유일 위치), html[data-font-scale] 112.5%/125% + localStorage `fontScale`, 루트 레이아웃 부트스트랩 스크립트(suppressHydrationWarning). **인쇄는 항상 font-size 100% 고정**(print 블록). px 고정 글자는 text-xs(rem)로 전환 — **예외: ScheduleCard 배지 text-[10px]**(calendar-print.ts가 리터럴 클래스에 의존). `--muted-foreground` 42%(대비 5.5:1).
- **대시보드**: `dashboard/NextShiftHero`(worker 다음 근무, `isWorkerOnlyUser` — utils/roles로 추출), `ui/Skeleton` + 구독 첫 스냅샷 플래그(대시보드·아젠다 뷰), worker 스탯 2개 축소, 빈 상태 CTA(44px), SummaryPanel 토큰화 + max-w-[90vw] + no-print.
- **z-index 맵**: backdrop z-30 < 헤더/하단 탭/SummaryPanel z-40 < Modal z-50.
- **localStorage 키**: calendarViewMode, calendarLegendOpen, pwaInstallDismissed, patternGroupState, fontScale.
- 범위 외 기록: 설정 테이블 모바일(AccountList는 이미 카드형 — 작업 불요 확인; PayrollPanel/RateTablePanel은 가로 스크롤+고정 첫 열 권장), 하단 탭용 별도 워커 탭, 다크모드.

## 달력 PDF 내보내기 → 네이티브 인쇄 단일화 (claude/wizardly-hopper-dd4msz, 2026-06-20)

기존 "내보내기 → PDF 파일 저장" 버튼(`generateCalendarPDFFromElement`)은 html2canvas로 달력 DOM을 스크린샷해 JPEG를 jsPDF에 넣는 방식이라 PDF가 **깨져서** 저장됐다. 증상: ① 현재 달의 편집 가능한 근무 카드 내용(배지·이름·시간)이 전부 미렌더(빈 카드), ② 렌더된 한글이 자모 분해로 깨짐, ③ 셀 내용 잘림. 원인은 `html2canvas@1.4.1`(미유지보수)의 자체 렌더 엔진 한계(한글 shaping 불가 + flex 레이아웃 미칠).

- **수정**: 깨진 html2canvas 경로 폐기. 툴바 버튼을 "내보내기"→"**인쇄**"로 바꾸고 클릭 시 바로 `buildAndPrintCalendar`(실제 HTML `<table>` 재구성 + 브라우저 native print) 실행. 인쇄 대화상자에서 "PDF로 저장"을 선택하면 한글이 정상 출력된 올바른 PDF를 얻는다. `PrintModal`(2지선다 모달) 및 `handlePdfExport` 제거.
- **calendar-print.ts 정리**: `generateCalendarPDFFromElement`·`generateCalendarPDF`(미사용, Helvetica라 한글 불가) 및 `jspdf`/`html2canvas` import 삭제. `getCalendarPdfFileName`(+테스트)·`buildAndPrintCalendar`만 유지. → `jspdf`/`html2canvas`/`jspdf-autotable` npm 의존성은 이제 코드 미사용(번들 미포함). 후속 정리 시 `package.json`에서 제거 가능.
- **검증**: lint·vitest·build 통과.

## 활동지원·자부담 가산 일 4h 캡 합산 적용 (claude/activity-support-surcharge-logic-rswxcs, 2026-07-03)

한 활동지원사(근무자)가 같은 날 활동지원과 자부담을 함께 근무할 때, 기존에는 가산(야간/공휴일/일요일)이 근무 1건 단위로 각각 최대 4시간씩 인정될 수 있었다. 새 규칙: **같은 근무자 + 같은 날짜(근무 시작일)의 활동지원+자부담 가산을 합산해 일 4시간까지만 인정**. 활동지원이 우선 인정되고 자부담은 잔여 한도만 인정된다(예: 활동지원 가산 3h 인정 → 자부담 최대 1h). 같은 서비스끼리는 시작 시각 순으로 잔여 한도를 소진한다. **한도는 활동지원사 1명당 하루 기준이므로 근무자가 다르면 각자 별도 4h**(예: 2명이 시간을 나눠 근무하면 각자 4h). 한 근무자가 하루에 여러 대상자를 담당해도 그 근무자 기준으로 합산한다.

- **순수 로직**(`utils/workCalculation.ts`): `allocateTypeADayBonusMinutes`(근무자·날짜 그룹별 배분), `applyTypeADayBonusContext`(단건 미리보기용), `isTypeABonusService`, `TYPE_A_DAILY_BONUS_CAP_MINUTES`. 자정 넘김 근무의 가산은 기존과 동일하게 시작일 기준으로 귀속.
- **서버 경계**(`api/schedules/route.ts`): POST는 쓰기를 재배분 이후로 미루고, 저장/수정으로 우선순위가 바뀌면 **같은 그룹의 기존 형제 문서 `bonusHours`도 트랜잭션 안에서 갱신**(예: 자부담 먼저 저장 후 활동지원 추가 → 자부담 가산 자동 축소). DELETE는 삭제로 풀린 한도를 남은 형제에 복원. 공휴일 읽기를 그룹 날짜+익일까지 확장. 캐시 무효화(`bumpReportSources`)가 수정 전 날짜의 월도 포함하도록 수정(월 이동 시 이전 월 캐시 미갱신 버그).
- **자부담 명세서**(`utils/selfPay.ts`): `summarizeSelfPay`가 월 전체 근무(활동지원 포함)로 배분을 계산해 자부담 청구 가산에 반영 — 저장값이 아닌 실시간 재계산. 단 `/api/reports/self-pay`는 `reportSources` 버전 게이팅 캐시라 소스가 안 바뀐 월은 배포 후에도 옛 요약을 돌려줄 수 있어, 마이그레이션이 영향받은 월의 캐시 버전을 올려 재계산을 강제한다(아래).
- **UI/감사 로그**(`ScheduleModal`): 계산 미리보기가 같은 날 형제 근무를 반영하고, 캡으로 가산이 줄면 안내 문구 표시. 형제 문서의 `bonusHours` 재배분(POST/DELETE)도 감사 로그(`schedule.update`)로 남긴다.
- **⚠ 배포 권장 단계**: **`npm run migrate:type-a-bonus-cap`** 실행(`--dry-run` 지원)으로 기존 문서의 `bonusHours` 백필 + 영향받은 월의 자부담 캐시 무효화(reportSources bump). 미실행 시 저장값(SummaryPanel 사용시간)은 다음 수정/삭제 때 자동 재배분되고 캐시도 그때 갱신되지만, 표시를 즉시 맞추려면 배포와 함께 실행 권장.
- **참고(의도된 동작)**: 자정 넘김 근무의 가산은 시작일 그룹에 귀속하므로, 한 달력일에 전날 시작 야간분 + 당일 근무가 겹치면 달력일 기준으로는 4h를 넘어 보일 수 있다(기존 일 한도·이월 규칙과 동일한 시작일 기준). 마이그레이션 BulkWriter는 라이브 편집과 경합 시 stale 값을 쓸 수 있으나, 다음 수정/삭제에서 서버가 재배분해 자동 교정된다(기존 마이그레이션과 동일 성격).
- 검증: lint·vitest(33 files/170 tests)·build 통과.

## 완성도 세부 평가 (claude/program-evaluation-refinement-nfjx9u, 2026-07-04)

전 소스 정적 분석 + 영역별 5개 병렬 심층 조사 + 로컬 검증 게이트 전체 재실행으로 완성도를 13개 영역으로 세분화 평가. 상세 근거·파일:줄·개선 로드맵은 **`docs/완성도-세부평가-2026-07-04.md`** 참조.

| 영역 | 등급 | 점수 | 영역 | 등급 | 점수 |
| --- | --- | ---: | --- | --- | ---: |
| 설계(아키텍처) | A | 95 | 성능(렌더/스케일) | B+ | 84 |
| 보안/권한 | A− | 92 | 오류 처리 | B+ | 85 |
| 기능 완성도 | A | 96 | 리팩토링/코드 품질 | A− | 91 |
| 데이터 관리 | B+ | 85 | 테스트/자동화 | A− | 89 |
| 최적화(비용) | A− | 90 | 관측성/운영 준비 | C+ | 72 |
| 처리속도(응답성) | B+ | 85 | 문서화 | A− | 90 |
| 안정성 | B+ | 84 | **종합** | **A−** | **88** |

- 기준 차이: 기존 "종합 99%"는 계획 기능 구현율, 이번 88점은 백업·관측성·렌더 확장성까지 포함한 **운영 준비도 절대평가** — 두 수치는 측정 대상이 다름.
- 2026-07-04 재검증: lint·vitest(33/170)·build·test:rules(23)·smoke:http·diff check 통과. 단 **`npm audit --audit-level=high`는 신규 undici advisory(dev 체인)로 현재 실패** — `npm audit fix`(비파괴)로 해소 가능.
- 최우선(P0~P1) 갭: ① audit fix ② **백업 체계 부재 + 데이터 초기화 안전장치 약함**(DataResetPanel "백업" 문구는 미구현 허위 표기, 삭제 목록에 staffAttendance 누락) ③ ErrorBoundary 전무 + auth-context 무한 로딩 위험 ④ schedules↔houseCoachShifts 동시 쓰기 레이스 창(락 비대칭) ⑤ ScheduleModal 서버 에러 삼킴 + 핵심 onSnapshot 에러 콜백 누락.
- 확인된 강점: 레이어 위반 0·`any` 0·TODO 0, 전 라우트 인증, 원자적 감사 로그, 락 삭제·이월 연 경계·공휴일 프록시·CSV 파서 등 과거 지적 사항 해소 재확인.
- **→ P0~P3 로드맵은 같은 브랜치에서 같은 날 구현 완료(아래 섹션). 위 갭 ①~⑤ 전부 해소됨.**

## 완성도 개선 P0~P3 적용 (claude/program-evaluation-refinement-nfjx9u, 2026-07-04)

세부평가 §15 로드맵을 커밋 4건(P0/P1/P2/P3)으로 구현. 상세 상태표는 평가 문서 §15.5 참조.

- **P0**: `npm audit fix`(undici high 해소, high 게이트 복구) · **데이터 초기화 안전장치**(타이핑 확인 "초기화" + 서버 재검증 + 3회/분 제한, 허위 "백업" 문구 제거, 삭제 목록을 `RESET_COLLECTIONS`에서 파생해 근태·캐시 누락 표기 해소) · **백업 수단**: `npm run backup:export`(Spark에서도 동작하는 전 컬렉션 JSONL 덤프) + `docs/deployment/firestore-backup.md`(PITR/예약 export 절차 — **실제 활성화는 운영자 1회 실행 필요**).
- **P1**: `app/error.tsx`+`global-error.tsx`(렌더 예외 복구 화면) · auth-context getDoc try/finally(영구 로딩 제거) · **house-coach-shifts에 `date-*` 락+레이트리밋 대칭 적용**(겸직 이중배정 레이스 봉합) — 이 과정에서 **실버그 발견·수정**: 비야간 신규 근무의 겹침 조회가 전날 시작 야간 근무를 놓침(조회 범위 항상 ±1일로, `docs/errors.md`) · `utils/scheduleErrorMessage`로 Schedule/HouseCoach 모달 서버 에러 사유 표면화 · 핵심 구독(schedules/todos/holidays/unitPrices/houseCoachShifts) onSnapshot 에러 콜백.
- **P2**: 죽은 의존성 4종 제거(jspdf·html2canvas·jspdf-autotable·@opentelemetry/api) + `optimizePackageImports` · CSV 대상자 등록 `saveClientsBatch` 200청크 전환 · `CalendarCell`+카드 3종 `React.memo`(+빈 버킷 단일 인스턴스, 셀 핸들러 useCallback) · **rules 하드닝**: users get을 본인·admin·활성 worker/coach 디렉터리로 축소(테스트 24개) · 스코프별 레이트리밋(비번 변경 5/분·초기화 10/분·리셋 3/분·계정 생성 120/분) · 부트스트랩 최초 admin 생성 감사 로그.
- **P3**: `utils/apiErrorStatus`로 18개 라우트 statusFor 중복 통합(+테스트) · `services/api-client`로 10개 서비스 토큰 헬퍼 통합 · `ScheduleWriteInput` DTO를 서버 검증·클라이언트 저장이 공유 · **overlap 서비스 조합 매트릭스 테스트**(허용 4쌍·차단 8쌍) · **훅 분리**: `useCalendarData`(UnifiedCalendar의 구독 6이펙트+visibleClientScope/holidaySet), `useClientCsvImport`(ClientList CSV 로직) — 동작 불변 이동 · `docs/errors.md` 운영 대장 가동.
- 미착수(사유): schedules 라우트 에뮬레이터 통합 테스트(하네스 신설 필요, 별도 작업), Sentry류 APM(DSN 시크릿 필요), PITR/예약 export 실제 활성화·measure 실측·원격 role smoke(운영 자격증명 필요 — 기존과 동일한 외부 의존).

## 회원가입 + 관리자 승인 (claude/user-signup-admin-approval-i1dupy, 2026-07-06)

관리자만 계정을 만들 수 있던 구조에 **자가 회원가입**을 추가. 가입 즉시 이용은 불가하며 **관리자 승인 후에만 로그인 가능**. **가입 시 역할 선택은 없음** — 서버가 항상 지원인력(worker)으로 생성하고 관리자가 승인하면서 역할을 조정한다(요청 본문의 역할 입력을 아예 받지 않으므로 admin 자가 가입은 구조적으로 불가).

- **가입 흐름**: `/signup`(공개 페이지, 이름·아이디·비밀번호만) → `POST /api/signup`(무인증) → Firebase Auth 계정을 **`disabled: true`** + `users` 문서를 `isActive: false, approvalStatus: "pending", roles: ["worker"]`로 생성 + 감사 로그(`user.signup.request`). 승인 전에는 Auth 자체가 disabled라 로그인 불가(로그인 페이지가 `auth/user-disabled`를 "승인 대기 중" 안내로 표시). 부분 실패 시 Auth/문서 롤백, 중복 아이디는 `login-id-taken` 409.
- **입력 검증**(`src/utils/signup.ts` + 테스트): 아이디 영문+숫자 3~20자, 비밀번호 ≥6자, 이름 ≤30자. 무인증 엔드포인트라 **이중 레이트리밋**(IP별 5/분 + 전역 30/분, `consumeScopedRateLimit` 재사용).
- **승인/거절**: `POST /api/admin/users/[uid]/approval` `{action: approve|reject, roles?}`(admin 전용, `approvalStatus == "pending"`만 허용). approve = Auth enable + `isActive: true, approvalStatus: "approved", approvedAt/By` + **roles를 보내면 역할 조정**(normalizeRoles, 생략 시 worker 유지). reject = **Auth 계정·문서 삭제**(아이디 재사용 가능). 각각 감사 로그(`admin.signup.approve`/`admin.signup.reject`). UI는 설정→계정 관리 상단 "가입 승인 대기" 섹션 — 행마다 "승인할 역할" 칩을 조정한 뒤 승인/거절, pending은 활성/비활성 목록에서 제외.
- **데이터 모델**: `AppUser.approvalStatus?: "pending"|"approved"` — 관리자 생성·레거시 문서는 필드 없음 = 승인됨(마이그레이션 불필요). 자가 가입은 본인이 비밀번호를 정했으므로 `mustChangePassword` 미설정. Firestore rules 변경 없음(가입/승인 모두 Admin SDK 서버 경계, 클라이언트 `users` write는 기존대로 차단·pending 문서는 isActive=false라 디렉터리 쿼리에도 안 잡힘).
- `smoke:http`가 `/signup`도 점검. 검증: lint·vitest(36 files/202 tests)·build·smoke:http 통과.

## 주거코치 격일제 근무표 + 급여 계산 (claude/residential-coach-schedule-payroll-sygg62, 2026-07-07)

주거코치는 야간 격일 근무(예: 20:00~익9:00)라 일반 규칙이 안 맞아 운영 엑셀로 따로 관리하던 근무표·급여를 앱으로 이식. **엑셀 산식과 원 단위 일치**가 목표(2026-07 실측치 픽스처로 고정). 연차 "부여" 계산(입사일·회계연도 비례·정산 — 엑셀 연차/시간계산 시트)은 다음 단계.

- **데이터 모델**: `HouseCoachShift`에 `dayType`(work/weeklyRest/annualLeave/education — 없으면 work), `shiftCode`(프리셋 표시용), `nightBreakMinutes`(휴게 중 야간대 22~06시 배치분), `educationMinutes` 추가. 마커(주휴/연차/교육)는 시간 없는 하루 기록이지만 orderBy(startTime) 쿼리 누락 방지를 위해 startTime/endTime="00:00"으로 저장. 신규 `settings/houseCoachConfig` = 근무 코드 프리셋(`HouseCoachShiftPreset[]` — 코드·시간·휴게·야간대 휴게) + 코치별 파라미터(`coachParams: {dailyContractHours(7/7.5/8h 등), weeklyRestEligible}`).
- **격일제 계산 규칙**(`src/utils/coachPayroll.ts` — 순수): 연장 = 근무 1건 8h 초과분. 야간 = 22~06 겹침 − nightBreakMinutes(같은 시간대라도 N10 야간 5h vs M10 8h — 휴게 배치가 좌우). **휴일 = 시작일 귀속**(시작일이 공휴일이면 근로 전체가 휴일근로, 전날 시작 야간분은 0 — 엑셀 공N 코드와 동일). **일요일은 휴일 아님**(주거코치만 변경 — 돌봄코치/일용근로는 기존 일요일 가산 유지). 레거시 문서 호환: breakMinutes 없으면 60분, nightBreak 없으면 0(기존 계산과 동일 → 마이그레이션 불요, 과거 월 정밀 재계산이 필요하면 그리드에서 프리셋 재지정).
- **월급여 8개 항목**(`summarizeCoachPayroll`): ①기본급=Σ근로×시급 ②연장 ③야간 ④휴일근로(각 ×ceil(시급×0.5), 근무 1건 단위 반올림 합산 — 엑셀 동일) ⑤주휴수당=min(근로+(연차일+공휴일수)×소정근로, **174h 캡**)×ceil(시급×0.2) — `weeklyRestEligible`(주 15h 미만 대체인력 제외)만 ⑥유급휴일수당=공휴일수×소정근로×시급 — 근무 여부 무관 ⑦연차수당=연차일×소정근로×시급(**원 단위 올림**) ⑧추가급여=교육·회의 시간×시급. 시급은 기존 monthlyRates(payroll 스코프) 공유. 엑셀 2026-07 실측 픽스처(코치 A 2,834,062 / B 3,082,559 / E 363,640 / F 3,643,196·174h캡·근무단위 반올림) 테스트로 고정(`coachPayroll.test.ts`).
- **서버 경계**: `/api/house-coach-shifts`에 dayType 분기 검증 + **같은 코치·같은 날 마커 1건, 주휴·연차 날 근무 배정 차단**(`house-coach-day-conflict` 409, 교육은 근무와 공존 허용). 겹침 검사는 work만 대상. 신규 `/api/house-coach-config`(PUT admin, 스키마 검증+감사 로그 `settings.houseCoachConfig.update`). rules: `settings/houseCoachConfig` 읽기를 admin/staff/coach로 확대(쓰기 서버만, rules 테스트 25개). `reportCache` payroll 캐시에 **schemaVersion** 도입(구 스키마 자동 무효화 — summary 구조 변경 시 올릴 것) + `summary.monthHolidayDates`(유급휴일·주휴 계산용, 클라이언트에서 coachParams·시급과 함께 적용하므로 config 변경은 캐시 무효화 불요).
- **UI**: 설정→운영→**"주거코치 근무표"** 탭(staff 접근 가능) — 엑셀형 그리드(행=코치, 열=날짜), 셀 클릭 팝오버로 근무 코드/주휴/연차 즉시 지정, 공휴일 시작 근무는 "공" 접두 빨간 칩, 행 끝 집계, admin 전용 근무 코드·코치 파라미터 편집 섹션(`HouseCoachRosterPanel`). `HouseCoachModal`에 유형 선택+프리셋 선택(수동 수정 시 코드 해제)+야간대 휴게 입력. 급여명세서 탭에 **주거코치 월급여 섹션**(8개 항목+총급여, CSV에도 섹션 추가), 기존 표·카드에 연장가산 열 추가. 달력 카드/아젠다에 코드 배지·마커 스타일(주휴 하늘/연차 초록/교육 호박).
- **근로자의날(5/1)**: 관공서 공휴일이 아니라 정부 API에 없음 — `fetchAndSaveHolidays`가 자동 upsert(isManual). 엑셀과 동일하게 휴일근로·유급휴일수당 대상.
- 참고(의도된 미처리): 지정 주휴일에 실제 근무하는 경우의 휴일가산은 엑셀도 미처리라 동일하게 미처리 — 대신 그리드/서버가 주휴+근무 동시 지정을 차단한다. 주휴수당은 엑셀의 시간비례 간이식(174h 캡×시급 20%)을 그대로 따른다(일반적 "주 개근 8h×시급" 방식과 다름).
- 검증: lint·vitest(37 files/219 tests)·build·test:rules(25)·smoke:http·`git diff --check` 통과.

## 고령 사용자·엑셀 전환 사용성 개선 (claude/usability-elderly-users-igjmk3, 2026-07-07)

주 사용자(고령 지원인력)와 엑셀에 익숙한 사회복지사 30명의 적응 장벽을 코드 수준에서 평가한 뒤 P0~P2 로드맵을 구현. 평가 결론: 목록(아젠다) 뷰·모달 폼·하단 탭은 이미 고령 친화적이나, 토스트·글자 크기 접근성·드래그 전용 이동·CSV 엄격성·패턴 동선 분리가 취약.

- **토스트**(`app/layout.tsx`): top-right 3초 → **top-center 6초(오류 8초)** + text-base + max-w-[92vw].
- **글자 크기 접근성**: `ui/FontSizeMenu`(헤더 "가+" 버튼 → FontSizeControl 팝오버, 모든 화면에서 접근 가능 — 기존 대시보드 하단 배치는 유지). ScheduleCard의 `text-[10px]`/`text-[9px]` 고정 px 배지를 **rem 기반 `.schedule-badge`/`.schedule-warning`**(globals.css)으로 전환해 폰트 스케일에 함께 확대. **calendar-print.ts의 인쇄 축소 선택자도 `.text-\[10px\]` → `.schedule-badge`로 동기화**(인쇄 8.5px 유지).
- **ScheduleModal 인라인 에러 + 날짜 편집**: 검증 오류를 토스트 대신 필드 옆 `.form-error` + `aria-invalid`로 고정 표시(입력 오류는 한 번에 모두 표시), 서버 실패 사유는 모달 하단 배너로 유지. **날짜가 읽기전용 → date input**으로 변경(수정 모드에서 날짜를 바꾸면 이동 안내 문구) — 드래그 없이 근무 이동 가능, 서버 POST는 기존/새 날짜 양쪽 락·캐시·가산 재배분을 이미 지원.
- **CSV 관용성**(`utils/csv-parser.ts`): 계정/대상자/패턴 모두 **헤더 열 순서 무관 매칭**(필수 열 이름만 요구, 추가 열 무시, 패턴 메모는 선택), **한글 역할명 허용**(관리자/사회복지사/지원인력/주거코치 ↔ 영문 코드 혼용), `generateParseErrorReport`(BOM CSV) + `settings/CsvErrorList`(공용 오류 표시, 6건 이상이면 "오류 전체 다운로드") — 계정/대상자/패턴 3개 패널에 적용. 단가 엑셀 업로드는 `alert()` → 인라인 오류 배너 + toast로 통일, ✏️🗑️ 이모지 버튼 → "수정"/"삭제" 텍스트 버튼.
- **달력 빈 화면**: 대상자 미선택 시 안내 확대 + **"전체 대상자 표시" CTA 버튼**(48px)으로 전 대상자 선택.
- **패턴 동선**: PatternList 상단에 "만들기≠적용" 안내 배너 + **"달력에서 적용하기" 링크**, 패턴 추가 성공 토스트에 적용 위치 안내.
- **용어 도움말**: `ui/HelpTip`(탭/클릭 토글 "?" 팝오버 — hover title 불가 터치 대응). SummaryPanel(가산/이월/확장형)과 ClientList 한도 폼(복지부 바우처/이월 설정/확장형)에 배치.
- **급여표 반응형**(`PayrollPanel`): overflow-x 래퍼 + min-w-[640px] + **직원 열 sticky 고정**(sticky 셀은 불투명 bg-muted/bg-card).
- **승인/설치 안내**: 로그인 `auth/user-disabled` 문구를 "승인되면 같은 아이디로 바로 로그인" 안내로 개선, 일반 실패 문구에 아이디 형식 힌트. InstallPrompt iOS 안내에 공유 아이콘 SVG 그림 추가.
- **첫 로그인 안내**: `onboarding/WelcomeGuide`(대시보드 마운트, 역할별 3장 슬라이드 — worker용/편집자용, localStorage `welcomeGuideSeen` 1회).
- **localStorage 키 추가**: `welcomeGuideSeen`.
- 검증: lint·vitest(36 files/206 tests)·build·smoke:http 통과.

## 엑셀 전환 격차 해소 (claude/usability-elderly-users-igjmk3, 2026-07-07)

엑셀 근무표 워크플로(시트 복사·붙여넣기 일괄 입력·엑셀 가공·Ctrl+Z·매트릭스 보기)와의 격차를 분석 후 해소. 하드 검증(겹침·한도)·다중 선택 일괄 수정·자유 텍스트 검색·동시 수정 버전 체크는 의도적으로 범위 외.

- **엑셀 저장(내보내기)**: 달력 툴바 "엑셀 저장" — 현재 월+필터의 근무(+주거코치 레이어 켜짐 시 포함)를 BOM CSV로 다운로드(`utils/scheduleExport.ts` `buildScheduleCsv`, 열: 날짜/요일/구분/대상자/서비스/지원인력/시작/종료/익일종료/시간/가산/메모). 월·목록·표 뷰 공통 노출.
- **지난달 복사**: 툴바 "지난달 복사"(월 뷰, 대상자 선택 필수) → `MonthCopyPanel`. 지난달 근무를 **같은 주차·같은 요일**로 이번 달에 전개(`utils/monthCopy.ts` `mapDateByWeekAndDow`/`buildMonthCopyPlan`). 주차 소멸(5주차)·공휴일 제외(옵션)·겹침은 건너뛰고 미리보기(대상자별 건수/충돌/제외) 후 `saveSchedulesBatch`. 시니어 공휴일 자동 카운트 행은 복사 제외. 하드 한도(시니어 일3h·돌봄코치 연간)는 패턴 적용과 동일하게 사전 검사.
- **근무 CSV 가져오기**: 툴바 "가져오기"(월 뷰, admin/staff — staff는 담당 대상자 목록만 전달) → `ScheduleImportPanel`. `parseSchedulesFromCSV`(csv-parser.ts, 열 순서 무관, 날짜 `2026.7.6`·시간 `9:00` 관용 정규화, 야간근무/메모 선택) + 템플릿 다운로드 + 45일 span 사전 검사 + **겹침 사전 검사**(기존 ±1일 fetch, 겹침 행은 앰버 배너로 제외 표시) → 미리보기 → `saveSchedulesBatch`.
- **삭제 되돌리기**: ScheduleModal 단건 삭제 토스트에 "되돌리기"(8초, 스냅샷 재저장 — 서버 재검증), 이달 삭제 토스트에 "되돌리기"(10초, `saveSchedulesBatch`+`saveTodosBatch` 재등록).
- **매트릭스(표) 뷰**: 뷰 토글 3번째 "표"(worker-only 제외) — 행=지원인력/대상자(토글, localStorage `calendarMatrixAxis`), 열=1~말일, 셀=압축 시간(`9-12`, 익일 `22-8+`) 카드(클릭=편집), 행 끝 합계(실근무+가산). `utils/matrix.ts` `buildScheduleMatrix`/`compactTimeRange`, `MatrixView.tsx`(첫 열 sticky+overflow-x). `calendarViewMode`에 `"matrix"` 추가.
- **localStorage 키 추가**: `calendarMatrixAxis`.
- 검증: lint·vitest(39 files/231 tests)·build·smoke:http 통과.

## 관리자 세팅·운영 사용성 개선 (claude/usability-elderly-users-igjmk3, 2026-07-08)

관리자 관점 평가(초기 세팅 여정 + 반복 운영) 후 P0~P2 구현. 핵심 발견: ① 신규 대상자는 `assignedStaffIds: []`라 배정 전엔 근무 등록이 불가한데 화면 안내가 없었음(배정 UI도 계정 탭 단방향) ② 급여·자부담 시급이 매월 전면 재입력 ③ 가입 승인 대기를 발견할 수단 부재 ④ 연차 부여값이 로컬 상태라 미저장.

- **양방향 배정**(P0): `ClientList` 편집기의 담당자 표시를 admin은 **체크박스 편집**(사회복지사/지원인력 역할별)으로 전환 — 저장 시 `assignedStaffIds` 포함(admin만, staff는 읽기 전용 유지). ScheduleModal은 배정 0명 대상자 선택 시 인라인 안내("설정→대상자에서 담당 인력 지정"), 대상자 신규 추가 토스트에도 배정 필요 안내.
- **개요 탭 "지금 처리할 일"**(P0): `SettingsOverview` 상단에 앰버 경고 카드 — 승인 대기 N명 / 담당 인력 0명 대상자 N명 / 올해 공휴일 0건 / 이번 달 기본 시급 미설정 / 올해 단가표 0건. 각 카드 클릭 시 해당 탭 이동, 첫 스냅샷 전엔 미표시(오탐 방지). payroll 시급 확인용으로 `subscribeMonthlyRate` 구독 추가.
- **대시보드 승인 대기 알림**(P0): `dashboard/PendingApprovalsCard` — admin 전용, 대기 >0일 때만 렌더, 클릭 시 localStorage `settingsTab=accounts` 세팅 후 /settings 이동.
- **전월 값 불러오기**(P1): `monthly-rate.service.fetchMonthlyRate`(getDoc) + `useMonthlyRateSheet`에 `isEmpty`/`loadPreviousMonth` — `RateControlBar` 버튼(이번 달 비었을 때만 노출), 급여·자부담 공통. 불러온 뒤 기존 저장 버튼으로 확정.
- **연차 부여값 저장**(P1): `settings/staffLeaveEntitlements` 문서 `{entitlements: {staffId: days}}` — `/api/staff-attendance` **PUT**(admin, 0~366 검증, users 문서 확인, 감사 로그 `settings.staffLeaveEntitlement.update`). `StaffAttendancePanel` 구독+저장 버튼(dirty 가드), settings 읽기는 rules상 admin 전용이라 적합.
- **단가표 전년도 복사**(P1): `fetchUnitPricesByYear` + RateTablePanel "전년도 복사" 버튼(기존 데이터 있으면 confirm 후 추가 복사).
- **감사 로그 필터**(P2): `AuditLogPanel` 텍스트 검색(이름·내용·resourceId) + 유형 select(액션 접두어 매칭) — 로드된 최근 100건 내 클라이언트 필터.
- **근태 비활성 포함**(P2): 직원 드롭다운에 "비활성(퇴사) 직원 포함" 체크(이름에 "(비활성)" 표기) — 퇴사자 과거 근태 조회 가능.
- **setup 안내**(P2): /setup 비밀키 필드에 `SETUP_BOOTSTRAP_SECRET` 획득처(배포 담당자) 설명.
- **연말 전환 체크리스트**(P2): `docs/운영-연말전환-체크리스트.md` — 공휴일/단가표(전년도 복사)/1월 시급(전월 불러오기)/대상자 한도·이월/연차 부여/패턴/백업 순서 정리.
- 검증: lint·vitest(39 files/231 tests)·build·smoke:http 통과.

## 3개 브랜치 통합 병합 (claude/merge-branches-conflict-review-ibw24p, 2026-07-08)

`residential-coach-schedule-payroll-sygg62`(주거코치 근무표+급여) → `usability-elderly-users-igjmk3`(사용성 3차) → `app-usability-older-users-br332m`(근무표 UI 사용성 P0~P1) 순으로 master 기준 순차 병합. 세 브랜치 모두 같은 시점(cd1a089)에서 분기해 겹치는 파일이 많아 아래와 같이 충돌을 해소했다.

- **감사 로그**(auditLog/auditLogView): `settings.houseCoachConfig.update`(sygg62)와 `settings.staffLeaveEntitlement.update`(igjmk3) 신규 액션·빌더·라벨을 모두 병존.
- **온보딩 가이드 중복**: igjmk3 `WelcomeGuide`(welcomeGuideSeen)와 br332m `FirstRunGuide`(onboardingSeen)가 같은 목적(첫 로그인 1회 안내) — 병합 기능 전체(근무 추가 버튼·"?" 용어 도움말)를 안내에 포함하는 **FirstRunGuide만 채택, WelcomeGuide 삭제**. localStorage 키는 `onboardingSeen`. igjmk3의 `PendingApprovalsCard`는 유지.
- **용어 도움말 2계열 병존**: igjmk3 `HelpTip`(자유 텍스트)과 br332m `InfoTip`(+`constants/glossary.ts` 용어사전, `GlossaryModal`) — 같은 위치에 겹친 곳은 용어사전 정의로 충분하면 InfoTip, 입력 필드 안내가 더 구체적이면 HelpTip(예: ClientList 이월 설정의 시작월/시작값 안내). 후속 과제: HelpTip 사용처를 GLOSSARY로 이관해 단일화 가능.
- **ScheduleModal/HouseCoachModal 인라인 오류**: 양쪽이 각자 구현 — igjmk3 쪽(날짜 date input 편집·필드별 오류 해제·role="alert"·배정 0명 안내)을 기준으로 통합하고, HouseCoachModal은 sygg62의 유형(dayType)·프리셋 구조에 br332m의 errors 상태(필드 인라인+form 배너, catch를 setErrors로) 패턴을 이식.
- **UnifiedCalendar**: matrix 뷰(igjmk3)와 용어사전 모달·복사 모드 토글·근무 추가 버튼(br332m) 병존. 빈 달력 CTA는 "대상자 선택하기"(필터 열기, br332m) + "전체 대상자 표시"(igjmk3) 두 버튼 병렬.
- 검증: lint·vitest(41 files/255 tests)·build·test:rules(25)·`git diff --check` 통과. (tsc 전수 검사에서 보이는 테스트 픽스처 타입 오류 6건은 master에도 동일하게 존재하는 기존 사항 — 게이트 미포함.)

## 대상자별 자정 기준 가산 분할 정산 (claude/night-shift-surcharge-split-wis4uy)

활동지원·자부담 야간가산 일 4h 캡은 자정 넘김 근무를 "시작일 합산"으로 인정한다(예: 토 10:00~일 07:00 → 토 야간 1h + 일 3.5h = 4.5h → **시작일 캡 4h**). 그런데 특정 대상자는 00시에 근무를 끊어 **토요일 야간 1h + 일요일 3.5h = 4.5h**로 각 날짜에 따로 계산해야 한다. 달력에 근무를 쪼개 넣으면 근무가 많아 보여 불편하므로, **대상자 설정 플래그로 계산만 자정 기준 날짜별로 분할**한다(달력 카드는 그대로 1건).

- **데이터 모델**: `Client.splitBonusAtMidnight?: boolean`(설정) + `Schedule.splitBonusAtMidnight?: boolean`(저장 시 서버가 대상자 설정에서 denormalize — clientName/bonusHours와 동일 패턴, 형제 재배분·명세서·삭제 복원이 클라이언트 문서 없이 동작하게 함).
- **순수 로직**(`utils/workCalculation.ts`): `WorkCalcInput`/`TypeADayBonusSchedule`에 `splitBonusAtMidnight?` 추가. 신규 `calcSegmentBonuses`(세그먼트별 가산)로 리팩터. `calcWork`는 split이면 **날짜별로 4h 캡을 따로** 적용(off면 종전 시작일 합산 캡). `allocateTypeADayBonusMinutes`는 근무별 가산을 "배분 단위(unit)"로 펼쳐 (근무자|날짜) 그룹에 배분 — split 자정 넘김 근무는 시작일·익일 두 그룹에 걸치며(한 scheduleId가 두 그룹), 익일 세그먼트는 그 날짜에 시작하는 형제 활동지원과 **일요일 캡을 공유**한다.
- **서버 경계**(`api/schedules/route.ts`): 저장 시 `client.splitBonusAtMidnight`를 문서에 denormalize + `calcWork`에 전달. 가산 재배분 그룹 수집(`typeAUnitGroupKeys`)과 형제 members 필터를 **시작일+익일** 기준으로 확장(POST·DELETE 모두), DELETE 조회 범위를 ±1일로 넓혀 자정 분할 형제(전날 시작 야간/익일 시작 근무)를 포함. `typeABonusGroupKey`는 `typeAUnitGroupKeys`로 대체.
- **자부담 명세서**(`utils/selfPay.ts`): 실시간 재계산이 문서의 split 플래그를 반영(allocateTypeADayBonusMinutes가 자동 처리) + `calcSelfPayEntry` fallback도 플래그 전달.
- **UI**: 설정→대상자 편집 활동지원 영역에 "자정 기준 가산 분할" 체크박스(+HelpTip). ScheduleModal 계산 미리보기가 선택 대상자의 플래그를 반영.
- **⚠ 배포 권장 단계**: 대상자 설정을 켠 뒤 **`npm run migrate:midnight-split`**(`--dry-run` 지원) 실행 — split 대상자의 기존 근무에 플래그 denormalize + bonusHours 재계산 + 영향 월 자부담 캐시 무효화. 미실행 시 기존 근무는 다음 수정/삭제 때 서버가 자동 재배분하지만, 요약 표시를 즉시 맞추려면 실행 권장.
- **참고(의도된 동작)**: split off(기본)는 종전 동작과 완전 동일(회귀 없음). 자정 넘김 가산의 시작월 귀속(bonusHours 저장값은 근무 시작일=문서 date 기준)은 유지 — 월 경계에서 일요일분이 다음 달로 넘어가진 않는다(가산 금액 정합이 목적, 월 귀속은 종전 규칙 유지).
- 검증: lint·vitest(workCalculation/selfPay/clientMutation 포함, 자정 분할 시나리오 테스트 추가)·build 통과. (test:rules는 규칙 변경 없음 — 에뮬레이터 필요.)

## 달력 지원인력별 색 표시 토글 (claude/night-shift-surcharge-split-wis4uy)

근무 카드는 서비스별 색이 기본이나, 누가 언제 근무하는지 한눈에 보려는 요청으로 **"인력색" 토글**을 추가했다. 켜면 카드를 서비스 대신 **지원인력(근무자)별 색**으로 칠한다(달력 월/아젠다/매트릭스 공통).

- **순수 헬퍼**(`utils/workerColors.ts` + 테스트): 20색 팔레트 + `buildWorkerColorMap`(근무자 id 정렬 후 순서대로 배정 — 같은 명단이면 항상 같은 색, 팔레트 초과 시 순환) + `getWorkerColor`(맵에 없는 퇴사자 등은 id 해시로 안정 색) + `resolveScheduleCardColors`(서비스 모드=Tailwind 클래스, 인력 모드=inline hex를 통일 반환). 서비스 색은 JIT 리터럴 클래스라 유지, 인력 색은 런타임 배정이라 inline style.
- **적용**: `ScheduleCard`·`AgendaView`·`MatrixView`가 `resolveScheduleCardColors` 공유. `workerColors?: Map` prop이 있으면 인력색, 없으면 서비스색(기존 동작). `UnifiedCalendar`가 `workers` 명단으로 맵을 만들어 월(CalendarCell)·아젠다·매트릭스·드래그 오버레이에 전달.
- **UI**: 툴바 "인력색" 토글 버튼(worker 본인 화면 제외 — 자기 근무만 보여 무의미), localStorage `calendarColorBy`("service"|"worker") 영속. 범례는 인력색 모드에서 **현재 화면에 표시 중인 근무자 이름+색 스와치**로 바뀐다(서비스 모드는 기존 ServiceLegend).
- **localStorage 키 추가**: `calendarColorBy`.
- 검증: lint·vitest(workerColors 테스트 추가)·build·smoke:http 통과.

## 달력 색상·현황 도킹·당월만 표시·월 경계 분할 (claude/calendar-colors-display-63msj7, 2026-07-10)

- **서비스 색상 변경**(`constants/index.ts` — 홈/달력/설정/범례/인쇄 공통 반영): 자부담을 눈에 띄는 **빨강**(red-600 배지 / red-50 카드 / #EF4444)으로, 빨강과의 혼동을 피해 시니어는 **회색**(기존 자부담 회색 계열: gray-500 / #9CA3AF), 돌봄코치는 **남색**(indigo-800 / indigo-50 / #3730A3)으로 변경. SERVICE_COLORS·SERVICE_COLOR_STYLES accent 동기 유지, 배지 대비 ≥4.5:1(red-600 4.8:1).
- **현황 패널 도킹 + 사회복지사 기본 열림**: 데스크톱(md+)에서 현황(SummaryPanel)을 오버레이 대신 **달력 오른쪽에 도킹**(backdrop 없음 — 달력을 편집하면서 현황 변화를 실시간 확인). staff는 기본 열림, 툴바 "현황" 버튼이 토글로 바뀌고 localStorage `calendarSummaryOpen`으로 영속(저장값 우선, 자동 열림은 md+에서만 — 모바일은 기존 오버레이+backdrop 유지). 인쇄는 종전대로 달력만(no-print + 별도 인쇄 창).
- **달력 당월만 표시**: 월 뷰의 지난달 말일·다음달 초일 셀은 날짜 숫자만 흐리게 남기고 근무/할일/주거코치 카드를 렌더하지 않음(`CalendarCell`). 인쇄(buildAndPrintCalendar)가 셀 innerHTML을 복제하므로 인쇄에도 자동 반영.
- **월말 익일 근무 월 단위 분할**(`utils/monthlyAttribution.ts` + 테스트): 자정 넘김 근무가 월 경계를 넘으면 실근무(hours)를 **00시 기준으로 나눠 각 월에 귀속** — 월 한도 정합. 적용처: 현황 대상자별 사용/잔여, 활동지원 이월(`calcActiveSupportCarryover`), 다음달 이월 예상, 돌봄코치 연간(연 경계 분할). 안분은 자정 앞/뒤 raw 분 비율(활동지원·자부담은 휴게 공제가 없어 정확한 자정 분할, 두 구간 합 = 저장 hours 보장). SummaryPanel은 ±1일 포함 구독 전체를 받아 지난달 말일 시작 근무의 이월(00시 이후) 구간도 이번 달에 반영한다.
- **의도적 미변경**: 저장 문서(date)·달력 카드 표시·가산(bonusHours) 월 귀속·건수·방문비용, 급여/자부담 명세서, 근무자별 실적·지원인력 "내 근무 현황"은 종전대로 시작일 달 귀속(급여 월 귀속 관행과 서버 저장값 유지 — 대상자 월 한도 계산에만 분할 적용).
- **인력색 모드 배지 = 서비스 색 유지**(`resolveScheduleCardColors`): 인력색을 켜도 서비스 약어 배지(활/자/요…)는 서비스 색을 유지 — 카드 바탕·강조선(인력색)으로 "누가", 배지 색으로 "무슨 서비스"를 동시에 구분(월/아젠다/매트릭스 공통).
- **할일 카드 색**: 대상자 1명만 선택된 월 뷰에서는 할일 대상자별 색을 끄고 공통(호박색)으로 표시(`TodoCard.colorByClient`), 범례 표기도 "할 일"로 단순화.
- **localStorage 키 추가**: `calendarSummaryOpen`.
- 검증: lint·vitest(43 files/300 tests)·build·smoke:http·`git diff --check` 통과.

## 할일 담당 대상자 제한 + 주거코치 근무표 그리드 업로드 (claude/schedule-auto-fill-client-akfzxc, 2026-07-10)

- **할일 추가 대상자 제한**(`TodoModal`): 근무 모달과 동일하게 사회복지사(관리자 아님)는 담당 대상자(`assignedStaffIds`)만 선택 가능하도록 대상자 드롭다운을 `availableClients`로 좁힘(admin은 전체 + "센터 공통"). 저장 시 `isAssignedToClient` 재검증은 종전대로 유지.
- **주거코치 근무표 엑셀 그리드 업로드**: 화면 근무표와 같은 "행=코치, 열=날짜" CSV를 한 번에 등록.
  - **파서**(`utils/csv-parser.ts` `parseHouseCoachRosterCSV` + 테스트 `houseCoachRoster.test.ts`): 첫 행 `코치` + 날짜열(`1` 또는 `1(수)` 형태 허용, 월 범위 밖 열은 무시), 각 행 코치명 + 셀. 셀 해석 = 근무 코드(프리셋 매칭, 표시용 `공` 접두 자동 제거)·`주휴`/`연차` 마커·`교육N`(N시간). 알 수 없는 값/미등록 코치는 날짜와 함께 오류 목록.
  - **템플릿**(`generateHouseCoachRosterTemplate`): 해당 월의 코치 이름·날짜(요일 포함) 열을 미리 채운 BOM CSV — 관리자는 칸만 입력.
  - **UI**(`HouseCoachRosterImportPanel` + `HouseCoachRosterPanel` 헤더 "양식"·"가져오기" 버튼): 파일 → 형식/코드 검증(`CsvErrorList`) → **이미 배정된 칸(같은 코치·같은 날)·파일 내 중복은 건너뜀**(재업로드 시 기존 배정 보존) → 코치별 칸 수 미리보기 → `saveHouseCoachShiftsBatch`(200칸 청크). 서버 검증(겹침·마커 충돌·겸직 이중배정)은 기존 경계 그대로 재사용.
- **달력 기본 표시 단순화**: 달력 레이어 기본값을 **근무·할일만**으로(주거코치 off — 툴바에서 필요할 때 켬). 주거코치 레이어를 켜도 달력에는 **실제 근무(누가 몇시~몇시)만** 표시하고 주휴/연차/교육 마커는 제외(`filteredCoachShifts`가 `dayType === "work"`만 통과 → 월/아젠다/범례/엑셀 저장 공통). `HouseCoachCard` 근무 카드는 코드 대신 **시작~종료 시간**(자정 넘김 `+`) 표시.
- 검증: lint·vitest(44 files/310 tests)·build·smoke:http 통과.

## 세션 실행취소(수정 되돌리기, A+) (claude/schedule-auto-fill-client-akfzxc, 2026-07-10)

근무·할일을 **수정**할 때 편집 직전 스냅샷을 세션 스택에 쌓아 **여러 단계 되돌리기**를 지원(방안 A+). 새로고침하면 사라지는 세션 한정이며, 되돌리기는 서버 쓰기 경로(`/api/schedules`·`/api/todos`)를 그대로 거쳐 겹침·한도·가산이 재검증된다.

- **캡처**: `ScheduleModal`/`TodoModal`에 옵셔널 `onEdited(before)` 추가 — 수정(edit) 성공 시에만 편집 직전 문서(`state.data`, 무손실 전체) 전달. 추가(create)·삭제(delete)는 스택 제외(삭제는 기존 토스트 되돌리기 유지).
- **스택**: `UnifiedCalendar`의 `undoStack`(세션 state, 상한 50). `handleUndo`가 맨 위 항목의 직전 상태를 `saveSchedule`/`saveTodo`(같은 id)로 복원. 낙관적 pop 후 실패 시 스택 복구 + 사유 토스트(`scheduleErrorMessage`). stale 스냅샷이 현재 규칙에 어긋나거나 대상이 삭제됐으면(`schedule-not-found`) 실패로 알림.
- **UI**: 툴바 "실행 취소 (N)" 버튼(스택 있을 때만, `canWrite`) + **Ctrl/⌘+Z** 단축키(입력 포커스·모달 열림 시 무시해 텍스트 편집 취소와 충돌 방지).
- **한계(설계상)**: 세션 한정(새로고침 시 소멸), 같은 근무 1건을 다른 사용자가 동시 수정하면 옛 스냅샷이 상대 최신본을 덮을 수 있음(서로 다른 대상자·문서는 무관). 영구·다사용자 이력이 필요하면 방안 B(버전 이력) 별도.
- 검증: lint·vitest(44 files/310 tests)·build·smoke:http 통과.

## 자동 근무표 제안 — 활동지원 바우처 + 주거코치 연차 자동배치 (claude/auto-recommendation-scheduling-9fd7gc, 2026-07-10)

기존 "자동 배치 추천"(`utils/workerSuggestion.ts`)은 근무 1건을 누구에게 배정할지만 돕는 단건 추천이었다. 월 단위 바우처 최적화와 주거코치 연차 백필을 추가.

- **활동지원 바우처 자동 조정 제안**: 동선 2단계 — ① 먼저 **패턴 적용/지난달 복사**로 그 달 근무표를 채운 뒤 ② 달력 툴바 **"바우처 제안"** 버튼으로 현재 로드된 근무를 바우처(**시간=활동지원, 금액=장기요양**)와 대조해 부족/잔여 계산 + 조정 제안.
  - `utils/patternDeviation.ts`(신규): `getPatternSlotsForMonth`·`buildAdjustmentChecker`·`isScheduleAdjusted`·`extractAdjustmentTemplates`. 스키마 변경 없이 "패턴과 다른(조정된) 근무"를 동적 판정. 과거 근무의 조정을 (요일·시간·인력) 단위로 집계(공휴일 정보 불필요).
  - `utils/voucherAutoFill.ts`(신규): `buildVoucherFillPlan` — 대상자별 시간/금액 잔여 계산(`clientLimits`/`carryover`/`monthlyAttribution` 재사용, 금액은 `lookupUnitPrice` 복제) + 과거 조정 템플릿을 겹치지 않는 빈 날짜에 그리디 배치(초과 안 함) + 초과 시 **조정된 근무만 뒤쪽(말일)부터** 축소(패턴 보존). 과거 조정 이력 없으면 `noHistory`로 표시하고 자동 추가 안 함.
  - `calendar/VoucherAutoFillPanel.tsx`(신규): MonthCopyPanel 구조 미러 드로어. `saveSchedulesBatch`(추가)+`deleteSchedulesBatch`(축소). 단가표 자체 fetch.
  - **조정 근무 굵은 테두리 강조**: `ScheduleCard`/`CalendarCell`/`AgendaView`/`MatrixView`에 `adjustedScheduleIds`(=`buildAdjustmentChecker` 결과) 전달 — 월/아젠다/매트릭스·인쇄 공통 `border-2 border-slate-800`.
- **주거코치 연차 자동배치(52h·조 단위)**: 근무표 초안 + 연차 날짜를 넣으면 비는 근무를 **같은 조(team) 안에서** 주 52h 이내 최소부하 코치에게 자동 배정.
  - `HouseCoachPayParams.teamId?`(신규) — 대체는 같은 teamId끼리만(2주택×2조, 각 조 남/녀 2명). config UI(`HouseCoachRosterPanel` ConfigEditor)에 "조(팀)" 열, `/api/house-coach-config`에 teamId 검증. 미설정 코치는 대체 풀 제외.
  - `utils/coachAutoRoster.ts`(신규): `weekKey`(월~일 ISO 주), `buildWeeklyLoad`(`calcCoachShiftHours` 실근로 합산), `buildCoachBackfillPlan` — 연차 코치 근무 삭제+연차 마커, 같은 조에서 그 주 근로 최소자(동률 시 전날 야간 회피) 우선 배정, 겹침·주 52h 초과·조 미설정이면 `uncovered`(빈칸) 경고.
  - `settings/CoachAutoRosterPanel.tsx`(신규): 연차 입력 → 대체/빈칸/52h 미리보기 → `deleteHouseCoachShiftsBatch`+`saveHouseCoachShiftsBatch`. 서버(`/api/house-coach-shifts`) 겹침·마커충돌·겸직 이중배정 검증 상속.
- **의도적 후속(미착수)**: 서버측 주 52h 하드 가드(현재 클라이언트 미리보기 가드만), 격일제 전용 주 기준(현재 월~일), 활동지원 과거 학습 lookback 개월수 조정.
- 검증: lint·vitest(47 files/326 tests)·build·smoke:http·`git diff --check` 통과.

### 바우처 3종 확장 + 초과분 처리 전략 (같은 브랜치, 2026-07-11)

바우처 자동 조정을 활동지원뿐 아니라 **장기요양·돌봄코치**까지 확장하고, 부족(초과)분을 **대상자별로** 처리하도록 개선.

- **3개 바우처 상태**(`voucherAutoFill.ts` `computeVouchers`): 활동지원(시간)·장기요양(금액)·**돌봄코치(시간, 연간 한도 기준 + 월 60시간 미만 캡)**. "미만"을 하드 경계로 강제하기 위해 `CARE_COACH_MONTHLY_CAP_HOURS=59`(60h 자체는 허용 안 함). 돌봄코치 유효 잔여 = `min(59 − 월사용, 연간잔여)`(`calcCareCoachAnnualStats` 재사용). 한도가 설정된 바우처만 표시.
- **잔여 채우기**: 바우처별로 과거 조정 템플릿(같은 kind 서비스)을 빈 날짜에 그리디 배치(각 바우처 한도 내).
- **초과분 처리 전략**(`ShortfallStrategy` = `selfPay`|`reallocate`|`trim`, 대상자별 `strategyByClient`): 초과 대상은 "조정된(패턴 이탈) 근무"만 뒤쪽부터.
  - `selfPay`: 초과분 근무를 **자부담** 서비스로 전환(바우처 유지, 초과만 본인 부담).
  - `reallocate`: **잔여가 가장 많은(한도 대비 비율) 다른 바우처**로 서비스 변경 — 그 바우처가 이 근무를 흡수 가능(한도 내)한 경우만.
  - `trim`: 초과분 근무 삭제.
  - 서비스 변경은 `saveSchedulesBatch`로 같은 문서 id를 update(서버가 hours/가산 재산출), 삭제는 `deleteSchedulesBatch`.
- **UI**(`VoucherAutoFillPanel`): 대상자별 3개 바우처 잔여/초과 표시 + 초과 시 **전략 select(자부담/재배치/축소)** — 선택 시 `useMemo`로 재계산. 추가/변경/축소 카운트 표시.
- 검증: lint·vitest(47 files/328 tests)·build·smoke:http·`git diff --check` 통과.

## 근무표 시나리오(복사본) — 편집·비교·적용 (claude/schedule-copy-compare-1hdm5k)

"8월 근무표를 확정했는데 불확실한 상황(직원 휴가·인력 충원 등)을 예측해 **복사본을 따로 만들어 고쳐 보고 원본과 비교**하고 싶다"는 요청. 엑셀 시트 복사에 해당하는 what-if 샌드박스. **실제 `schedules`를 절대 건드리지 않는 별도 컬렉션**으로 격리했다.

- **데이터 모델**: 신규 컬렉션 `scheduleScenarios`(문서 1개 = 시나리오 1개). `ScheduleScenario`(`src/types/scenario.ts`)가 `snapshot: ScenarioSchedule[]`(그 달 근무의 편집 가능한 복사본 전체)을 임베드. `ScenarioSchedule`은 `Schedule`과 동일 필드(id는 로컬 uuid). 한 달에 이름 붙인 여러 개 생성 가능.
- **서버 경계**: `/api/schedule-scenarios`(`src/server/routes/schedule-scenarios.ts`, POST create/update·DELETE) — `requireScheduleEditor`, 스냅샷 구조·크기 검증(≤1000건/≤800KB), 감사 로그(`scenario.create|update|delete`). schedules의 무거운 트랜잭션(겹침·한도·가산)을 **타지 않는다**(계산은 클라이언트 순수 로직). 읽기는 rules `scheduleScenarios`(admin/staff), 쓰기 서버만. `firestore.indexes.json`에 `year+month+updatedAt` 인덱스.
- **순수 계산 재사용**: `src/domain/scenario/scenarioCalc.ts` `recomputeScenarioSnapshot`가 `calcWork`+`allocateTypeADayBonusMinutes`로 hours/가산을 **서버와 동일 규칙**으로 재산출(형제 4h 캡 배분 포함). `scenarioDiff.ts` `buildScenarioDiff`(자연 키 매칭 → 추가/삭제/유지).
- **편집 어댑터**: `useScenarioEditor`(세션 상태·디바운스 저장·스냅샷 기반 `ScheduleEditorApi` 노출). `ScheduleModal`·`useCalendarDrag`에 `editorApi` prop을 주입(미지정 시 기존 라이브 동작 — 회귀 없음). 시나리오 모드에서 `UnifiedCalendar`가 `effectiveSchedules`(스냅샷)를 달력·현황·모달에 흘려보내 실제 달력처럼 추가·이동·삭제·드래그가 스냅샷만 편집(즉시 반영, 디바운스로 문서 저장). 할일·주거코치는 실제 데이터라 시나리오 모드에서 편집 차단(안내 토스트).
- **UI**: 더보기▸"시나리오 비교"(`ScenarioPanel` 드로어 — 목록·만들기·열기·이름변경·삭제). 활성 시 `ScenarioBanner`(🧪 실제 아님 + 원본과 비교/실제로 적용/편집 종료), `ScenarioComparePanel`(대상자별 실근무+가산 원본↔시나리오 델타), 배너의 "현황"은 `effectiveSchedules` 덕분에 시나리오 기준 배정/사용/잔여를 그대로 보여줌.
- **실제 반영(promote)**: `ScenarioApplyModal` 확인 → 그 달 스냅샷 대상자들의 실제 근무를 `deleteSchedulesBatch`+`saveSchedulesBatch`로 교체(이 경로만 `/api/schedules` 재검증). **비원자적**(삭제→저장)이라 저장 실패 시 삭제분 복구 시도 + 사유 토스트. worker 필터로 만든 부분 스냅샷은 대상자 단위 전체 교체이므로 주의(문서화된 한계).
- 검증: lint·tsc·vitest(`src` 443)·build·test:rules(30, scenario read 허용/차단·client write 차단 포함)·smoke:http·`git diff --check` 통과.

## UI 수정 · 주거코치 권한 · 데이케어 표시 · 읽기 최적화 (claude/ui-permissions-performance-fixes-it5qmm)

운영 중 접수된 6건. 1~3은 화면 결함, 4는 권한 경계, 5는 표시 형식, 6은 비용/확장성이다.

- **검색 입력 아이콘 겹침**: `.settings-input`이 `@layer` 밖(= `@tailwind utilities` 뒤)에 정의돼
  같은 특이도의 `pl-8`/`pr-8`을 `px-3`으로 덮어쓰던 것이 원인. `globals.css`에 특이도 (0,2,0)
  수식 클래스 `.settings-input.has-leading-icon` / `.has-trailing-icon`을 추가하고 대상자·계정·
  계정편집 3개 검색창에 적용. **전역 `@layer components` 이관은 하지 않았다** — `.settings-input`이
  `w-full`을 포함해 `settings-input w-20/w-28/w-36/w-40` 사용처가 한꺼번에 좁아지기 때문(별도 과제).
- **설정 우상단 글자 크기 카드 삭제**(`SettingsWorkspace`). 남은 진입점은 사이드바 + 모바일 헤더.
- **사이드바 글자 크기 재배치**: 이름/로그아웃 카드 안의 `FontSizeMenu` 팝오버가 `top-full`로 아래로
  열리는데 카드가 `md:h-screen` 사이드바 최하단이라 화면 밖으로 잘렸다(게다가 팝오버 `w-72` >
  사이드바 15.5rem). 팝오버를 없애고 **이름 카드 위에 같은 크기의 형제 카드**로 인라인
  `FontSizeControl`을 배치. 접힘 상태용 `vertical` prop 추가.
- **주거코치 근무표 관리자 전용**: `/api/house-coach-shifts`를 `requireScheduleEditor` →
  **`requireAdmin`**(감사 로그 actor는 `{...editor, role:"admin"}`), 설정 탭 `coach-roster`를
  `adminOnly: true`, 패널 내부에도 `isAdmin` 가드(양식·가져오기·연차 자동배치·셀 팝오버·쓰기 함수).
  **달력 편집 경로도 함께 차단** — `canEditCoach`로 `DateActionMenu`의 "주거코치 근무" 항목,
  `HouseCoachModal` 렌더, 카드 클릭, `CalendarCell`/`AgendaView`의 코치 카드 드래그를 막는다
  (`coachReadOnly` prop). staff는 달력에서 **조회만** 가능(rules 읽기 범위 변경 없음).
- **데이케어 카드 소수점 1자리**: `getCalendarDisplayHours`의 데이케어 분기를 30분 단위 반올림 →
  1자리 반올림으로 분리(활동지원의 30분 규칙은 유지). 표시 전용이라 저장·정산값은 불변.
  *참고(미해결)*: 반올림 규칙이 없는 서비스는 카드에 `0.9166666666666666h`처럼 raw 값이 찍힌다.
- **Firestore 읽기 최적화**: 상세는 `docs/deployment/firestore-free-tier-optimization.md` §2차.
  요약 — ① 영속 캐시 기본 활성화(+로그아웃 시 IndexedDB 삭제) ② 이월 이력을 소비처가 열릴 때만,
  그것도 서버 집계 요약(`monthlyUsage` + `/api/reports/monthly-usage`)으로 ③ 서버 충돌검사 쿼리를
  workerId/clientId 축으로 스코프화 ④ 스코프 배열 identity로 인한 재구독 폭풍 제거·공휴일 2개년
  스코프·승인대기 쿼리 필터.
- **⚠ 배포 순서**: `firestore.indexes.json`의 **`houseCoachShifts (coachId, date)` 인덱스를 코드보다
  먼저 배포**한다(미배포 시 주거코치 저장이 실패). 마이그레이션 스크립트는 필요 없다.
- 검증: lint · tsc · vitest 64 files/455 tests · build · test:rules 30 · test:integration 9 ·
  smoke:http · `git diff --check` 통과.

## 자부담 30분 격자 적용 (claude/vibecoding-modularization-review-jqnvts, 2026-08-09)

`자부담`을 `HALF_HOUR_ROUNDING_SERVICES`에 추가해 **활동지원과 동일하게 실근무·가산 기준시간을
30분 단위로 반올림**한다. 2026-06-09에 "자부담 = 활동지원 계산식 동일화"를 하면서 휴게 공제와
가산 4h 캡만 맞추고 이 집합은 빠뜨려, `calcWork(자부담) ≡ calcWork(활동지원)` 등식이 실제로는
성립하지 않았다(예: 09:15~10:10 → 활동지원 1h, 자부담 0.9166…h).

- **바뀌는 값**: `calcWork`의 ① `effectiveMinutes`(저장 `hours`) ② 공휴일·일요일 가산의 기준
  실근무 ③ 평일 야간 가산의 기준 야간분 — 세 곳 모두 활동지원과 같은 경로를 탄다.
  달력 표시는 `getCalendarDisplayHours`가 이미 자부담을 30분 격자로 보여주고 있어 변화가 없다
  (표시 전용 집합 `CALENDAR_HALF_HOUR_DISPLAY_SERVICES`는 저장값과 같아져 제거).
- **영향 범위**: 새로 저장·수정하는 자부담 근무의 `hours`/`bonusHours`. 자부담 명세서
  (`summarizeSelfPay`)는 저장값이 아니라 `calcWork` 실시간 재계산이라 **배포 즉시** 새 격자로
  청구된다. 반면 현황 패널 사용시간은 저장값을 쓰므로 기존 문서는 아래 마이그레이션 전까지
  옛 값이다.
- **⚠ 배포 권장 단계**: **`npm run migrate:recalc-surcharge-break`**(`--dry-run` 지원)을 실행해
  기존 자부담 문서의 `hours`/`bonusHours`를 재계산하고 영향 월의 자부담 캐시를 무효화한다.
  전체 재계산 방식이라 멱등이다. 미실행 시 기존 근무는 다음 수정/삭제 때 서버가 자동으로
  새 값을 쓰지만, 표시를 즉시 맞추려면 실행할 것.
- **부수 수정**: `scripts/migrate-midnight-split.js`의 가산 미러에 30분 반올림이 빠져 있어
  원본(`workCalculation`)과 어긋나 있었다(활동지원에도 해당하던 기존 결함). 함께 맞췄다.
- 검증: lint · tsc · vitest 69 files/493 tests · build · test:rules · test:integration ·
  test:e2e:emulator · `git diff --check` 통과.

