# Schedule Manager Agent Context

> 마지막 업데이트: 2026-12-16 — 무엇이 바뀌었는지는 `docs/changelog.md` 맨 위에 있다.
> 목적: 에이전트가 `smart-schedule-v2`의 **현재 상태**를 빠르게 파악하기 위한 문서입니다.
> 변경 이력(브랜치별)은 `docs/changelog.md`에 있습니다 — 이 문서는 "지금 어떻게 되어 있는가"만 담습니다.

## 프로젝트

| 항목 | 내용 |
| --- | --- |
| 앱 | 근무표 관리 시스템 (장애인 활동지원·요양·주거코치) |
| 기본 브랜치 | `master` |
| 배포 | Vercel |
| 데이터 | Firebase Auth + Cloud Firestore |
| 주 사용자 | 고령 지원인력 + 엑셀에 익숙한 사회복지사 |

## 어디를 먼저 읽을까

| 알고 싶은 것 | 문서 |
| --- | --- |
| 모듈 지도(레이어·디렉터리·테스트 하네스) | `docs/module-index.md` |
| 데이터 흐름과 ⚠️ 경계 변환 지점 | `docs/구동흐름도.md` |
| 과거 사고와 재발 방지 | `docs/errors.md` |
| 브랜치별 변경 이력 | `docs/changelog.md` |
| 설계 — 데이터 사전·관계·권한·상태·코드표·계산식·읽기 지도·문서·화면 지도 | `docs/설계-체계/00-계획.md`(단계 목록) · 사전 `docs/설계-체계/02-데이터사전-원본.md`·`docs/설계-체계/03-데이터사전-파생.md` · 권한 `docs/설계-체계/04-관계-권한.md` · 상태 `docs/설계-체계/05-상태-생애주기.md` · 코드표 `docs/설계-체계/06-코드표.md` · 지표·계산식 `docs/설계-체계/07-지표-계산식.md` · 읽기 `docs/설계-체계/08-성능-읽기지도.md` · 문서 `docs/설계-체계/09-문서-거버넌스.md` · 화면 `docs/설계-체계/10-기능-화면지도.md` · 결정 `docs/설계-체계/결정-기록.md` |
| 열린 일 — 코드 | 아래 '남은 과제' · `docs/설계-체계/실행-목록.md`(실행 묶음과 순서는 `docs/설계-체계/11-재구조화안.md`) |
| 열린 일 — 운영자 | `docs/운영-점검표.md` · 해마다 `docs/운영-연말전환-체크리스트.md` |
| 운영 스크립트 절차 | `docs/development/operations-scenarios.md` |
| 배포 | `docs/deployment/firebase-vercel-release.md` |
| 기능 설명 | `docs/modules/` |
| 발견 id(`A3-001` 꼴)의 뜻 | `docs/종합분석-2026-10-28/발견사항-목록.md` |
| 어느 문서가 지금 상태이고 어느 것이 기록인가 | `docs/설계-체계/09-문서-거버넌스.md` '문서 지도' — 기록 문서는 머리에 `기록(날짜)` 한 줄이 있다(분석·끝난 계획·옛 보고서) |
| ⛔ `vibecoding/` 폴더 | `vibecoding/_사본-안내-편집금지.md` — 전역 스킬의 **읽기 전용 백업 사본**이라 편집 금지 |

## 실행과 검증

```bash
npm run dev
npm run lint                  # 경고 0 (--max-warnings=0)
npx tsc --noEmit
npm test                      # vitest — 에뮬레이터 없이 도는 것만
npm run build
npm run check:bundle-budget    # build 뒤 라우트별 첫 로드 JS 예산 두 수치(빌드 표 First Load · 레이아웃 포함 — scripts/bundle-budget.json, 현재 + 10%)
npm run test:rules            # Firestore rules (에뮬레이터 필요)
npm run test:integration      # 서버 라우트 트랜잭션·공유 문서 병합 (에뮬레이터 필요)
npm run test:e2e:emulator     # Playwright + 인증 (에뮬레이터 필요)
npm run smoke:http
git diff --check
```

에뮬레이터가 필요한 테스트는 `vitest.emulator.config.ts`로 분리돼 있습니다 —
`npm test`에 넣으면 "돌지 않는데 도는 것처럼 보이는" 상태가 되기 때문입니다.

**CI**(`.github/workflows/ci.yml`)가 매 푸시마다 두 job을 돌립니다:
`static`(lint · tsc · vitest · build · 번들 예산 · diff check)와 `emulator`(rules · integration · e2e).
로컬 Java는 **21 이상**이어야 합니다(firebase-tools 요구).

최신 검증: 2026-12-16 `a0203b6`(입력 중 닫기 확인 병합) + 실행 취소 전제(A5-016)·근무 창 근무 불가 알림·`migrate:roles` 인력 디렉터리(E7 ③) — 위 명령 전부와 `madge --circular` 0을 로컬에서 통과. 테스트 수는 적지 않는다(실행 결과가 정본).
(이 컨테이너에서 `firebase emulators:exec`가 동작한다 — Java 21.)
`measure:read-budget`·`check:legacy`는 운영 Firebase 자격증명이 필요해 운영 DB로 돌리지 못했다(`check:legacy`는 에뮬레이터 시드로만 확인).

## 기술 스택

- Next.js 15 App Router, React 19, TypeScript
- TailwindCSS, `@dnd-kit/core`, `react-hot-toast`, `date-fns`, `read-excel-file`
- Firebase Web SDK, Firebase Admin SDK, Firestore Rules
- Gemini REST — `server/ai`에서 근무표 조정과 근무 불가 해석에 사용한다. 서버 전용 `GEMINI_API_KEY`가 없어도 일반 자동 생성은 동작한다
- Vitest(+jsdom·Testing Library), Firebase Rules Unit Testing, Playwright
- 브라우저 네이티브 인쇄(과거 `html2canvas`/`jspdf` 경로 제거)

## 코드 구조 (레이어)

```
app        라우트 어댑터만 (page 3줄 / api route 6줄 이내)
features   화면 슬라이스 — 오케스트레이션은 훅, 렌더는 소컴포넌트
components ui/ · layout/ 두 폴더만 (기능별 폴더 금지)
services   Firestore·API I/O
domain     순수 로직 — npm 패키지·React·Firebase·@/utils·@/app import 금지
           층: shared·service·team·audit → schedule·client·availability·access·admin → voucher·payroll·coach·scenario → roster
server     Admin SDK·HTTP 경계·캐시·레이트리밋 — domain·types·constants만 import, 패키지는 next·node:·firebase-admin
           (firebase-admin은 server/firebase 안에서만)
```

**모바일(md 미만)은 "근무 일정 읽기" 화면입니다.** 전용 라우트도 `isMobile` 플래그도 없고,
분기는 Tailwind `md:` 클래스와 `useCalendarPreferences`의 `window.matchMedia` 둘뿐입니다
(레이아웃은 클래스로, 저장값 없을 때의 기본값만 matchMedia로 — 하이드레이션 불일치를 피합니다).
근무표 상단은 접히지 않는 한 줄(연월·보기 방식·더보기)이고 오늘로·근무 추가·현황·실행 취소·
인쇄·엑셀 저장은 `더보기` 안에 있습니다. 일괄 작업(이달 채우기·끌기 복사/범위 선택·시나리오·
이달 삭제)·빈 달 안내·날짜 칸 `+`·홈 바로 가기는 모바일에서 감춥니다 — 좁은 화면에서는 여러 건을
한 번에 바꾸고도 결과를 확인할 수 없습니다. 데스크톱은 전 기능 그대로입니다.

**화면 배치(데스크톱)** — 기능을 "어디 있는지 이름으로 알 수 있고 한두 번에" 닿게 둔다.
- 왼쪽 메뉴는 **한 겹**이다: 홈·근무표 아래에 관리 화면을 사람 / 근무 기준 / 정산 / 시스템 묶음으로
  바로 늘어놓는다(`features/app-shell/navigation.ts`, 목록의 정본은 `features/settings/navigation.ts`).
  관리 화면은 **화면마다 주소**(`/settings/{화면}`)이고 두 번째 메뉴가 없다. 다른 곳에서 관리 화면으로
  보낼 때는 `settingsHref(key)`를 쓴다(localStorage로 탭을 미리 심던 우회는 없앴다).
- 이름은 한 곳에 하나: 근무표(통합 달력·달력 아님), 관리(모바일 탭), 근무 불가(가용성 아님), 변경 이력(감사 아님).
- 근무표 상단은 목적별이다: `이달 채우기 ▾`(여러 건을 만드는 5종) · 끌기 `옮기기|복사`·`범위 선택`
  토글(상태가 늘 보이게 메뉴 밖에) · 인쇄(마지막 형식으로 바로, ▾에서 형식) · `⋯`(시나리오·이달 삭제만) · 현황.
- **사용 설명서 `/help`**(왼쪽 메뉴 이름 카드 위·모바일 머리줄 책 단추)는 "따라 하기"를 누르면 화면 구석에 단계 창
  (`features/help/PracticeCoach`)을 띄운 채 실제 화면으로 보낸다. 근무를 바꾸는 연습은 **시나리오 안에서만** 하도록 썼다.
  화면·단추 이름을 바꾸면 `features/help/manualLessons.ts` 문구도 함께 고친다.
- 바깥 누르기 닫기는 `components/ui/useDismissable` 하나 — 바깥 mousedown과 touchstart를 늘 듣는다(iPhone 바깥 탭, 사용자 결정
  2026-11-18 A6-072). 창 바탕은 `Modal`처럼 창과 나란한 바탕의 click으로 닫는다(mousedown만 들으면 iOS 탭을 못 받는다).
- 화면을 덮는 창(aria-modal)의 포커스·키보드·스크롤은 `components/ui/useModalDialog` 하나 — 열면 창으로 포커스, Tab은 창 안을 돌고, 닫으면 연 단추로,
  열린 동안 뒤 화면이 스크롤되지 않는다. 겹치면 맨 위 창만 Esc·Tab을 받는다. `Modal`·근무표 열람·비밀번호 재설정(Esc로 닫지 않는다 — 임시 비밀번호)이 쓴다.
  처음 포커스는 첫 입력칸이 아니라 창 자체다 — 휴대폰에서 자판이 저절로 올라와 창을 가리지 않게(autoFocus 칸이 있으면 그 칸).
  오른쪽 서랍 패널(일괄 작업·자동 생성·패턴·바우처·시나리오·주거코치 가져오기·연차 자동배치)은 `components/ui/Drawer` 한 벌이 바탕·제목·닫기 단추를 그리고
  같은 훅을 쓴다 — 저장 중(`busy`)에는 바탕·×·Esc·취소로 닫지 않는다(읽는 중은 닫힌다). 근무표 상단 메뉴 항목은 메뉴와 함께 사라지므로 `CommandMenu`가
  포커스를 메뉴 단추로 돌려주고, 그 항목이 연 창·서랍도 닫으면 그 단추로 돌아온다.
  `Modal`·`Drawer`의 바탕 누름·Esc는 열린 뒤 안에서 입력을 바꿨으면 먼저 묻는다(`components/ui/useDiscardConfirm` — 닫기 단추·취소는 묻지 않는다,
  확인 창의 체크 칸은 `dirty={false}`, A6-046). 휴대폰에서 자판을 내리려고 위쪽 바탕을 누르면 입력이 사라지던 길이다.
- 근무표는 주소 `?open=add|summary|worker-schedule`로 해당 창을 연 채 시작한다(홈 바로 가기·대상자 카드).
  만드는 쪽과 읽는 쪽이 `features/calendar/calendarLaunch.ts` 하나를 쓴다.

이 규칙은 문서가 아니라 **테스트가 강제**합니다 —
`src/architecture/architecture-boundaries.test.ts`(레이어 허용표·레이어별 패키지 정책·domain 층·
features 슬라이스 방향표 `SLICE_DEPENDENCIES`). 순환 참조 0건(상대·동적 import 포함),
모든 파일 600줄 상한(예외 목록 `PENDING_SPLIT`은 비어 있다)도 여기서 막습니다. 레이어 역방향·패키지 정책 예외는 **0건**이다(A4-024 해소).
**함수 본문 100줄 래칫**도 같은 테스트다 — 측정 `src/architecture/functionLengths.ts`, 상한·목록 `src/architecture/longFunctions.ts`.
지금 넘는 함수는 줄 수를 적어 두고 **적힌 숫자와 같아야** 통과한다: 새로 넘거나 늘면 실패, 줄면 숫자를 낮추고 100줄 안이면 목록에서 지운다.
키가 "경로 › 함수 이름"이라 긴 함수의 이름을 바꾸거나 옮기면 목록의 키도 고친다.
**라우트 테스트 래칫** `src/architecture/route-tests.test.ts` — `server/routes` 핸들러와 `app/api` 어댑터가 같은 경로·같은 HTTP 메서드로 짝을 이루고, 메서드마다
그 이름을 import하는 테스트(src·tests, 에뮬레이터 통합 포함)가 있어야 한다(예외 `UNTESTED_ROUTE_METHODS`는 실제와 같아야 하고 지금 비어 있다 — 새 메서드는 테스트와 함께).
import만 보고 단언의 세기는 보지 않는다 — 인가는 실제 인증 경계로 도는 행렬 `src/server/routes/{readRoutes,mutationRoutes,editRoutes,accountRoutes}.access.test.ts`, 공용 Admin SDK 대역은 `src/server/firebase/fakeFirebaseAdmin.ts`.
**오류 코드표 대조** `src/architecture/api-error-codes.test.ts` — 서버·도메인이 던지는 코드가 표에 있는지, 표에 아무도 안 쓰는 코드가 없는지, 상태가 400~599이고 500은 서버 실패 코드뿐인지 본다
(변수로 던지는 자리는 `ApiErrorCode` 타입이어야 하고 목록 `TYPED_DYNAMIC_SITES`와 같아야 한다).
**1행 경로 주석**은 `src/architecture/path-comments.test.ts`(규칙 `src/architecture/pathComments.ts`)가 본다 — `src`(app 제외)·`scripts`·`tests`의
소스는 **테스트 파일까지** 1행이 `// <실제 경로>`여야 하고(뒤에 설명은 붙여도 된다 — 설계 D8-03), 다른 줄에는 `// src/…`·`// scripts/…`·`// tests/…`로 시작하는 주석을 두지 않는다.
`// @vitest-environment jsdom`·`/* eslint-env */`는 2행부터 둔다.
**설계 사전**(`docs/설계-체계/`)은 `src/architecture/design-dictionary.test.ts`가 실제와 대조한다 — 전체 컬렉션 표 = rules의 컬렉션 + 코드가 부르는 컬렉션, 새 ID(`rel:`·`state:`·`event:`·`metric:`·`rule:`) 형식·중복, 필드 표 = 타입 속성(파생 문서 포함 — 차이 0, 생기면 래칫 `KNOWN_FIELD_GAPS`), '화면 용어' 칸 = `src/constants/glossary.ts` 키, 권한표의 행 = rules 컬렉션·`src/app/api` 라우트(`docs/설계-체계/04-관계-권한.md` — 새 컬렉션·라우트는 표와 함께), 코드표의 코드 = 정본 상수(`docs/설계-체계/06-코드표.md` — 서비스·역할·근태·주거코치 하루 유형·공휴일 처리, 순서까지), 지표·규칙 표의 정본 함수 이름 = 그 파일의 선언(`docs/설계-체계/07-지표-계산식.md`), 화면 목록의 주소 = `src/app`의 page 주소(관리 화면은 탭마다)·화면이 읽고 부르는 `/api/…` = 실제 라우트(`docs/설계-체계/10-기능-화면지도.md` — 화면·관리 탭·API를 바꾸면 표와 함께). 폴더의 백틱 경로는 `document-paths.test.ts`가 본다.
**브라우저 `in` 청크는 9**(`RULES_CHECKED_IN_CHUNK_SIZE` — `src/domain/shared/inQueryChunk.ts`)다 — rules가 `in` 값마다 대상자 문서를, 그리고 사용자 문서를
한 번 get해 쿼리 1건 = 1 + 청크인데 Firestore 문서의 쿼리 요청 접근 호출 상한은 10회다(다건 읽기·트랜잭션·일괄 쓰기 20회). 에뮬레이터는 쿼리도
1 + 19까지 통과시켜 rules 테스트로는 드러나지 않는다(B5-024). 브라우저는 `services/firestore-chunks.ts`(`chunkForRulesQuery`·`subscribeInChunks`·
`getDocsInChunks`)로 나누고, 화면·서비스가 서버용 10개 청크를 import하는 것은 `src/architecture/browser-in-chunks.test.ts`가 막는다(날 `where(…, "in", …)`까지
보지는 않는다). 서버(Admin SDK)는 rules를 거치지 않아 10 그대로.
- **Firestore는 첫 로드에 싣지 않는다**(U01) — `lib/firebase`는 앱·Auth만, Firestore 인스턴스·영속 캐시 설정·캐시 비우기·사용자 문서 읽기는
  `lib/firestore`(서비스는 정적 import). `lib/auth-context`는 사용자 문서를 읽을 때 `import()`로 부르고(패키지 `firebase/firestore`를 직접
  `import()`하면 트리 셰이킹이 풀려 근무표가 커진다), 로그인 화면·앱 틀은 그린 뒤 `preloadFirestore()`로 미리 받는다 — 로그인·가입·비밀번호
  변경·설명서 첫 로드 ≈100kB 감소. 루트·`(main)` 레이아웃과 가벼운 화면의 정적 그래프는 `src/architecture/initial-load.test.ts`가 막는다(루트
  레이아웃에만 있는 청크는 Next 빌드 표에 잡히지 않아 번들 예산이 레이아웃 포함 수치 `withLayouts`를 따로 본다 — 사용자 결정 2026-11-24). 조각을 못 받으면 재시도·'다시 시도'·다시 로그인이 새로 받고 로그아웃은 끝까지
  간다(`src/lib/auth-context.lazyFirestoreFailure.test.tsx`). 로그인 상태를 확정하는 동안 앱 틀은 뼈대(메뉴·머리줄 자리)만 그리고 역할에 기대는
  메뉴 항목·이름·하단 탭·본문은 그리지 않는다(U07 — 본문이 구독을 걸지 않는다). 뼈대는 이 브라우저에 세션이 있을 것 같을 때만이다 —
  로그아웃한 브라우저는 앱 틀 없는 가운데 준비 표시 뒤 로그인 화면으로 간다(사용자 결정 2026-11-24). 표시는 `lib/session-hint`(localStorage, auth-context가
  남기고 지운다)이고, 루트 레이아웃의 `features/app-shell/SessionHintBoot.tsx`가 첫 페인트 전에 `<html data-session-hint>`로 옮겨 CSS가 두 그림 중
  하나를 보인다 — 렌더에서 저장소를 읽지 않아 하이드레이션이 어긋나지 않는다. 표시는 짐작일 뿐이라 권한 판단에 쓰지 않는다.
- 근무표 끌기 센서 설정은 모듈 상수이고 카드는 항목 단위 memo다(U04) — 렌더마다 새 센서 객체면 dnd-kit 문맥이 바뀌어 달력 전체가 다시
  그려진다. 다시 그리는 수는 `UnifiedCalendar.drag.test.tsx`가 고정한다.
- 표 보기(`MatrixView`)는 **보이는 줄과 앞뒤 8줄만 그린다**(남은 과제 2 — 셈 `features/calendar/components/helpers/matrixRowWindow.ts`, 훅 `useMatrixRowWindow.ts`).
  표가 자기 스크롤 칸을 가져 날짜 머리줄·이름 칸이 고정되고(바깥 칸은 넘기지 않는다), 머리칸 최소 너비는 **모든 줄**의 가장 긴 칸으로 정한다(`matrixColumnText`) —
  그린 줄만으로 정하면 세로로 넘길 때 열이 옆으로 흔들린다. 그리지 않은 줄은 브라우저 찾기(Ctrl+F)에 잡히지 않는다. 측정은 `npm run measure:matrix-render`.
- 로그아웃 때 지울 브라우저 데이터는 `registerLogoutCleanup`(lib/auth-context)으로, 구독 실패 안내는 `onSubscriptionError`(utils)로,
  끝난 세션 안내는 `onSessionEnded`(lib/session-end)로 등록한다. 등록은 루트 레이아웃이 모든 화면을 감싸는 `features/app-shell/AppProviders.tsx` 한 곳이 한다 — 서비스 모듈이 스스로
  등록하면 그 모듈을 안 읽은 화면에서 로그아웃 캐시 삭제(A4-006)가 빠진다. 구조 테스트가 이 틀을 고정한다.
- services는 서버 API를 `services/api-client.ts`(`authedFetch`·`apiSend`·`apiJson`·`sendBatched`)로만 부른다 — 직접 `fetch`는
  구조 테스트가 막는다. 오류 본문은 `readErrorCode` 하나로 읽는다(JSON 아닌 413·502·504에서도 서비스 문구, A4-011).
- components는 lib·features·services·server를 import하지 않는다 — 값은 props로 받는다(모바일 하단 탭도 app-shell이 만들어 넘긴다).
- features 슬라이스끼리는 방향표에 적은 쪽으로만, 상대 슬라이스의 **루트 파일**만 가져간다. import를 더하거나 마지막 import를
  지우면 표도 고친다(표와 실제가 정확히 같아야 한다).
- Next 세그먼트 설정(`runtime`·`dynamic`·`maxDuration` 등)은 `app/` 아래 page·layout·route 파일에만 둔다 —
  `server/routes`·`features`에 두면 Next가 읽지 않는 사본이다(B2-001).
- 문서도 테스트가 묶는다(설계 D8-02) — `src/architecture/document-paths.test.ts`가 정본 문서 전부(`docs/설계-체계/09-문서-거버넌스.md` '문서 지도'의 정본 —
  이 문서·모듈 지도·운영·배포·기능 설명·설계 등, 이력·대장은 뺀다)의 백틱 경로를 실제 파일과 대조한다 — 파일을 옮기면 그 문서들을 함께 고친다.
  `src/architecture/document-map.test.ts`는 저장소의 md가 지도의 '파일별' 표에 한 번씩 있는지(기록은 머리에 `기록(날짜)` 한 줄), `src/domain`·`src/server`·
  `src/features` 아래 폴더가 모듈 지도에 있는지, 이 문서와 모듈 지도에 테스트 수·규칙 수 같은 따로 늙는 숫자가 없는지, 설계 단계 문서의 끝 두 절과 '확인' 칸을 본다.
  md를 더하거나 지우면 지도 표도 고친다.

디렉터리별 담당 파일은 `docs/module-index.md`를 봅니다.

## 주석

- **쓰는 것** — 코드가 말하지 못하는 것: 이유, 함정(⚠️), 불변식, 단위·형식(`분`·`YYYY-MM`), 업무 규칙과 그 결정(사용자 결정 날짜).
  사고에서 나온 규칙은 `docs/errors.md <날짜>`를, 분석 발견에서 나온 것은 대장 id(`A3-001`·`B5-024` — `docs/종합분석-2026-10-28/발견사항-목록.md`)를 붙인다.
- **쓰지 않는 것** — 다음 줄을 말로 옮긴 "무엇"(`// 권한 체크` 다음 줄 `if (!canEditScheduling(user))`), JSX 구역 라벨(필요할 만큼 크면 나눈다),
  변경 이력("예전에는…"·"~로 분리(동작 불변)" — 커밋 메시지·`docs/changelog.md`로). 되돌리면 사고가 나는 것만 "X로 되돌리지 않는다: 이유" 한 줄.
- **따로 늙는 사실을 적지 않는다** — 목록 번호(`남은 과제 #2`)·호출부나 쓰기 수 나열·규모 숫자(`scripts/lib/readBudgetModel.ts`가 정본)는
  제목·경로·이름 있는 변수로 가리킨다. 이름을 바꾸면 `git grep -n "<옛 이름>"`으로 주석까지 본다.
- **같은 규칙은 정본 한 곳** — 그 규칙을 구현한 파일의 주석이 정본이고, 다른 주석은 `정본: <경로>` 한 줄, 이 문서는 요약과 경로만 둔다.
- 주석은 대상 바로 위에 두고 코드와 함께 옮긴다. 파일 1행은 경로 주석이다(위 — 구조 테스트가 강제).

## 서버 API 경계

브라우저 직접 쓰기를 최소화하고 서버 API에서 권한·스키마·감사 로그를 처리합니다.

| API | 역할 |
| --- | --- |
| `/api/clients` | 대상자 create/update/soft-delete, staff 담당 대상자 서비스 설정 수정. 쓸 때 대조(설계 D1-03·D5-04): 활동지원 월 한도 = 재원 합(아니면 400 `client-activity-total-mismatch`), 장기요양 등급은 목록 안(새로 쓰거나 바꾼 값만 — 400 `invalid-ltc-grade`), 팀은 `settings/teamConfig.teams` 안(지금 팀은 유지 — 400 `invalid-team`, 저장마다 설정 1읽기), 옛 `시니어SessionLimit`은 받지 않는다. 사회복지사는 범위를 먼저 본다 — 담당 밖·문서 없는 대상자는 403 `unassigned-client`, 담당인 지운(비활성) 대상자는 없는 대상자와 같은 404 `client-not-found`(사용자 결정 2026-11-25 — 지운 대상자의 정리는 관리자가 한다, 설계 D3-05). 새로 넣는 담당자는 활성 사회복지사·지원인력 계정만(400 `invalid-assigned-staff` — 그 사용자 문서만 읽고, 있던 id는 다시 보지 않는다, 설계 D3-03). 완전 삭제(`mode: "hard"` — 근무·할 일·패턴이 없을 때만)는 같은 트랜잭션에서 그 대상자의 대상자-월 캐시·게이트·신호도 지운다(`server/schedules/clientCachePurge.ts`, 설계 D8-06) |
| `/api/schedules` | 근무 create/update/delete, 계산·중복·한도·가산 재배분·캐시 무효화. 저장 응답 `{ affectedMonths, ids }` — `ids`는 저장한 근무의 id(받은 항목 순서, 새 근무는 만든 id)이고 화면은 새 근무의 id만 지운다(끌기 복사 되돌리기·여러 건 만들기 끝 안내의 '방금 만든 N건 지우기' — 설계 D9-02, `features/calendar/components/justCreatedSchedules.tsx`). 관여한 대상자-월 캐시(8개 이하)가 맞으면 무효화 대신 같은 트랜잭션에서 고쳐 쓴다(write-through — 아래). 오류 상태는 공용 매핑 + 이 경로 계약만 덮어쓴다 — 락 경합(재시도 초과)은 409 `schedule-busy`(공용 매핑, 사용자가 직접 다시 시도 — 자동 재시도 없음, 사용자 결정 2026-11-18), 점검 중 503·본문 초과 413. 같은 id가 두 번 오거나 DELETE id가 잘못되면 400 `invalid-schedule-ids`. 실행 취소는 '내가 저장한 모습'의 키를 전제로 싣는다(저장 항목 `ifCurrent`·삭제 본문 `ifCurrent` — `domain/schedule/undoPrecondition.ts`) — 그 사이 누가 고쳤으면 판정보다 먼저 409 `schedule-changed-since-edit`(사회복지사의 범위 밖 근무는 견주지 않고 범위 판정에 맡긴다), 화면은 그래도 되돌릴지 묻는다. 사회복지사는 범위(담당)를 대상자 상태·인력 배정보다 먼저 본다 — 담당 밖·문서 없는 대상자의 근무는 403 `unassigned-client`, 담당인 지운(비활성) 대상자의 근무를 옮기거나 지우면 400 `client-not-found`(이 경로의 `*-not-found` 계약 — 사전 판정도 같은 코드, 설계 D3-05), 그 대상자**에게** 저장은 누구나 409 `inactive-client` |
| `/api/schedules/check` | 근무 저장 **사전 판정**(사회복지사 실제 근무표의 근무 창·끌기). 저장과 같은 인증·본문 검사(`parseScheduleSaveItems`)·읽기(락(날짜·연간)·write-through만 뺀다)·판정을 **읽기 전용 트랜잭션**으로 돌려 코드·겹친 시각·한도 시간·배정 불가 이유만 돌려준다(담당 밖 근무는 시각만, `scheduleCheckOutcome`). 항목 10건까지, 쓰기는 자기 레이트리밋 버킷 1건(`schedule-check-{uid}` 60초 30회 — 저장 버킷과 따로). 화면은 실패하면 막지 않고 저장으로 넘어간다 — **최종 판정은 저장 트랜잭션** |
| `/api/todos`, `/api/todos/[id]/done` | 할일 create/update/delete/done. 공개 범위 `visibleToWorkers`(기본 false = 사회복지사만, 수정에서 빠지면 기존 값 유지, 대상자 없는 할 일은 늘 false — 문서에 적는 모양은 `writtenTodoContent`). 실행 취소의 전제 `ifCurrent`가 지금과 다르면 409 `todo-changed-since-edit`. 사회복지사는 범위를 먼저 본다 — 담당 밖·문서 없는 대상자의 할 일은 403 `unassigned-client`, 담당인 지운(비활성) 대상자의 할 일을 옮기기·지우기·완료하면 404 `client-not-found`. 지운 대상자·`isActive` 없는 옛 대상자**에게** 저장은 400 `invalid-client`(관리자도 — 활성은 `=== true` 하나, 설계 D3-05) |
| `/api/clients/mine` | 지원인력 본인 담당 활성 대상자 요약 `{id, name, services}`만 (**worker 전용**) — 등급·금액·한도·바우처는 보내지 않는다. 브라우저는 화면을 열 때 1회, 탭 메모리 10분(B5-011) |
| `/api/house-coach-shifts` | 주거코치 근무 create/update/delete (**admin 전용**). POST의 선택 `deleteIds`는 같은 트랜잭션에서 근무를 지운다(저장 + 삭제 ≤ 200) — 연차 자동배치가 원래 근무 삭제와 연차 저장을 한 요청으로 보내 '삭제만 남는' 상태를 막는다(A2-003). 같은 주(월~일) 52시간 초과는 409 `coach-weekly-hour-limit-exceeded`(공용 매핑·한국어 문구, A2-042) — 같은 코치·같은 주의 다른 날 저장끼리는 날짜 락에 더해 주 락(`coachWeek-{월요일}-{coachId}`)으로 줄을 세운다(E39 ⑤). 커밋 전 쓰기 수가 `MAX_SCHEDULE_TRANSACTION_WRITES`를 넘으면 409 `schedule-batch-writes-exceeded`(삭제도 — 식은 `houseCoachSaveWriteCount`, `domain/coach/houseCoachWriteCost.ts`, E9). 락 경합은 근무 저장과 같은 409 `schedule-busy` — 화면은 '잠시 후 다시 시도'(자동 재시도 없음, 사용자 결정 2026-11-18). 근무표 가져오기는 같은 쓰기 수 식으로 묶음을 나누고(`splitHouseCoachSaves`), 앞 묶음이 등록된 뒤 실패하면 등록 건수를 알리고 다시 누를 때 남은 칸만 보낸다 |
| `/api/house-coach-config` | 근무 코드 프리셋·코치 파라미터 (admin). 한 저장이 두 문서를 쓴다 — 프리셋 `settings/houseCoachConfig`(admin·staff·coach가 읽는다)와 급여 파라미터 `settings/houseCoachPayroll`(admin만 — 설계 D3-06). 프리셋 문서를 통째로 덮어 옛 `coachParams` 사본을 지우고, 새 문서가 없으면 옛 사본을 읽는다(`resolveCoachPayroll` — 관리자 화면이 '설정 저장을 한 번 누르면 옮겨진다'고 알린다). 하루 유형 예약어(주휴·연차·교육·회의·'공'으로 시작)·대소문자만 다른 중복 코드는 400 `invalid-house-coach-code`(`isReservedRosterCode` — 근무표 가져오기와 같은 판정). 새로 넣는 코치 급여 파라미터 키는 활성 주거코치 계정만(400 `invalid-coach` — 저장 트랜잭션이 그 사용자 문서만 읽는다, 설계 D3-03) |
| `/api/patterns`, `/api/patterns/[id]/active` | 반복 패턴 create/update/delete/active. 공휴일 처리는 `holidayPolicy`만 쓴다 — 옛 화면 탭의 `skipHolidays`는 받아 바꿔 쓰고, 옛 사본은 새로 쓰지 않는다(설계 D1-03). 사회복지사 판정 순서는 할 일과 같다(범위 밖·문서 없음 403 → 담당인 지운 대상자 404). 지운 대상자의 패턴은 관리자가 지우고 끄고 활성 대상자로 옮긴다(A3-028) — 그 자리 수정·다시 켜기는 400 `invalid-client` |
| `/api/schedule-scenarios` | what-if 시나리오 create/update/delete (**만든 사람 + admin만**. ownerId 없는 옛 문서는 admin만 고치고 지운다 — 사회복지사 403 `scenario-forbidden`, 백필 없음, B5-026). 갱신은 저장된 year·month와 다르면 409 `scenario-month-mismatch` — 시나리오의 달은 바꿀 수 없다. PATCH `{ id, outcome: promoted|interrupted, added, deleted }`는 실제 반영 결과를 `promotion`에 남기고(쓰기 1, 감사 없음), 갱신은 그 값을 같은 트랜잭션에서 읽어 옮겨 싣는다 — 목록이 '반영됨'·'반영 중단', 반영됨은 확인 체크 뒤 다시 반영, 중단은 다시 반영하지 않는다(설계 D4-05) |
| `/api/holidays` | 공휴일 조회 proxy, 저장/삭제, API key 저장(빈 키·공백 키 400 `invalid-holiday-api-key`). 키 원문은 브라우저로 가지 않는다 — 화면은 `GET /api/holidays/api-key`(admin)로 `{ configured }`만 받고 rules가 `settings/apiConfig` 읽기를 관리자까지 닫았다(B5-027). 저장은 받은 날짜의 원본을 transaction에서 읽어 이름·수동·자동 추가 표시가 같은 날짜를 건너뛴다 — 바뀐 것이 없으면 쓰기·감사·`holidays` 게이트 bump 0(응답 `changedDates`). 수동 표시 없는 항목(불러오기)은 수동 날짜를 덮지 않고(`keptManualDates`), 근로자의날은 `isAutoAdded`로 채우며, 없던 날은 `createdDates`로 알려 화면이 닫을 때까지 보인다(설계 D4-06). 월별 조회는 외부 API `resultCode` 오류를 502로 돌려주고, 인증 거부는 다른 라우트와 같은 코드(401·403 `active-user-required`·503 점검 — 끝난 세션 안내가 알아본다, A3-033)다 |
| `/api/unit-prices`, `/api/monthly-rates` | 장기요양 단가·월 시급. 단가표에는 등급별 재가급여 월 한도액 행(`service` = `재가급여 월 한도액`, 대상자 등급, 구간 0·0, 금액 = 한도액)도 든다 — 다른 모양은 400 `invalid-unit-price-input`. 급여 시급 키는 `{uid}/{급여 종류}`(돌봄코치·일용근로·주거코치 근무 — 겸직은 종류마다, 설계 D6-09) 또는 옛 `uid`(모든 종류의 기본값)이고 목록 밖 종류·자부담의 종류 키는 400 `invalid-monthly-rate-input`. 급여 표의 주거코치 줄은 주거코치 표 8항목 합(`applyPayrollRates`). 시급표의 새 사람(그 달·전달 표에 없던 것)은 급여 = 사용자 문서, 자부담 = 대상자 문서가 있어야 한다(400 `invalid-monthly-rate-target`) — 역할·활성은 보지 않는다(지난달 정산·'지난달 불러오기'가 막히지 않게, 설계 D3-03) |
| `/api/staff-attendance` | 직원 근태 저장/삭제, 연차 부여값. 부여값 `PUT { staffId, days: null }`은 키를 지운다(계정 문서만 있으면 된다 — 사용 중지 계정의 남은 값, 설계 D4-02). 숫자는 활성 관리자·사회복지사만 |
| `/api/worker-availability` | 지원인력 월 근무 불가·상시 요일 가용성 (admin·staff 읽기/쓰기). 상시는 PUT `weekly: null`·DELETE = 미설정(키 삭제), `{}` = 모든 요일 불가. 월별 비우기(빈 목록·DELETE)도 키 삭제('없음'은 키 삭제 하나 — 설계 D1-01). 채우는 PUT 대상은 활성 지원인력·주거코치만(아니면 400 `invalid-worker` — 공유 문서에 없는 id의 키를 쌓지 않는다), 비우기(DELETE·빈 목록·`weekly: null`)는 계정 문서만 있으면 된다(사용 중지·역할을 뺀 계정의 남은 키 — 설계 D4-02), `.`이 든 id는 400 `invalid-worker-availability-input`(A3-027). 사유는 앞뒤 공백 뗀 20자까지(`MAX_UNAVAILABLE_REASON_LENGTH` — 넘으면 400). 월 문서 쓰기는 `expireAt`(그 달 끝 + 1년 — TTL)을 함께 싣고, 그 날이 지난 달을 채우는 PUT은 400 `availability-month-expired`(비우기는 된다 — 설계 D8-06). GET은 사용 중지 인력의 키를 응답에서 뺀다(키가 있으면 인력 디렉터리 +1읽기). 화면은 '이달 한눈에'(칸을 누르면 사유)·'한 사람씩'(사유 칸·한 건씩 고치기) |
| `/api/worker-availability/mine` | 지원인력 본인의 그 달 근무 불가(사유 포함)·상시 시간 — 토큰 uid의 키만 잘라 준다(**worker 역할**, 겸직 포함, 아니면 403 `worker-required`). 읽기 전용, 홈 '내 근무 불가' 창을 열 때·달을 넘길 때만(읽기 2 + 인증, D8-08). `weekly: null` = 미설정, `{}` = 모든 요일 불가 |
| `/api/ai/parse-availability` | 문자·카톡의 근무 불가 사정을 구조화 (**저장하지 않음** — 사람이 검토 후 저장, 사유는 검토 행의 '사유' 칸 값만 저장하고 사유는 저장과 같은 20자 상한 `MAX_UNAVAILABLE_REASON_LENGTH` — `withReviewedReason`). 키 미설정이면 기능 숨김. Gemini로 가는 것은 아래 '배포 시 주의' |
| `/api/team-config` | 팀 목록 (admin) |
| `/api/reports/*` | 급여·자부담·월 사용량 집계 (reportSources 버전 게이팅 캐시). monthly-usage(현황 이월)는 admin·staff만 — 서버와 달력(`useCalendarData`)이 같은 술어 `canEditScheduling`을 쓴다. 이력을 받지 않는 계정의 현황은 이월 없이 이번 달 배정만 보인다(A3-003). 요청당 전체 재계산은 `MAX_FULL_RECOMPUTES_PER_REQUEST`(2)달·순차이고 남은 달은 `pendingMonths`로 알린다 — 달력은 부분 결과를 쓰지 않고 이어 받는다(A3-004) |
| `/api/schedules/mine` | 지원인력 본인 월 근무 (근무자별 버전 게이팅 캐시) — 본인 근무 ∩ 지금 담당인 **활성** 대상자(rules worker 분기와 같은 범위, B5-012). rules에 schedules 읽기 분기가 없는 주거코치 전용 계정은 남은 담당이 있어도 200 빈 목록(서버는 역할을 잃어도 `assigneeIds`를 치우지 않는다, A3-006) |
| `/api/schedules/by-clients` | 고른 대상자의 월 근무 (대상자별 버전 게이팅 캐시, 최대 30명 — 브라우저가 30명씩 나눠 보낸다). 주거코치에게는 메모·대상자 이름·작성 기록을 뺀 축소본(`toCoachViewSchedule`). 관리자 경로도 활성 대상자만 캐시로 넘긴다(`knownClientIds`) |
| `/api/schedules/by-workers` | 고른 지원인력의 월 근무 — 겹침·주 52시간 판정용. **대상자 식별자를 빼고** 돌려준다 (근무자별 캐시 재사용, 최대 30명). id는 문서 id 규칙·128자(`isValidEntityId`)가 아니면 400, 인력 디렉터리 밖 id는 빼서 캐시 문서를 만들지 않는다(`knownWorkerIds` — worker-summary도 같다) |
| `/api/schedules/worker-summary` | 지원인력 1명·1달의 대상자 → 서비스별 실근무·가산·장기요양 금액. **담당·팀 밖 대상자는 이름·id·등급 없이** "다른 팀 대상자 A"로 (admin·staff) |
| `/api/clients/search` | 대상자 이름 검색 — `{id,name,team}`만 최대 20건, **2글자 이상**·사용자별 10분 60회 (주거코치의 유일한 대상자 경로) |
| `/api/directories/rebuild` | 파생 요약 문서 자가 치유 (조각·누락 감지 시 원본에서 재생성, 사용자별 1시간 5회). admin이 아닌 화면의 인력 목록은 users 폴백 없이 이것에 기댄다. 공휴일 색인은 올해와 화면이 보낸 해(`?holidayYears=2025,2026` — 4개까지·올해 ±10년, 틀리면 400 `invalid-holiday-years`) 중 하나라도 조각이면 다시 쓴다 |
| `/api/signup` | 자가 회원가입 (무인증). 하루(24시간 창) 100건 → 승인 대기 30건 → IP 분당 5건 → 전역 분당 30건 순으로 막는다. IP는 플랫폼 헤더(`x-vercel-forwarded-for`→`x-real-ip`, IPv6 /64)만 쓰고 클라이언트 `X-Forwarded-For`는 읽지 않는다 |
| `/api/admin/*` | 계정 생성·활성 상태·비밀번호 초기화·가입 승인·데이터 초기화. staff가 손대는 계정은 `canStaffManageWorkerAccount` ∧ `staffLinkedToWorker`로 판정(아래). 계정 생성·수정·가입 승인은 `roles` 배열만 받고 모르는 값이 하나라도 섞이면 400 `invalid-roles`(`parseRolesInput` — 단일 `role`도 400, B2-012·설계 D5-04). 계정 수정의 빈 소속·메모는 키를 지우고(D1-01), 팀은 `settings/teamConfig.teams`와 대조한다(지금 팀은 유지 — 400 `invalid-team`). 관리자 본인 사용 중지 400 `cannot-deactivate-self`, 마지막 활성 관리자의 사용 중지·관리자 역할 빼기 409 `cannot-remove-last-admin`(대상 문서 쓰기와 같은 트랜잭션에서 센다 — `server/access/activeAdmins.ts`, 막히면 먼저 바꾼 Auth를 되돌린다 `revertAccountMutation`). 계정 수정·사용 중지·가입 승인의 경로 uid 형식이 틀리면 400 `invalid-uid`. 승인 대기 계정은 사용 스위치로 켜지 않는다(409 `account-pending-approval` — 가입 승인으로, 설계 D4-02). 계정 화면의 사용 중지·다시 켜기·역할 변경은 확인 창이 내일부터의 근무·담당 건수와 남은 키 비우기를 묻는다. 데이터 초기화(`/api/admin/data-reset`)의 점검 표시는 `running`이고 10분 안에 갱신됐을 때만 인증 API를 503으로 막는다(`isDataResetLockActive` — 멈춘 `running`은 점검 아님, D4-03). 관리 › 데이터가 GET으로 상태(진행 중·멈춤·실패)를 보이고 같은 POST가 '이어서 초기화'다. Auth와 사용자 문서의 어긋남(`GET /api/admin/accounts` — 이름은 싣고 이메일은 없다)은 관리 › 데이터 '계정 점검'이 누를 때만 부른다(D9-04) |
| `/api/admin/schedule-recalc` | 저장된 근무 다시 계산(**admin**, `checkRevoked`) — 관리 › 데이터 '근무 다시 계산'과 공휴일·자정 분할을 바꾼 화면의 '영향 받는 근무' 칸. 날짜(92일까지 — 또는 날짜 목록 `dates` 31일까지, 가까운 날짜끼리 묶어 범위마다 읽는다)·서비스·선택 대상자 `clientId`(그 대상자만 — 같은 인력의 다른 대상자 활동지원·자부담도 읽어 일 4h 캡을 함께 맞춘다, 없는 대상자 400 `invalid-recalc-client`)를 받아 `apply: false`면 바뀔 근무·돌봄코치 한도 알림만(쓰기 0), `true`면 다시 읽고 다시 계획해 스크립트와 같은 배치(근무 + 게이트·신호 90건씩)로 쓴다. 읽은 뒤 바뀐 근무는 건너뛴다(`lastUpdateTime` 전제 조건 — `skippedCount`). 읽는 범위의 근무가 3,000건을 넘으면 400 `invalid-recalc-too-many`, 사용자별 1시간 20회. 고친 것이 있으면 변경 이력 '근무 다시 계산' 1건(도중에 멈추면 '도중에 멈춤') |
| `/api/admin/retention` | '오래된 기록 정리'(**admin**, `checkRevoked`, 사용자별 1시간 10회 — 설계 D8-06·D10-08). 관리 › 데이터 카드가 `apply: false`(세어 보기 — 근무 불가 문서 전부·버킷 count·옛 캐시 id만 읽는다)와 `apply: true`(정리)를 부른다: 보존 기간이 지난 근무 불가 월 문서를 지우고 남는 달에 `expireAt`을 붙이고, 창이 시작된 지 이틀 넘은 호출 제한 버킷(`RATE_LIMIT_BUCKET_STALE_AFTER_MS` — 1회 1,000건, 남으면 `bucketsRemaining`)과 옛 `reportCaches/monthlyUsage-{YYYY}`를 지운다. 배치 450건씩, 바꾼 것이 있으면 변경 이력 '오래된 기록 정리' 1건(도중에 멈추면 '도중에 멈춤') |
| `/api/admin/read-usage` | 오늘(태평양 자정 이후) Firestore 읽기·쓰기 수 — **Cloud Monitoring**에서 받는다(Firestore를 세지 않는다). 관리 › 시스템 › 데이터 `/settings/data` 카드용, 인스턴스 1분 캐시 |
| `/api/admin/read-meter` | 오늘 읽기의 출처(설계 D7-03) — 계측 문서 `readMeter/{태평양 날짜}` 1건의 서버 경로·화면 구독별 상위 + Monitoring 총량 − 두 계측 = 못 센 몫(rules `get()`·한 번 읽기·오래 끊겼다 다시 붙은 구독). 관리 › 데이터 '읽기 나눠 보기'가 누를 때만, 점검 중에도. 계측이 꺼진 배포는 읽지 않고 `disabled` |
| `/api/read-usage` | 오늘 Firestore 읽기 수 하나(**admin·staff** — Cloud Monitoring, 관리자 카드와 같은 인스턴스 1분 캐시). 지난달 복사·패턴 적용·CSV 패널이 보낼 근무가 생기면 받아(탭 1분 기억) '이 작업 예상(같은 계획의 청크별 서버 읽기 합) + 오늘 쓴 읽기'가 하루 한도를 넘을 것 같으면 '여러 날에 하세요'를 띄운다 — 막지 않고, 못 받으면 알리지 않는다(설계 D7-05) |
| `/api/read-meter` | 브라우저 리스너 읽기 보고(**토큰만** — `requireIdToken`, 사용자 문서·점검 표시를 읽지 않는다, 읽기 0). 목록 밖 라벨·부풀린 값은 버리고(`parseBrowserMeterReport`) 같은 사람 20초에 1회만 더한다 |

`auditLogs`는 클라이언트 write 금지입니다. 서버 트랜잭션/배치 안에서 기록합니다.

⚠️ **staff가 다룰 수 있는 계정은 `canStaffManageWorkerAccount`(`domain/access/roles.ts` — 역할이 worker 하나뿐)로 판정한다.**
`hasRole(target, "worker")`만 보면 역할 합집합 때문에 worker를 겸한 admin·staff·coach도 통과해, 사회복지사가 겸직 관리자의
비밀번호를 재설정해 관리자 권한을 얻을 수 있었다(A3-001). `/api/admin/reset-password`·`PATCH /api/admin/users/[uid]`(소속·메모)·
홈 '담당 지원인력' 카드가 이 하나를 쓴다. 두 계정 경로는 그 위에 **활성 담당 대상자를 함께 맡는지**를 본다 — `staffLinkedToWorker`
(`domain/access/permissions.ts`, 조회 `server/access/staffWorkerLink.ts` — 지운 대상자는 세지 않는다, 설계 D3-05). 재설정은 성공 뒤 `revokeRefreshTokens`로 세션 갱신을 끊는다(실패는 기록만 —
이미 발급된 ID 토큰은 `checkRevoked`를 쓰지 않아 최대 1시간 유효하다).

⚠️ **임시 비밀번호(`mustChangePassword`) 계정은 서버가 403 `must-change-password`로 막는다** — 예외는 `/api/account/password`뿐(무엇도 바꾸지 않는 계측 보고 `/api/read-meter`는 사용자 문서를 읽지 않아 이 판정 밖이다).
비밀번호 변경은 로그인 10분 이내만(`domain/access/recentLogin.ts`, 아니면 403 `recent-login-required`). 토큰 폐기 확인(`checkRevoked`)은
`/api/account/password`·`/api/admin/*`만 — 요청마다 Auth 호출 1회. 변경 화면은 바꾼 뒤 새 비밀번호로 다시 로그인한다.
Auth를 먼저 바꾸고 임시 표시 끄기·변경 이력을 쓴다 — 기록이 실패하면 한 번 더, 그래도 실패하면 500 `password-changed-record-failed`(비밀번호는 바뀌었다 —
화면이 '바뀌었다'고 알리고 새 비밀번호로 다시 로그인, 임시 표시가 남았으면 한 번 더 바꾼다, D10-05). 순서를 뒤집지 않는다: Auth가 거부하면 임시 표시만 풀린 계정이 남는다.

⚠️ **끝난 세션(로그인 만료·폐기·계정 사용 중지)은 `services/api-client` 한 곳이 알아본다**(판정표 `domain/access/sessionEnd.ts`,
사용자 결정 2026-11-18 A4-012). 403 `active-user-required`는 바로 올리고, 401 `invalid-token`·`missing-token`은 토큰을 강제로 새로 받아
보고(`lib/session-end`의 `probeSessionEnd` — 동시에 실패한 요청은 1회를 나눠 쓴다) 웹 SDK가 거부할 때만 올린다 — 서버는 공개키·사용자
조회 실패에도 401을 낸다. 웹 SDK가 스스로 로그아웃한 것은 `lib/auth-context`가 같은 확인으로 올린다(같은 uid 재로그인 뒤에는 새 사용자로).
`AppProviders`가 등록한 안내(`features/app-shell/sessionEndNotice.ts`)가 10초에 한 번 토스트 → 로그아웃(대상자-월 캐시 정리) →
`/login?session=expired|inactive`(로그인 화면이 같은 띠). 보통 권한 403·`must-change-password`·`recent-login-required`는 올리지 않는다.
민감 경로(`checkRevoked`)의 Auth 비활성은 403 `active-user-required`다(예전 401). 앱이 닫혀 있는 동안 끝난 세션은 안내 없이 로그인 화면이 나온다.
**오류 응답은 코드만 싣는다** — 코드는 오류 코드표 `src/domain/shared/apiErrorCodes.ts`(코드 → 묶음·HTTP 상태·기본 문구, `ApiErrorCode` 타입) 하나에 있다.
`apiError`는 `ApiErrorCode`만 받고(tsc), `apiErrorResponse`는 표에 없는 메시지를 `Internal server error`(500)로 바꾸고 상세는 서버 로그에 남긴다.
새 오류는 표에 먼저 올리고 코드로 던진다 — 업무 거부는 4xx(500은 서버 실패만), 화면 문구는 `apiErrorText`(표 문구 + 기능별 덮어쓰기)로 읽는다.
본문은 JSON 객체만 받는다(`readJsonBody` → `invalid-json` 400).

**근무 저장 트랜잭션**은 이 저장소에서 가장 복잡한 경로입니다 — 읽기 순서·조회 범위·
재배분·캐시 무효화가 얽혀 있고 과거 버그 4건이 전부 여기서 나왔습니다.
손대기 전에 `docs/구동흐름도.md` §1을 읽으세요.
라우트(`server/routes/schedules.ts`)는 단계를 **조립만** 한다 — 저장 읽기 `server/schedules/scheduleSaveReads.ts`·삭제 읽기
`server/schedules/scheduleDeleteReads.ts`·대상자-월 캐시 write-through `server/schedules/clientMonthWriteThrough.ts`·문서 조립과 쓰기
`server/schedules/scheduleWriteAssembly.ts`. 서로 기대지 않는 읽기는 의존 단계마다 함께 보낸다(`readConcurrently` — `server/schedules/scheduleTransaction.ts`):
저장 ① 수정 대상 → ② 날짜·연간 락 → ③ 대상자·인력 문서·두 축 `in` 청크·겸직 주거코치·공휴일 색인·돌봄코치 연간 → (판정·재배분 뒤) 캐시,
삭제 ① 지울 근무 → ② 대상자·락 → ③ 형제·공휴일 → 캐시. ⚠️ **락은 따로 한 단계이고 검증 조회는 락을 기다린다** — 함께 보내면 조회가 락보다
먼저 처리된 틈에 겹치는 두 저장이 둘 다 통과할 수 있다. 에뮬레이터는 이 틈을 드러내지 않아 가짜 DB 불변식(`expectValidationAfterLocks`)이 지킨다.
읽기가 실패하면 모두 끝난 뒤 **단계 순서의 첫 오류**를 던진다 — `Promise.all`로 바꾸지 않는다(SDK 재시도 판단이 도착 순서에 달린다).
읽기 단계(단계마다의 읽기 집합)·조회 조건·커밋 전 쓰기 수는 `server/routes/schedules.mutationTrace.test.ts` 지문이, 저장 판정·결과는
`schedules.saveRules.test.ts` 지문이 고정한다(가짜 DB 한 벌 `server/schedules/scheduleRouteFakeDb.ts` — 과금 읽기·왕복도 센다). 단계를 바꾸면 지문이 바뀐다.
실제 인증 경계·레이트리밋 버킷으로 분기마다 '거부하면 아무것도 쓰지 않는다'는 에뮬레이터 `tests/integration/scheduleSaveBranches.route.test.ts`가, 저장·삭제·사전 판정
트랜잭션 조회 모양의 복합 색인은 `src/server/schedules/scheduleQueryIndexes.test.ts`가 `firestore.indexes.json`과 정적으로 대조한다(에뮬레이터는 색인을 강제하지 않는다).
판정·재배분·무효화 계획 뒤 **마지막 읽기**로 write-through가 저장·삭제하는 근무(수정 전 포함)의 대상자-월 캐시(8개 이하일 때만)와 그 게이트를
읽어, 찍힌 값 = 지금 게이트인 캐시만 커밋 뒤 근무로 고쳐 커밋 뒤 게이트 값으로 찍는다 — 없음·낡음·256 KiB 초과·쓰기 몫 부족은 무효화만
(마이그레이션도 무효화만). 그래서 그 대상자-월 캐시가 있으면 같은 대상자-월의 동시 저장은 날짜가 달라도 캐시·게이트에서 부딪혀 한쪽이 다시 돈다(다 쓰면 409 `schedule-busy`).
커밋 전 쓰기 수(`assertScheduleTransactionWrites`)는 저장·형제·락 + 캐시 무효화 계획의 항목 수 + 고친 캐시 수이고(다른 달 형제 포함, 고친 캐시는
남은 몫만큼만 — write-through 때문에 409가 새로 나지 않는다), POST·DELETE 식은 각 라우트에 따로 둔다(A3-022). 일괄 비용 미러(`bulkOperationCost.ts`)와
청크 셈(`chunkedSaveCost.ts` — 기존 근무를 다 넘기면 가짜 DB로 잰 라우트 읽기와 같다)은 테스트가 라우트 계획과 대조한다.
**항목 판정의 정본은 `domain/schedule/scheduleWriteCheck.ts`**(`checkScheduleWrite`·`checkScheduleWriteBatch`) — staff 범위(저장할 대상자 담당 → 수정 전
대상자 담당 — 담당 밖·문서 없음은 상태를 보기 전에 `unassigned-client`, 설계 D3-05) → 대상자 활성 → 인력(문서·역할·활성·담당) → 수정 전 대상자가 지운 담당 대상자면
`client-not-found`(`domain/access/permissions.ts`의 `staffClientMutationError` 하나를 대상자 설정·근무 삭제·할 일·패턴도 쓴다) → 인력 축 겹침(공백 예외는 `checkWorkerOverlap` 안) → 대상자 축 겹침(2인 지원·정원) → 일일 한도(`findDailyLimitExcess`) →
돌봄코치 연간 한도 순서로 첫 실패의 오류 코드를 낸다. 같은 요청은 순서대로(통과한 근무가 다음 항목의 풀에 들어간다). 서버 저장 루프가 첫
소비처이고, 근무 창·끌기(`validateScheduleSave` — `domain/schedule/scheduleSaveValidation.ts`, 훅 `features/calendar/modals/useScheduleSave.ts` —
근무 창은 입력 `useScheduleForm.ts`·미리보기 `useScheduleCalcPreview.ts`·삭제와 되돌리기 `useScheduleDelete.tsx`·자동 추천 `useWorkerSuggestion.ts`를 엮기만 한다)·
일괄 작성/수정(`bulkSchedulePlan`)이 화면 데이터로 같은 함수를 돌린다 — 같은 입력이면 같은 오류 코드·같은 문구다.
사회복지사의 실제 근무표는 같은 판정을 **서버 사전 판정**(`/api/schedules/check` — `ScheduleEditorApi.serverCheck`)으로 받는다 — rules가 근무자
축을 거부해 화면 판정은 볼 수 있는 대상자 전원 × D±1을 읽어야 했다. 화면은 2인 표시를 붙이거나 뗄 때만 저장할 대상자의 그날 ±1일을 읽는다.
관리자·시나리오는 화면 판정 그대로다.
⚠️ **시나리오 편집은 배정할 수 없는 인력(담당 아님·역할 없음·사용 중지·목록에 없음)만 막지 않는다**(사용자 결정 2026-11-18). 쓰기 대상이
스냅샷인 api(`ScheduleEditorApi.target`이 `"scenario"` — `useScenarioEditor`만 붙인다)에서 근무 창·끌기가 `invalidAssignment: "warn"`으로 그 판정만
건너뛰고(staff 담당·겹침·2인 지원·일일·연간 한도·비활성 대상자는 그대로 막는다) "시나리오에 넣었습니다. 다만 ○○ 님은 … 반영할 때 막힙니다"를 띄운다.
반영 확인 창은 새로 쓸 근무 중 서버가 **배정 판정으로** 막을 것(화면 목록에 있는 활성 대상자의 근무)을 인력·이유별로 보이고(`findPromoteAssignmentIssues`) **보내기 전에 막는다** — 그대로 보내면 삭제
뒤 저장이 거부돼 반만 반영된 달이 남는다(겹침·비활성 대상자 같은 다른 거부는 예전처럼 중단 + 복구). 인력 목록을 받기 전에는 '불러오는 중'으로 막기만 한다. 실제 근무표·서버는 그대로 막고, 서버 라우트는
이 옵션을 넘기지 않는다(본문으로 닿지 않음을 `schedules.saveRules.test.ts`가 고정).

## 읽기 예산 (Spark 무료 한도)

읽기 50,000/일이 이 앱의 실질적 설계 제약이다. 사용자 수가 아니라 **동작 1회당 읽기**가
비용을 정하고, 그것이 역할별 인원만큼 곱해진다. 지켜야 할 규칙 넷:

1. **화면에 그리지 않는 것은 구독하지 않는다.** 달력은 대상자를 고르기 전에 근무를 한 건도
   그리지 않는다 — 그래서 `getCalendarClientScope`는 `null`(무스코프)을 절대 반환하지 않는다.
   달력 월 구독(`subscribeSchedulesByMonthForUser`·`subscribeTodosByMonthForUser`)은 대상자 스코프를 `string[]`로만 받는다
   (센터 전체 분기는 지웠다 — null은 tsc 오류, A4-013). 레이어가 꺼져 있으면(주거코치) 구독도 걸지 않는다.
2. **검증 조회는 관여하는 축만 읽는다.** 겹침·일일 한도는 같은 근무자 또는 같은 대상자
   안에서만 성립한다(`fetchSchedulesForMutationScope`). ⚠️ 단 staff·worker에게 `workerId`
   축을 걸면 안 된다 — rules는 필터가 아니라 거부기라 담당 밖 문서가 섞이면 쿼리 전체가 거부된다.
   `in` 청크 구독·조회는 `services/firestore-chunks.ts`(`subscribeInChunks`·`getDocsInChunks`, 9개씩 — rules get() 예산) 한 벌이고 축 조건은 호출부가 정한다.
   사회복지사의 저장 사전 검증은 그래서 서버 사전 판정(`/api/schedules/check`)이 Admin SDK로 관여 축만 읽는다(담당 15~40명 평균 43~185 → 17~21).
3. **전원이 똑같이 읽는 데이터는 문서 1건으로 접는다**(공휴일·인력 디렉터리).
   그리고 **캐시 무효화 입도를 소비 단위에 맞춘다** — 조직 단위 버전으로 게이팅하면
   누가 어디서 1건만 저장해도 전원의 캐시가 식어 상시 콜드가 된다.
   조직 전체를 집계해야 하는 캐시(현황 이월)는 게이트에 **대상자 맵**을 두고 미스 때 바뀐 대상자만
   다시 읽는다(아래 데이터 모델의 `reportSources/schedules-{YYYY-MM}`).
4. **화면에 그리는 데이터인데도 많으면, 실시간과 payload를 분리한다.** 낱개 리스너를 쓰는 한
   문서 1건 = 1 읽기라 스코프로는 더 못 줄인다. 무거운 payload는 서버 집계 캐시로 받고
   실시간으로는 "바뀌었다"는 **신호만** 듣는다(`scheduleVersions`). 담당 15명 월 근무가
   ≈900건 → ≈45건이 된 방식이다. 받은 결과는 **브라우저에 대상자-월 단위로 남기고**
   (`services/client-month-cache.ts`), 신호의 월별 카운터로 만든 도장이 달라진 대상자만 다시 받는다
   (`services/client-month-schedules.service.ts`). 창 전환·탭 복귀·새로고침·다른 달 저장은 요청 0이다. 저장한 사람의 재요청도 대개
   히트다 — 저장 트랜잭션이 그 대상자-월 캐시를 고쳐 쓴다(write-through, 저장 1건 끝에서 끝 58.5 → 27.5읽기 — 가짜 DB).
   사회복지사 홈(오늘~7일)도 같은 캐시를 쓴다(`subscribeClientRangeSchedules`). 지원인력 달력(`/mine`)은
   신호가 없어 화면 복귀 때 10분이 지났을 때만 다시 받는다.
   ⚠️ **창 포커스·탭 복귀로 다시 받지 않는다** — 그 재요청이 2026-10-15 한도 초과의 큰 몫이었다.

일일 총합의 큰 몫은 세션 읽기다(모델: 사회복지사 ≈14,900·지원인력 ≈11,400·관리자 ≈7,100 — rules `get()`·점검 표시 포함). 단건 저장 60건은 ≈6,200이고
1건은 사회복지사 ≈108·관리자 ≈93이다(그중 근무자 `/mine` 다음 진입 미스 ≈44가 가장 크다). 저장 경로는 과거 버그 4건이 전부 나온 곳이라
검증 조회의 축을 좁혀 줄이지 않는다 — 판정은 그대로 두고 사전 검증의 출처(서버 사전 판정)와 저장 뒤 재요청(write-through)만 바꿨다.

`npm run measure:read-budget`(tsx)이 **평균일의 읽기·쓰기·삭제**를 게이트한다(경보 70% · 실패 100%). 2026-12-16 모델(목표 규모,
추정 — 설계 D7-02로 rules `get()`·점검 표시·관리 화면·리포트·이월 부분 미스를 넣고 두 번째 세션·관리자 현황·주거코치 레이어·월초 일괄을 고쳤고, 근무 창 근무 불가 알림을 더했다)은
평균일 읽기 ≈46,100(92% — **경보선 위**)·쓰기 ≈1,090이고, 월초 피크일(30명 묶음 5개 + 가입 상한 — 읽기 ≈59,000)은 한도를 넘는다 —
월초 일괄은 여러 날에 나눈다(30명 지난달 복사 1회 ≈2,500 — 일괄 패널이 오늘 쓴 읽기와 견줘 넘을 것 같으면 알린다, `/api/read-usage`). 실측은 **읽기 계측기**로 맞춘다(설계 D7-03) — 서버 핸들러는 첫 줄 `meterRoute("메서드 경로")`로
Admin SDK 읽기를 경로별로 세고(`src/server/firebase/readMeter.ts`), 브라우저 구독은 `listenMetered(라벨, …)`(`src/services/read-meter.ts` — `onSnapshot` 직접 호출 금지)로 세어
`POST /api/read-meter`로 보낸다. 둘 다 인스턴스·탭 메모리에 모아 5분마다 `readMeter/{태평양 날짜}`에 병합(increment)한다 — 붙이는 자리는 구조 테스트
`src/architecture/read-meter.test.ts`가 강제한다. 에뮬레이터·단위 테스트에서는 꺼지고 `READ_METER=0`(서버)·`NEXT_PUBLIC_READ_METER=0`(브라우저)로 끈다. 관리 › 데이터 '읽기 나눠 보기'가 보인다. 모델·가정·갱신일은 `scripts/lib/readBudgetModel.ts`
(`MODEL_UPDATED_AT`), 일괄 작업 식은 `src/domain/schedule/bulkOperationCost.ts`. 상세는 `docs/deployment/firestore-free-tier-optimization.md`.
⚠️ **2026-10-15에 한도를 다시 넘었다.** 위 모델은 재요청 증폭(포커스·신호마다 선택 대상자
전원 재요청)과 1회 6,000~12,000건짜리 조회(30명 초과 폴백·패턴 적용·조직 단위 리포트 미스)를
세지 않는다. 원인 후보와 대책은 `docs/firestore-read-reduction-plan-2026-10-15.md`.

## Firestore Rules

- `clients`·`schedules`·`todos`·`houseCoachShifts`·`patterns`·`holidays`·`settings`·
  `unitPrices`·`staffAttendance`·`auditLogs`·`scheduleScenarios`의 직접 쓰기는 차단하거나
  서버 경계로 제한합니다.
- 대상자 CRUD·한도 수정은 `/api/clients`로만. staff는 담당 대상자의 서비스 설정 필드만 수정 가능.
- `users`는 **본인·admin만** 읽는다(get·list — 본인 get은 비활성이어도 열린다). staff·coach의 인력 목록은 `directories/workers` 1건뿐이고
  `subscribeWorkers`의 users 폴백은 admin 화면만 켠다(`{ usersFallback }`). ⚠️ `!roles.hasAny([...])` 같은 부정 조건으로는 목록을
  좁힐 수 없다 — 목록은 쿼리 조건으로 판정돼 겸직 관리자 문서가 그대로 나왔다(B5-003).
- ⚠️ **지운(비활성) 대상자는 admin만 읽는다** — `clients` 읽기와 `assignedToClient`·`clientTeamVisible`이 대상자 `isActive == true`를
  본다(근무·할 일·패턴·신호도 함께 닫힌다, get() 수는 그대로). staff·worker의 clients 목록 조회는 `isActive == true`를 함께 건다.
  대상자 문서를 직접 읽는 서버 경로(by-clients·worker-summary·현황 이월 범위·`/api/schedules/mine`의 담당 조회)도 `isActive`를 본다(B5-012).
- ⚠️ **worker는 `clients`를 읽지 못한다**(get·list 모두 — 업무 결정 2026-11-10, B5-011). 담당 대상자는 `/api/clients/mine` 요약만 받는다
  (`subscribeScopedClients`가 `readsAsWorkerOnly`이면 `subscribeAssignedClients`로 보낸다). schedules·todos의 담당 판정은 rules 안의
  `get()`이라 그대로 동작한다. 겸직(staff·admin+worker)은 합집합이라 기존 접근을 유지한다.
- ⚠️ **worker는 `visibleToWorkers == true`인 할 일만 읽는다**(B5-013). worker 할 일 쿼리는 이 조건을 반드시 건다 — 빠지면 쿼리 전체가
  거부된다. 필드가 없는 기존 할 일은 사회복지사만 본다. 할 일을 다시 저장하는 경로는 공개 범위를 실어야 한다(실행 취소 포함).
- `scheduleScenarios` 읽기는 **admin이거나 `ownerId == uid`**일 때만.
- ⚠️ **주거코치(coach)는 `clients`·`schedules`·`todos`에 접근할 수 없습니다** — `get`도
  `list`도 안 됩니다. 규칙은 "검색으로 찾았는지"를 판단할 수 없으므로, "검색으로만 열람"은
  **대량 열거를 어렵게 하고(2글자·호출 한도 — 부분일치라 완전히 막지는 못한다) 서버 경계(`/api/clients/search`·`/api/schedules/by-clients`)를 거치게**
  하는 방식으로 강제합니다. 단건 `get`까지 막는 이유는 검색이 준 id로 대상자 문서를 통째로
  읽으면 바우처·장기요양 금액이 노출되기 때문입니다. coach가 유지하는 것은
  `houseCoachShifts`·`directories/workers`·`holidayIndex`·`settings/houseCoachConfig` 등
  대상자 정보가 아닌 데이터뿐입니다.
- ⚠️ **`workerAvailability`는 브라우저가 직접 읽지 않습니다**(rules `false` — 설계 D3-06). 문서 1건에 전 인력의 근무 불가 일정과
  사유가 들어 있어, 화면은 서버 API(`/api/worker-availability` — admin·staff)로만 받습니다. 근무표를 짜는 사람은 봐야 하므로 사회복지사는
  그 API로 **팀·담당과 무관하게 전 인력분**(사유 포함)을 받는다 — 설계 범위다(B5-022). coach·worker는 받지 못한다.
  쓰기도 서버 경계만 — 한 문서를 여럿이 나눠 쓰므로 브라우저가 직접 쓰면 남의 항목을 덮습니다.
  지원인력 본인은 rules가 아니라 `GET /api/worker-availability/mine`(본인 키만 잘라 준다, 읽기 전용 — D8-08)으로 홈 '내 근무 불가'에서 본다.
- ⚠️ **`settings/apiConfig`(공휴일 API 키)는 관리자도 브라우저로 읽지 않는다**(B5-027). 다른 `settings/*`는 admin 읽기 그대로이고 둘만 따로 넓다 —
  `houseCoachConfig`(근무 코드)는 admin·staff·coach, `teamConfig`(팀 목록)는 admin·staff(설계 D3-06). 코치별 급여 파라미터는 근무 코드와 나눠
  `settings/houseCoachPayroll`(admin만)에 둔다 — 주거코치 근무 메모는 교대 근무표라 코치끼리 그대로 보이고, 입력칸이 그렇게 알린다.
- ⚠️ **`directories/{id}`는 문서마다 읽는 역할이 다릅니다** — `workers`는 admin·staff·coach, `clients`는 admin만. 같은 컬렉션의
  `directories/clients`(검색용 요약)에는 센터 전 대상자의 이름·팀이 들어 있어, 와일드카드로
  열면 `clients`의 담당 ∪ 팀 스코프와 coach의 검색 경계가 한 번에 무너집니다.
  파생 요약을 추가할 때는 **문서마다 읽기 범위를 명시**하세요.
- ⚠️ Firestore는 목록 쿼리에서 **한 문서라도** 규칙에 걸리면 쿼리 전체를 거부합니다.
  staff용 조회에는 반드시 권한 스코프(`getValidationClientScope`)를 겁니다.
- 테스트: `tests/firestore/firestore.rules.test.ts`.

## 데이터 모델 요약

주요 컬렉션: `users`, `clients`, `schedules`, `todos`, `houseCoachShifts`, `patterns`,
`holidays`, `settings`, `unitPrices`, `monthlyRates`, `staffAttendance`, `auditLogs`,
`scheduleScenarios`, `reportCaches`, `reportSources`, `scheduleVersions`,
`scheduleMutationLocks`, `scheduleMutationRateLimits`, `workerAvailability`.

**파생 요약 문서**(원본 쓰기와 **같은 batch/transaction**에서 갱신): `holidayIndex/{YYYY}`(공휴일 연 1건),
`directories/workers`(활성 지원인력·주거코치 1건). ⚠️ 증분 갱신(`merge: true`)은 문서가 없으면 만들어 조각이 생긴다 —
`complete` 표시는 전체 재작성만 찍고, 읽는 쪽은 표시가 없으면 원본으로 폴백하며 `POST /api/directories/rebuild`로 재생성을
요청한다(정본 `server/directory/rebuildDerivedDocs.ts` 머리 주석 — 운영자가 할 일 없음). ⚠️ merge는 맵을 **깊게 병합**해 키를 빼도
옛 값이 남는다 — 항목은 `directoryEntryMergePayload`(`server/directory/entryMerge.ts`)로 쓰고, 선택 필드를 늘리면
`WORKER_DIRECTORY_OPTIONAL_FIELDS`·`CLIENT_DIRECTORY_OPTIONAL_FIELDS`에도 넣는다(docs/errors.md 2026-09-02).
`directories/clients`(대상자 이름·팀 1건)는 **관리자만** 직접 읽는다(관리자 홈 — 원본 ≈150건 대신 1건, A6-084). 다른 역할은 검색 API로만 닿는다.
`reportCaches/workerMonth-{uid}-{YYYY-MM}`는 지원인력 본인 월 근무 캐시로,
`reportSources/schedulesWorker-{uid}-{YYYY-MM}` 버전으로만 무효화된다 —
**다른 사람 근무가 저장돼도 히트를 유지한다**(이게 이 분할의 핵심이다).
`reportCaches/clientMonth-{clientId}-{YYYY-MM}`는 같은 원리의 대상자 축으로,
`reportSources/schedulesClient-{clientId}-{YYYY-MM}` 버전으로 게이팅한다. 근무 저장·삭제 트랜잭션은 맞는 대상자-월 캐시를 무효화 대신
고쳐 쓴다(write-through — 위 근무 저장 트랜잭션). 근무자-월 캐시는 무효화만 한다(저장 직후 다시 받는 화면이 없다).
**`reportSources/schedules-{YYYY-MM}`**(조직 월 게이트 — 급여·자부담·현황 이월)는 `version`과 **대상자 맵**
`clients.{clientId}`·`trackedVersion`을 싣고, 현황 이월 캐시(`server/cache/monthlyUsageCache.ts`)는 미스 때 **값이 달라진
대상자만** 다시 읽는다(문서 모양·안전장치의 정본은 `server/cache/scheduleMonthGate.ts` 머리 주석). 올리는 쪽은
`server/schedules/scheduleCacheBumps.ts`(`planScheduleCacheBumps`·`queueScheduleCacheBumps`) 한 벌이다 — 저장·삭제·마이그레이션이
같은 계획으로 조직·근무자·대상자 월 게이트와 신호를 올린다. ⚠️ 이 게이트를 `queueReportSourceBumps("schedules", …)`로 올리면 맵이 빠져 매번 전체 재계산이 된다.

**`scheduleVersions/{clientId}`**는 달력이 실시간으로 듣는 dirty 신호다(payload 없음).
무거운 월 근무는 위 캐시로 받고 여기서는 "이 대상자가 바뀌었다"만 흘린다 — 담당 15명을
펼쳐도 실시간 구독이 문서 15건이다. 문서는 **대상자 단위**(rules가 단순하고 `in` 9명 청크 2개로 15명)지만
안에 **월별 카운터** `months.{YYYY-MM}`(근무 시작일의 월 — 서버 게이트와 같은 키)와
`trackedVersion`(월과 함께 올린 횟수)을 싣는다. 브라우저는 보고 있는 달의 전월·당월·익월 카운터와
`version − trackedVersion`(월을 모르는 변경)을 묶은 도장으로 판정한다(`domain/schedule/clientMonthSignal.ts`).
월 없이 `version`만 올리는 쓰기가 생기면 이 차이가 늘어 무조건 다시 받으므로 낡은 화면이 되지 않는다. 신호 증가는 반드시 원본 쓰기와 **같은
transaction**에서 한다 — 따로 두면 저장은 됐는데 화면이 갱신되지 않는 상태가 생긴다.
저장 항목뿐 아니라 **수정 전 문서와 가산 재배분으로 바뀐 형제의 대상자**도 포함해야 한다.

역할 값은 `admin`·`staff`·`coach`·`worker`입니다(예전 문서의 `houseCoach` 표기는 쓰지 않습니다).

**멀티롤(겸직)**: `users` 문서는 `roles: UserRole[]`가 정본이고 `role`은 대표 역할
(=`roles[0]`, 표시·하위호환용)입니다. 한 계정이 여러 역할을 동시에 가질 수 있습니다
(예: 주거코치 + 지원인력). 권한은 "보유 역할 중 하나라도 허용하면 허용"하는 합집합입니다.
역할 판정은 `src/domain/access/roles.ts`(`getUserRoles`/`hasRole`/`hasAnyRole`/
`canEditScheduling`/`canReadAllClients`)와 rules의 `rolesOf()`/`hasRole()`로 일관 처리하며,
`roles`가 없는 레거시 문서는 `[role]`로 폴백합니다. 빈 `roles` 배열은 다르다 — rules는 역할 없음, `getUserRoles`는 `role`로 폴백한다.
둘이 갈리는 모양(빈 배열·알 수 없는 값뿐인 배열·문자열)에서는 rules가 더 엄격하고(키가 없으면 둘 다 `role`, 맵 값만 rules가 더 넓다), 사용자 문서는 서버만
비어 있지 않은 `roles` 배열로 쓰므로(빈 배열 400 `invalid-roles`) 상승 경로는 없다(B5-023).
⚠️ **근무를 직접 구독할 축은 화면 모드(`isWorkerOnlyUser`)가 아니라 rules 읽기로 고른다** — `readsOwnSchedulesOnly`
(worker이고 admin·staff가 아님). 주거코치+지원인력 겸직은 schedules를 `workerId == uid`로만 읽는다. `clientId in …`만 걸면
쿼리 전체가 거부돼 홈이 로딩에서 멈췄다(A6-004).
**근무표 현황은 `readsAsWorkerOnly` 하나로 고른다** — 지원인력 전용·주거코치+지원인력 겸직은 본인 요약(`WorkerSummaryPanel`, 겸직은
패널이 열린 동안 `/api/schedules/mine`을 따로 받는다), 나머지(주거코치 전용 포함)는 대상자 현황(업무 결정 2026-11-10).
**사용자 문서(`users/{uid}`) 로드 실패·문서 없음**은 `useAuth().authError`로 드러나고, 앱 틀은 로그인 화면으로 보내지 않고
'다시 시도'·'로그아웃하고 다시 로그인'을 보인다. `login()`은 문서를 직접 읽는다 — 같은 uid로 다시 로그인하면 Firebase가
`onAuthStateChanged`를 다시 부르지 않아 /login ↔ /dashboard를 오가던 것(A4-001). 일시 오류는 2회 재시도한다.

**denormalize 되는 값**(대상자 설정이지만 근무 문서에도 저장): `clientName`(대상자 문서가 손에 없을 때의 표시 — 화면은
현재 이름이 정본, `domain/client/clientName.ts`), `splitBonusAtMidnight`(형제 재배분·삭제가 대상자 문서 없이 동작해야 한다).
사람 이름 사본 `workerName`·`coachName`도 화면은 현재 이름 먼저다(`domain/shared/personName.ts` — 디렉터리·로그인 사용자의 이름, 없으면 사본 — 설계 D3-04).
급여·자부담 명세는 서버가 `directories/workers` 1건으로 현재 이름을 쓰고 `reportSources/workerNames-all` 게이트로 무효화한다(계정 수정·사용 중지가 디렉터리 이름이 바뀔 때 같은 트랜잭션에서 올린다). 관리자 홈은 이름 때문에 디렉터리 1건을 더 읽는다.

## 계산 규칙에서 자주 틀리는 곳

- **현황 표 열 정의**: `사용 = 실근무 + 가산`, `잔여 = 배정 − 사용`입니다. 도메인의
  `ServiceRow.usedHours`가 이미 가산을 **포함**하므로 `실근무 = usedHours − bonusHours`로
  파생합니다(`helpers/voucherTable.ts`). 표 아래 총합 행(`배정 합계`)은 배정이 있는 시간(h)
  바우처만 더합니다 — 자부담·요양급여·시니어(회)는 제외. 카드 머리의 '전체 N h · N건'은 모든 서비스의 합이다.
  인력 하위 행은 인력 id로 묶는다(이름은 그 달 가장 늦은 근무의 사본 — 동명이인·개명, E15). 시간은 소수 2자리까지 그대로 보인다
  (`summary/summaryShared.tsx`의 `fmt` — 가산 0.25h).
- **오늘 기준 잔액**(현황 근무자별 실적 아래 표·사회복지사 홈 대상자 카드)은 `배정 − 이번 달 1일~어제 사용`이고 오늘 0시를 넘는 근무는 근무 시각으로 자른다 — 현황 '잔여'(그 달에 적은 근무 전부를 뺀다)와 다르다. 정본 `domain/client/remainingAsOfYesterday.ts`(설계 D6-11). 홈은 근무표와 같은 이월 탭 저장 키·단가표 공유 구독을 써서 더 읽지 않는다(공휴일 색인 1건만).
- **이월 이력을 받는 중(서버가 나눠 계산하는 중 포함)이거나 받지 못했으면** 현황이 이월을 뺀 기본 배정과 '불러오는 중'·경고를 보이고, 패턴 적용·바우처
  채우기·자동 생성은 적용을 막는다 — 빈 이력으로 계산하면 이월이 부푼다(A3-004·설계 D6-05).
- **이월 이력 조회가 실패하면 이월이 0이 아니라 부풀어 오릅니다.** `historicalSchedules`가
  비면 과거 월 사용량이 0으로 잡혀 월 배정이 그대로 잔여로 누적됩니다(8월 시작·복지부 180h면
  10월 이월이 360h). 실패를 빈 배열로 대신하지 말고 `historicalLoadFailed`로 노출해
  화면이 경고하고 이월을 빼고 계산하게 하세요(`carryover.test.ts`가 이 방향을 고정합니다 — 설계 D6-05).
- **가산 일 4h 캡**은 활동지원·자부담을 합쳐 **근무자 1명·하루** 단위로 공유합니다.
  활동지원이 우선이라, 자부담이 먼저 저장돼 있어도 활동지원을 추가하면 기존 자부담 문서의
  `bonusHours`가 줄어듭니다(형제 갱신).
- **활동지원·자부담은 30분 격자**(능력표 `usesHalfHourRounding`, 반올림은 `domain/shared/rounding.ts`의 `roundMinutesToHalfHour`)로
  실근무·가산 기준시간을 반올림합니다. 이 집합은 표시가 아니라 **저장값 산출**에 쓰입니다.
- **장기요양 월 한도액은 대상자가 아니라 단가표에 있다**(사용자 결정 2026-12-16) — 그 해 등급별 한도액 행(단가표 › 등급별 재가급여 월 한도액)에
  대상자의 데이케어 가산(`longTermCareDaycareBonus` — 월 15회 이상·하루 8시간 이상, 1~2등급 10%·3~5등급 20%, 인지지원등급 없음)을 더한다.
  정본 `domain/service/ltcMonthlyLimit.ts`(`ltcMonthlyLimitOf`) — 현황·오늘 기준 잔액·바우처 상태·조정·패턴 예산·자동 생성이 같은 함수를 쓴다.
  등급이나 그 해 한도액 행이 없으면 '한도 없음'(사용만 보인다)이지 0원이 아니다. 매년 단가와 함께 한도액을 넣는다(전년도 복사가 함께 옮긴다).
- **월 경계**: 자정 넘김 근무의 실근무는 대상자 월 한도 계산에서만 00시 기준으로 나눕니다
  (`monthlyAttribution`). 건수·급여·근무자 실적은 시작일 달에 귀속합니다.
- **가용성의 "미설정"과 "불가"는 다릅니다**(`domain/availability/availability.ts`). 필드 자체가
  없으면 **제약 없음**(언제든 가능)이고, 필드가 있는데 그 요일 키가 없으면 **그 요일 불가**입니다.
  기존 대상자·인력 문서에는 이 필드가 없으므로, undefined를 "불가"로 읽으면 배포 즉시 전원이
  배정 불가가 됩니다. 대상자 편집에서 요일을 전부 끄면 빈 객체가 아니라 **키 삭제**로 보냅니다.
  지원인력 상시 가용성도 같다 — '시간대 지정'을 끄고 저장하면 PUT `{ workerId, weekly: null }`로 키를 지우고
  (`unsetWeeklyAvailability`), `{}`(모든 요일 불가)로 저장할 때는 화면이 확인을 묻는다(A6-003).
- **빈 칸 = 삭제**: 대상자 한도 편집에서 값을 지우면 문서의 키를 지워야 합니다
  (`clientEditorForm`의 `deleteFields`). 남겨두면 예전 한도가 계속 적용됩니다.
- **시니어 회차 한도의 정본은 `serviceLimits.시니어`(정수 회차)**다. 읽을 때는 `getSeniorSessionLimit`
  (`domain/client/clientLimits.ts` — `serviceLimits.시니어` → 20)만 쓴다. 현황 표·근무 창이
  아무 화면도 쓰지 않는 옛 필드만 읽어 편집값이 늘 무시됐다(A2-004). 옛 `시니어SessionLimit`은 읽기째 없앴고(U38 — 새로 세팅, 설계 D10-09) 서버는 받지 않는다.
- **공휴일·자정 분할을 바꿔도 이미 저장된 근무의 가산(`bonusHours`)은 저절로 다시 계산되지 않는다.** 가산은 저장 시점의 공휴일·대상자 설정으로 계산해
  문서에 저장하기 때문이다. 정산(급여·자부담·주거코치·장기요양 금액)만 게이트 bump로 바로 반영된다. 바꾼 화면이 '영향 받는 근무' 칸으로 세고
  다시 계산한다 — 공휴일은 바뀐 날짜들, 자정 분할은 그 대상자의 활동지원·자부담(관리자만 — 사회복지사는 관리자에게 부탁하라는 안내), 지난 달은 기본으로 뺀다
  (대상 정본 `domain/schedule/scheduleRecalcTargets.ts`, 설계 E32). 그 밖의 절차는 `docs/development/operations-scenarios.md` 시나리오 6(관리 › 데이터 '근무 다시 계산'에
  그 날짜를 시작일·종료일로 — 전날 밤 시작해 넘어온 근무도 고친다. 자격증명이 있는 운영자는 같은 계획의 재계산 스크립트 `--from`·`--to`, 설계 D10-07).
- **돌봄코치·일용근로 휴게는 4시간마다 30분**(`calcBreakMinutes` — `domain/schedule/workCalculation.ts`)이고, **2026-12-01 이후 시작한 근무가
  정확히 4시간이면 0**이다(`FOUR_HOUR_BREAK_EXEMPT_FROM` — 근로자 동의 간주, 사용자 결정 2026-12-07 D6-12). 시행일은 근무 **시작일**로 판정해
  11-30 밤에 시작한 4시간은 옛 식(30분)이다. 4시간 1분~8시간은 30분, 8시간 30분은 1시간 그대로. 규칙 배포 전에 저장한 12월 근무는
  시나리오 8(관리 › 데이터 '근무 다시 계산'에 2026-12-01~12-31·돌봄코치·일용근로 — 또는 스크립트 `--from=2026-12-01 --services=돌봄코치,일용근로`)로 다시 계산한다.
- **주거코치는 일요일 가산 없음**(격일제 특성). 돌봄코치·일용근로는 있습니다. 급여 가산은 근무 계산의 근로기준법 가산
  (`getStatutoryPremiumSegments`) 하나에서 나오고 속성 테스트(`domain/payroll/surchargeProperty.test.ts`)가 상시 대조한다.
- **돌봄코치 연간 한도의 정본은 `domain/schedule/careCoachLimit.ts`**다(기본 240h·귀속 연도·누계·저장 판정). 서버·근무 창·끌기 복사·
  지난달 복사·패턴 적용·자동 생성(AI 조정 포함)이 같은 판정(`careCoachAnnualOverflowInYear`·`findCareCoachAnnualOverflow`)을 쓰고, 연말 야간 근무는 해마다 귀속분만 더한다.
  현황 ⑦의 연간 잔여는 0에서 멈추지 않는다(음수 = 초과). 바우처 상태의 돌봄코치 배정은 min(월 59h, 이번 달 쓰기 전 연간 잔여)이고 초과는 이번 달 사용분까지만 센다(E39 ①).
  담당 대상자·배정 인력·볼 수 있는 근무는 `domain/access/permissions.ts`(`getAssignableClients`·`getAssignableWorkers`·
  `filterSchedulesForUser`)가 정본이다 — 보기 범위 `getAssignedClients`와는 의미가 달라 따로 둔다.
- **주간활동 확장형은 활동지원 복지부 배정에서 그 해의 고정 시간을 뺀다**(업무 결정 2026-11-10, A2-002). 차감 시간은 연도별 표
  `DAY_ACTIVITY_EXTENDED_DEDUCTION_HOURS_BY_YEAR`(`domain/client/dayActivityExtendedDeduction.ts`, 2026년 20h)이고, 대상자에 입력한
  확장형 이용 시간은 체크 여부 판정(`isDayActivityExtended`)에만 쓴다. 한도(①)와 이월(③·⑥·`computeActivityLimitParts` — `domain/client/activityLimit.ts`, 현황 표·바우처 상태 공용)이 같은 월 배정
  `복지부 − 확장형`(`getWelfareAllocationAfterExtended`)을 쓴다 — 한도만 줄이면 이월이 매달 차감 시간만큼 부푼다. 서울시·지역구가 섞여도
  복지부에서만 빼고 0에서 멈춘다. 표에 없는 해는 앞선 가장 최근 값을 쓰므로 **매년 1월에 그 해 값을 표에 넣는다**.
- **주거코치 연차 자동배치의 계획 입력은 이번 달 근무 + 달 경계 주의 앞뒤 날**(`coachBackfillAdjacentRanges` — 서버와 같은
  `weekKey`)이다. 이번 달만 넣으면 계획은 통과하고 저장은 주 52시간으로 거부된다(A2-003).
- **주거코치 휴게 0분은 키째 0으로 보낸다.** 서버가 근무 문서를 통째로 바꾸고 급여는 `breakMinutes`가 없으면
  레거시 기본값 60분을 공제한다 — `> 0`으로 0을 빼면 '휴게 없음'이 60분 공제가 된다(A6-001). 근무 코드 프리셋에서
  옮길 때는 `shiftFieldsFromPreset`(`domain/coach/houseCoachValidation.ts`)을 쓴다.
- **달력 "화면 필터"는 대상자·지원인력·서비스 3축**이고, 화면 목록(`filteredSchedules` → 인쇄·CSV)·이달 삭제·지난달 복사가
  같은 술어 `matchesCalendarFilter`(`domain/schedule/calendarFilter.ts`)를 씁니다 — 축을 늘리면 이 술어만 고친다. 서로 다른 식을 쓰면
  **화면에 없는 근무가 지워지거나 복사됩니다**. 시나리오 복제만 일부러 대상자 축만 본다(반영이 대상자-월 전체를 대체하므로 —
  `useScenarioActions.test.tsx`가 고정). 할 일·주거코치
  근무에는 서비스 축이 없어 레이어 토글이 맡습니다. 빈 달 안내(`EmptyMonthBanner`)가 일부 대상자만
  비었을 때 먼저 대상자 선택을 좁히는 것도 같은 이유다 — 지난달 복사·패턴 적용은 선택한 대상자 전부를 대상으로 한다.
  ⚠️ **"팀"은 4번째 축이 아니라 대상자 선택기**입니다 — 대상자 드롭다운 위의 "팀으로 한 번에"
  단추이고, 고르면 그 팀의 대상자로 `filterClients`를 채우며, 눌림 상태는 저장하지 않고 현재 대상자 선택에서 파생합니다
  (`helpers/teamGroups.ts`의 `clientIdsForTeams`/`fullySelectedTeamNames`). 그래서 위 다섯
  소비처가 여전히 대상자 목록 하나만 보면 됩니다. 축을 늘리고 싶어지면 이 방식을 먼저 보세요.
- **기관 서비스(주간활동·데이케어)는 한 인력이 여러 대상자를 동시에 담당**합니다
  (`allowsConcurrentClients`). 그래서 ① 근무자 겹침 검사에서 "같은 기관 서비스 + 다른 대상자"는
  충돌이 아니고, ② 일일 한도 합산도 근무자가 아니라 **대상자 축**으로 셉니다
  (`matchesDailyLimitScope`). 서비스가 다른 겹침(데이케어 ↔ 활동지원·주거코치 근무)과
  같은 대상자의 중복은 그대로 차단합니다. 자동 생성·AI 조정의 일일 한도도 서버처럼 대상자 축 + 인력 축(담당 밖 대상자 근무, 같은 근무는
  한 번)으로 센다(A2-005).
- **2인 동시 지원(`Schedule.pairSupport`)은 대상자 축에만 있는 예외**입니다(`checkClientOverlap`).
  같은 대상자·같은 시간의 두 근무가 **둘 다** 표시돼 있고 둘 다 허용 서비스(`allowsPairSupport` —
  활동지원·자부담·돌봄코치·일용근로, 서로 섞어도 됨)일 때만 허용하고, 같은 순간 3명째는
  `pair-support-capacity-exceeded`로 막습니다. 인력 축(`checkWorkerOverlap`)은 이 표시를 보지 않아
  **짝의 두 사람은 그 시간에 다른 대상자를 지원할 수 없습니다.** 바우처는 각 근무 시간만큼(2시간 2인 = 4시간)
  차감되며 계산식은 그대로입니다. 근무 창이 표시 없는 짝에 표시를 **함께** 붙여 한 요청으로 보내는데,
  서버가 항목을 순서대로 검사하므로 짝을 **먼저** 보냅니다(`ScheduleEditorApi.saveSchedules`).
  ⚠️ 쓰기 계약에 들어 있어 **근무를 다시 저장하는 경로는 표시를 실어야** 합니다(이동·실행 취소·이달 삭제
  되돌리기·시나리오 반영/복구·시나리오 스냅샷 정규화·일괄 수정). 빠지면 저장이 짝과 겹쳐 거부됩니다. 반대로 새 근무를
  만드는 경로(지난달 복사·패턴·이달 채우기·CSV·끌기 복사)는 1회성 예외라 **표시를 만들지 않습니다**. 화면이 보내는 입력은
  `domain/schedule/scheduleWriteInput.ts` — 새 근무는 `newScheduleWriteInput`(표시 없음), 다시 저장은 `resavedScheduleWriteInput`(표시 유지).
  일괄 수정에서 표시된 근무를 2인 지원이 없는 서비스로 바꾸는 변경은 건너뛴다(근무 창에서 바꾼다). 바우처 제안은 2인 동시 지원 근무를
  초과분 처리(전환·재배치·축소)에서 빼고 남은 초과를 건수로 알린다(A2-006·A2-007).
- **150건 넘는 일괄 저장은 150건씩 독립 요청이다.** 지난달 복사·패턴 적용·CSV 가져오기는 실제로 나갈 순서('(대상자별로 모아서)'·
  '(날짜순으로)')와 함께 나눠 저장한다고 알리고, 중간에 실패하면 "먼저 보낸 N건"이 저장됐다고 알린 뒤 재시도가 저장된 근무를 다시 보내지
  않는다(`helpers/chunkedSave.ts` — 복사·패턴은 검증 조회 재실행, CSV는 서비스가 알려 준 저장된 행 제외). 일괄 작성은 150건 초과를 막는다(A5-002).
  150건 넘는 **새 근무**는 `planChunkedSave`(`domain/schedule/bulkSaveOrder.ts`)가 받은 순서(날짜순)와 **대상자 묶음순**의 청크별 서버 읽기·쓰기를
  저장 트랜잭션과 같은 식(`domain/schedule/chunkedSaveCost.ts`)으로 셈해 **서버 읽기가 늘지 않을 때만** 묶음순으로 보낸다(받은 순서만 쓰기 상한에
  걸리면 묶음순, 수정(id)이 섞이면 그대로). 판정에 영향을 주는 두 근무(`mayAffectWriteCheck` — 같은 대상자(날짜 무관), 또는 같은 실제 인력의 같은 날·자정 넘김
  이웃 날)의 앞뒤는 지키므로 항목마다 서버 판정이 같다(`bulkSaveOrder.test.ts`·`bulkSaveOrder.route.test.ts`). 가짜 DB 계측(전담 인력 센터
  30명 × 1달): 서버 읽기 1,906 → 1,096(달력이 그 달을 열어 두면 1,204)·저장자 재요청 5,037 → 1,312(열어 두면 write-through로 151). 인력이 날마다 바뀌는 센터는 날짜순 그대로다. 묶음 청크는 그 대상자들의 한 달
  날짜 락을 모두 잡아 그동안 같은 달의 다른 저장이 기다리거나 다시 돈다. 지난달 복사의 원본은 대상자-월 서버 캐시로 받는다(`fetchClientMonthSchedulesOnce`).
  ⚠️ 날짜순 청크 하나에 대상자·근무자가 각 ≈50명을 넘으면 트랜잭션 쓰기 상한(480)에 걸려 409 `schedule-batch-writes-exceeded`다(문턱은 쓰기 수 산술, 150명 청크의 409는 가짜 DB로 확인).
  전담 센터는 묶음순이라 150명을 한 번에 넣어도 끝까지 저장되지만, 대상자가 서로 얽혀 묶음을 나눌 수 없는 센터는 날짜순이라 여전히 걸린다 —
  월초 일괄은 그대로 30명 묶음으로 넣는다. 일괄 패널이 걸릴 묶음을 미리 알린다(`useChunkedSavePlan.ts`·`estimateBulkSaveCost`).
- **CSV 일괄 등록(근무·패턴·주거코치 근무표)은 같은 이름이 둘 이상이면 그 행을 '동명이인 —' 오류로 낸다**
  (`domain/shared/csv/core.ts`의 `buildNameMatcher`). CSV에는 id 열이 없어 등록 이름에 구분자를 붙여 푼다(A2-001).
- **내보내는 CSV의 글자 칸은 `csvRow`로 쓴다**(같은 파일의 `csvSafeText` — B5-008) — `= + - @`·탭·CR·전각 `＝＋－＠`로 시작하면 앞에 `'`를 붙인다.
  숫자는 숫자로 넘긴다(음수 그대로 — 글자 "-1"은 `'-1`이 된다). `parseCSV`가 그 `'` 하나를 떼어 내보낸 근무표·주거코치 템플릿을 다시 올려도
  이름·메모가 맞는다 — 계정 CSV만 `keepFormulaGuard`(비밀번호를 적은 그대로). 계정 CSV 오류 목록은 원래 줄을 옮기지 않는다 — 열 이름으로 읽은
  이름·아이디·역할만 쓰고 비밀번호는 `(가림)`, 역할이 틀린 줄(칸이 밀렸을 수 있다)은 아이디·역할도 가린다(이름 칸은 늘 보이므로 비밀번호 왼쪽
  두 칸을 지워 당긴 줄은 이름 자리에 비밀번호가 남는다). 템플릿에는 관리자 줄·알려진 비밀번호가 없다(B5-019).

## 자동화된 운영 점검

- `npm run smoke:http` — Next dev server를 임시 포트에 띄워 주요 라우트 HTML 렌더와 보안 헤더(화면·매니페스트·API)를 확인.
  더미 public Firebase env를 쓰므로 인증·저장 검증은 아닙니다.
- `npm run smoke:remote` — `SMOKE_BASE_URL`/`VERCEL_PREVIEW_URL`이 있으면 원격 라우트 확인.
- `npm run smoke:remote:roles` — 역할별 API 권한 smoke. Firebase API key와 역할별 테스트 계정 env 필요(계정은 임시 비밀번호를 바꾼 상태여야 한다 — 아니면 403 `must-change-password`).
- `npm run smoke:vercel-readiness[:strict]` — 배포 직전 env·파일 점검(strict는 누락을 실패 처리). 실행한 셸의 env를 본다. 프로젝트 id가 서로 다르면
  (`FIREBASE_PROJECT_ID`·`NEXT_PUBLIC_FIREBASE_PROJECT_ID`·`FIREBASE_SERVICE_ACCOUNT_KEY`의 `project_id`)·서버 비밀값에 `NEXT_PUBLIC_`가 붙으면 실패.
- **운영 스크립트는 붙기 전에 `대상: 실제 프로젝트 …` / `대상: 에뮬레이터 …`를 출력**하고, 설정 프로젝트와 서비스 계정 키의 프로젝트가 다르면
  멈춘다(`scripts/lib/firebaseTarget.js` — migrate·backfill·measure·backup·check-roles·check-legacy). `migrate:*`는 실제로 고칠 때 문서마다 변경 전 값을
  `backups/migrations/<스크립트>-<시각>.jsonl`(만든 사람만 읽음)에, 실행 요약 1건을 auditLogs('운영 스크립트 일괄 수정')에 남긴다(`scripts/lib/migrationRunner.ts`의
  `openMigrationChangeLog`·`recordMigrationAudit` — 새 `migrate-*` 스크립트도 이것을 쓴다, 구조 테스트 `tests/scripts/migrationRunner.test.ts`). 바뀐 것이 없으면 둘 다 남지 않는다.
  `backfill:client-names`는 아직 기록을 남기지 않는다.
- `npm run backup:export -- --yes` — 전 컬렉션 JSONL 덤프(Spark 요금제에서도 동작). 읽기 수 = 전체 문서 수라
  `--yes` 없이는 예상치만 보여주고 멈춘다. 덤프는 폴더 0700·파일 0600(POSIX만 — Windows는 사용자 폴더에 둔다)이고 이미 파일이 있는
  `--out`은 읽기 전에 거부한다(`scripts/lib/privateFiles.js`·`scripts/lib/firestoreExport.js`, B5-021). 마이그레이션(`migrate:roles` 포함)·백필도
  같은 가드(`confirmEstimatedReads`)가 있고 `--dry-run`도 같은 양을 읽는다. `measure:schedule-api`는 count() 집계와 요약 문서 2건(`directories/workers`·`clients`),
  표본마다 근무 1건(`limit(1)`·필드 3개)만 읽는다.
- `npm run check:legacy` — 옛 문서 폴백을 지워도 되는지 운영 데이터로 센다(쓰기 없음, `scripts/lib/legacyDataCheck.ts`). 기본은 count()만(컬렉션 5 + 점검 8 —
  roles 없는·빈 사용자, `isPublicHolidaySession`, ownerId 없는 시나리오, 표 밖 서비스명, 옛 "주간활동(확장형)" 근무·패턴·대상자 한도 키), `--detail --yes`는 문서를 받아
  이월 기준 연도·시나리오 지문·휴게 없는 주거코치 근무·표 밖 서비스 이름·상시 가용성 `{}` 인력까지. 점검마다 조회 그대로·건수·'0건이면 지울 곳 / 있으면 먼저 할 일'을 내고,
  일회성 마이그레이션 보관은 `[one-off-migrations]` 블록이 근거 네 점검을 모아 알린다 — 넷 다 0건이고 운영자가 돌린 `npm run check:roles`가 '문제 0개'일 때만 보관한다. 끝의 증적 한 줄을 `docs/운영-점검표.md`에 남기고
  0건이 된 폴백만 항목마다 별도 배포로 지운다 — 절차·지울 곳은 `docs/development/operations-scenarios.md` 시나리오 7(Firestore 의미는 `tests/integration/legacyDataCheck.emulator.test.ts`).
- `npm run measure:read-budget` — 무료 한도(읽기 50,000·쓰기 20,000·삭제 20,000/일) 대비 **평균일**을 게이트하고 월초 피크일·동작 1회
  스파이크를 함께 낸다(종료 코드 = 평균일 + 저장 1회 스파이크, 피크일은 안내만). 1단계 count() ≈15건 + 디렉터리 2건으로 규모를 잰 뒤
  2단계 예상 읽기를 먼저 보이고, 문서를 받는 `--detail`이나 2,500(`scripts/measurement-guard.js`)을 넘으면 `--yes`가 있어야 진행한다.
  가정은 인자로 바꾼다(`--admins=5 --staff=20 --workers=150 --sessions=2`·`--saves-per-day` 등).
- `npm run measure:matrix-render` — 표 보기 첫 그리기 측정(설계 D7-07, 손으로 돌린다 — CI 게이트 아님). 에뮬레이터에 대상자 150·근무 ≈6,200을 넣고
  (`scripts/seed-matrix-measure.js`) 운영 빌드로 '월' → '표' 시간을 축마다 3번 잰다(`tests/e2e/matrix-render.measure.js` — `.next`를 덮는다, 다시 잴 때 `MATRIX_SKIP_BUILD=1`,
  느린 PC 흉내 `MATRIX_CPU_THROTTLE=4`).
- `npm run release:verify:{preview|production}` — 12단계 배포 게이트(단계 목록 `scripts/release-verify-core.js`, 없는
  npm 스크립트·`--yes`·`migrate:*` 단계는 `tests/scripts/releaseVerify.test.ts`가 막는다). 레거시 마이그레이션 dry-run은
  넣지 않는다. 운영 읽기 ≈1,000~2,000이라 태평양 자정 직후에 돌린다. 그중 `measure:schedule-api`는 저장 경로
  (`readScopedSchedules`)와 같은 축·D±2일 창을 count()로 표본해 저장 1건 단위 P95 ≤ 100(`SINGLE_SAVE_READ_P95_LIMIT`), 최악(돌봄코치 연간 포함) ≤ 500을
  판정한다. 미러 상수는 `scripts/schedule-api-load-core.js`이고 테스트가 TS 정본과 대조한다. 기준값은 코드 추정이라 첫 실측을 사람이 확인한다.

## 배포 시 주의

- **"오늘 Firestore 읽기" 카드**(관리 › 시스템 › 데이터 `/settings/data`)는 Firebase Admin 서비스 계정(`FIREBASE_SERVICE_ACCOUNT_KEY`의
  `client_email`)에 **Monitoring 뷰어**(`roles/monitoring.viewer`) 역할이 있어야 숫자를 띄웁니다.
  없으면 카드가 역할 추가 안내만 보여주고 다른 화면에는 영향이 없습니다. 에뮬레이터에서는 카드를 숨깁니다.
- **Admin SDK 자격증명은 키 또는 키 없는 연결**이다 — 키(`FIREBASE_SERVICE_ACCOUNT_KEY`·분리 키)가 먼저고, 없으면 Vercel OIDC → Google 워크로드 아이덴티티 제휴
  (`GCP_PROJECT_NUMBER`·`GCP_WORKLOAD_IDENTITY_POOL_ID`·`GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`·`GCP_SERVICE_ACCOUNT_EMAIL` + 프로젝트 id — `src/server/firebase/workloadIdentity.ts`,
  조직 정책이 키 생성을 막을 때, 사용자 결정 2026-12-16). firebase-admin은 키·ADC가 아닌 자격증명으로 Firestore를 만들지 않아 `getAdminDb`가 Firestore를 따로 만든다.
  운영 스크립트는 Vercel 밖이라 `FIREBASE_ADMIN_CREDENTIAL=gcloud`(운영자 gcloud 로그인 — `scripts/lib/scriptCredential.js`)로 돈다. 절차는 `docs/deployment/firebase-vercel-release.md` "Keyless Admin credentials".
- **`GEMINI_API_KEY`는 선택**입니다. 없으면 AI 근무표 조정·근무 불가 해석 입력창이 숨겨질 뿐,
  근무표 자동 생성은 그대로 동작합니다. ⚠️ `NEXT_PUBLIC_` 접두사를 붙이면 브라우저 번들로
  새어 나갑니다 — 서버 전용으로만 두세요(`smoke:vercel-readiness`가 이름에 GEMINI·SECRET·PRIVATE_KEY·SERVICE_ACCOUNT가 든 `NEXT_PUBLIC_*`를 실패로 본다).
  **Gemini로 가는 것을 줄였다** — 지원인력은 글에 이름이 나온 사람만 싣는다. 이름은 실명을 한 줄로 정리하고(`promptSafeName`) id만 가명(w1 …)으로 바꿔
  JSON으로 싣고, 서버가 가명을 되돌린다(`domain/shared/aiCandidates.ts`, A5-034·B5-025). 근무표 조정의 대상자도 2명 이상 고르면 글에 이름이 나온 사람만
  보낸다(1명이면 그 사람, id는 c1 … — `rosterClientsToSend`, 사용자 결정 2026-11-30). 여럿 골랐는데 대상자 이름이 없으면 Gemini를 부르지 않고 200
  `{ instructions: [], clarification }`으로 이름을 묻는다(호출 한도·변경 이력 쓰기 없음 — 화면도 보내기 전에 같은 말을 보인다).
  화면은 고른 대상자 전부를 서버로 보내고 서버가 고른다 — 여럿이면 후보가 하나만 남아도 '이름이 가리킨 작업에만' 규칙을 주고,
  '활동지원'·'지원인력' 같은 일 낱말 속 '지원'은 이름으로 보지 않는다.
  두 입력창은 보내기 전에 보낼 것과 '앱은 글을 저장하지 않는다(변경 이력에는 누가 언제 보냈는지와 글자 수·해석 건수만)'를 알린다(`AI_SEND_PRIVACY_NOTICE`, B5-010).
  처리방침 문구(A6-007)는 사용자 문구 대기다.
- **보안 헤더는 `security-headers.js`**(`next.config.js` headers() — 모든 화면·API, B5-018)다: X-Frame-Options DENY·nosniff·Referrer-Policy
  strict-origin-when-cross-origin(더 좁히면 웹사이트 제한을 건 Firebase API 키에서 로그인이 막힌다)·HSTS 2년 includeSubDomains(preload 없음)·
  Permissions-Policy, X-Powered-By 없음. CSP는 **보고 전용**(Report-Only)이고 앱이 불러오는 것만 적는다 — 새 외부 주소를 부르면 목록을 함께 고친다
  (smoke:http가 헤더를, 에뮬레이터 e2e가 로그인·근무표·관리·설명서의 위반 0을 본다). frame-src는 빌드 때의 `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`이다.
  강제로 바꾸려면 Next 인라인 스크립트 nonce(미들웨어)가 먼저다.
- **비밀 파일은 git이 무시한다** — `.env*`(예시 `.env.example`만 커밋)·서비스 계정 키 JSON·`*.pem`(`tests/scripts/secretFilesIgnored.test.ts`가 저장소
  `.gitignore`만으로 판정). `.claude/settings.local.json`은 아직 커밋돼 있고, 무승인 허용은 읽기 전용 검사(lint·test·tsc·build·번들 예산·smoke:http·rules·integration·e2e)와
  `git add`·`git commit`뿐이다 — 그 밖(migrate·backfill·backup·release·measure·check:legacy·`gh auth` 등)은 매번 묻는다(사용자 결정 2026-11-30, B5-020). 추적 끊기는 기여자 안내와 함께 나중에 한다.
- **브라우저 캐시는 기본 영속(IndexedDB)이다** — 읽기 예산 때문에 고른 기본값이다. Firestore 캐시는 로그아웃해도 지우지 않는다.
  달력 대상자-월 캐시는 로그아웃·비활성 로그아웃 때 그 사람(uid) 항목을 늘 지우고, 24시간 지난 항목은 읽기·쓰기 때 지운다(A4-006). **공유 PC가 있는 배포**는 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0`
  (`0`일 때만 메모리 — 두 캐시를 IndexedDB에 쓰지 않는 쪽은 이 값)과 `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`(`1`일 때만, 영속 캐시가
  켜져 있으면 로그아웃 때 두 IndexedDB를 비움 — Firestore 쪽은 그때 `lib/firestore`를 불러와 비우고, 받지 못하면 건너뛴다)을 설정하고
  다시 빌드한다(설정 위치 `src/lib/firestore.ts`). `=0`으로 바꿔도 그 전에 PC에 남은
  IndexedDB는 앱이 지우지 않는다. 이월 요약 sessionStorage(`historical-…`)는 두 변수와 무관하게 로그아웃 때 지운다(설계 D8-06 —
  `clearHistoricalScheduleCacheOnLogout`). 운영자 확인 항목·한계는 `docs/deployment/firebase-vercel-release.md` Environment Contract.
- **TTL 정책(보존 기간 — 설계 D8-06)**: 호출 제한 버킷(`scheduleMutationRateLimits`)은 모두 `expireAt`(창 끝 + 하루, 가입 IP 버킷은 48시간 —
  `rateLimitBucketExpireAt`)을, 근무 불가 월 문서(`workerAvailability/{YYYY-MM}`)는 그 달 끝 + 1년(`availabilityMonthExpireAt`)을 쓴다.
  운영자가 컬렉션마다 TTL 정책을 한 번 켜야 지워진다(`gcloud firestore fields ttls update expireAt
  --collection-group=scheduleMutationRateLimits --enable-ttl` · `--collection-group=workerAvailability`, 또는 콘솔 › Firestore › TTL — `docs/운영-점검표.md`).
  켜지 않아도 동작은 같고 문서만 쌓인다(보존 기간이 지난 달을 채우는 저장은 TTL과 무관하게 400 `availability-month-expired`).
- **인덱스 먼저**: `firestore.indexes.json`을 코드보다 먼저 배포하고 생성 완료를 확인합니다(최근 추가: `todos (clientId, visibleToWorkers, date)` — 지원인력 할 일 조회).
  (`schedules (service, date)`는 급여·자부담 캐시 미스용이며, 없으면 종전 조회로 폴백해 결과는 같고 읽기만 많다.)
  순서를 어기면 해당 화면의 조회가 실패합니다(과거 `houseCoachShifts (coachId,date)`,
  `scheduleScenarios (ownerId,year,month,updatedAt)` 사례).
  **rules는 그 반대로 앱 뒤**다 — ① `firestore:indexes` 배포·Ready 확인 → ② 앱 → ③ `firestore:rules`. 둘을
  `firestore:rules,firestore:indexes`로 함께 배포하지 않는다(rules는 대개 권한을 좁혀 옛 앱 탭을 깨뜨리고, 새 코드가 여는
  문서는 permission-denied 폴백이 있다). Preview와 Production이 Firebase 프로젝트를 함께 쓰는 동안 rules는 **운영 승격 뒤**에만
  배포한다. 이유는 `docs/deployment/firebase-vercel-release.md` "Why indexes and rules sit on opposite sides of the app".
  `settings/apiConfig`를 닫은 rules(B5-027)는 특히 앱 뒤다 — 먼저 배포하면 옛 서버가 옛 화면의 빈 키 저장을 받아 공휴일 키가 지워질 수 있다
  (새 서버는 빈 키를 400으로 막는다). 그 전에 공휴일 관리를 연 관리자 PC의 Firestore 캐시(IndexedDB)에는 옛 키가 남을 수 있다 — 걱정되면 키를 재발급해 저장한다.
- **마이그레이션**: 계산 규칙을 바꾸면 기존 문서를 재계산하고 영향 월의 `reportSources`
  버전을 올려야 합니다. 소스가 안 바뀐 달은 배포해도 옛 요약이 나옵니다.
  현행 재계산 스크립트는 `npm run migrate:recalc-surcharge-break`(멱등, `--dry-run` 지원, 실행에 `--yes` 필요 — 변경 전 값 기록은 위 '자동화된 운영 점검')이고,
  `--from`·`--to`(그 날짜에 걸친 근무 — `--from` 전날 밤 시작해 넘어온 근무 포함)·`--services`로 좁힌다 — 범위가 없으면 전 기간을 읽는다(1년치면 하루 한도를 넘을 수 있다). 계획은
  `src/domain/schedule/scheduleRecalcPlan.ts`(분할 여부는 대상자에서, 범위 앞 3일·뒤 2일을 더 읽어 캡 그룹을 채우고 낡은 분할 사본도 지운다 — `migrate:midnight-split`과
  관리 화면 `/api/admin/schedule-recalc`도 같은 함수), 돌봄코치를 고치면 한도 넘침을 알리기만 한다(`src/domain/schedule/careCoachLimitReport.ts`).
  근무 문서를 고치는 스크립트는 **`commitScheduleUpdates`**(`scripts/lib/migrationRunner.ts` — 커밋은 서버와 같은 `src/server/schedules/scheduleUpdateBatches.ts`)로 근무 갱신과
  그 근무의 조직(`schedules-{월}`)·대상자(`schedulesClient-*`)·근무자(`schedulesWorker-*`) 게이트와 달력 신호(`scheduleVersions`)를
  **같은 배치**(90건씩)로 커밋한다 — 저장 경로와 같은 계획 함수다(설계 D2-02, 구조 테스트 `tests/scripts/migrationRunner.test.ts`).
  ⚠️ 갱신을 다 쓰고 게이트를 나중에 올리면 그 사이에 멈춘 실행은 다시 돌려도 바뀐 근무가 없어 캐시가 낡은 채 남고, 조직 축만 올리면
  달력·지원인력 달력 캐시가 다음 저장 때까지 옛 값을 준다. 게이트(`reportSources`)는 캐시와 함께만 지운다(운영 시나리오 문서 '운영 규칙').

## 남은 과제

코드로 남은 일이다. 설계 실행 묶음의 일은 `docs/설계-체계/실행-목록.md`, 운영자가 할 일은 `docs/운영-점검표.md`에 있다.

1. 지원인력 근무(`/api/schedules`)의 주 52시간 가드 — 서버에도 화면(근무 창·끌기·일괄·CSV)에도 없고 자동 생성·AI 조정만 본다
   (`buildWorkerWeeklyMinutes`). 주거코치 근무는 서버가 409 `coach-weekly-hour-limit-exceeded`로 막는다.
   **월 배정(활동지원 시간·장기요양 금액·돌봄코치 월 59h) 하드 가드도 서버에 없다** —
   사전 검사는 패턴 적용(`patternBudgetPlan`)·바우처 조정·자동 생성뿐이고 근무 창·끌기·일괄 작성/수정(`bulkSchedulePlan`)·
   지난달 복사·CSV로는 배정을 넘길 수 있다. 설계는 `docs/설계-체계/07-지표-계산식.md` '남은 과제 1'.
2. **`MatrixView` 가상화는 했다**(2026-12-16 — 위 '표 보기' 항목). `npm run measure:matrix-render`(에뮬레이터 대상자 150·근무 6,200, 운영 빌드) 같은 컨테이너
   전·후 중앙값: 지원인력별 0.31 → 0.18초·대상자별 0.46 → 0.20초, CPU 4배 느리게 1.48 → 0.77초·2.36 → 0.83초. 4배에서 남은 시간의 대부분(표를 빈 표로 바꿔도
   0.47~0.57초)은 월 보기(근무 카드 6,200개)를 지우는 몫이다 — 표 쪽은 더 줄일 것이 적다.
3. PITR·예약 export 실제 활성화(운영자 1회 실행 필요) — `docs/deployment/firestore-backup.md`. Blaze 전환(D7-06 — 결제 수단 등록은 운영자) 뒤에 열린다.
4. **평균일 모델이 경보선(70%) 위다**(고친 모델 추정 92% — 설계 D7-02). 저장 경로는 3-4에서 판정을 그대로 두고 사전 검증 출처·저장 뒤 재요청·일괄 청크 순서·
   트랜잭션 왕복만 줄였다. 검증 조회는 겹침·한도 판정의 정확성과 직결돼 스코프로 줄이면 사고가 난다(과거 버그 4건이 전부 이 경로다) —
   더 손댄다면 판정 자체를 서버 캐시로 접는 방향(`docs/설계-체계/08-성능-읽기지도.md` H5 돌봄코치 연간·H6 일괄 검증 — 계측 뒤)이고 동일성 테스트를 먼저 둔다.
   남은 큰 몫은 세션 읽기(rules `get()` 포함)와 근무자 `/mine` 다음 진입 미스다 —
   목표는 잠정 평균일 70% 미만(계측 2주 뒤 확정), 줄이기 R1~R7·계측기·모델 고치기는 `docs/설계-체계/08-성능-읽기지도.md`(D7-01~05).
5. `MultiSelectFilter`의 검색 모드는 주거코치만 쓴다 — 관리자·사회복지사도 담당이 많으면
   유용하지만, 이들은 `clients`를 직접 읽을 수 있어 지금은 목록형이 더 싸다.
   대상자 수가 더 늘면 재검토한다(D7-08 — 그대로).

6. **종합 분석 수정 로드맵은 코드·문서로 끝났다**(1순위 2026-11-03 · 2순위 2026-11-16 · 3순위 3-1~3-7 2026-12-01 — 기록은
   `docs/종합분석-2026-10-28/00-계획-및-진행현황.md` §12.1). 로드맵 밖으로 남은 것:
   - **운영자 확인과 레거시 운영 증적은 `docs/운영-점검표.md`** — TTL·공유 PC env·Monitoring 역할·배포 순서와 대기 중인 rules(`settings/apiConfig`는 운영 승격 뒤)·
     이미 잘못 저장된 데이터·배포 뒤 관찰·`npm run check:legacy` → `npm run check:legacy -- --detail --yes` → `npm run check:roles` 증적.
     0건이 된 폴백만 항목마다 별도 배포로 지운다(시나리오 7). 옛 `role` 폴백은 users-without-roles 0건 뒤 코드 → rules 두 번 배포, 일회성 마이그레이션 2개 보관은
     `[one-off-migrations]`의 네 점검 0건 + `check:roles` '문제 0개'일 때만.
   - 주석 재추출 판정(3-7) — B3 확인 방법 '재추출에서 낡음 0'은 다시 판정하지 않았다(옛 "무엇" 목록 대조와 블록 수만 — §12 단계 7 후속).
   - 결정됨 — 공휴일 키 지우기 경로는 만들지 않는다(B5-027 — 설계 D8-09, 꼭 지워야 하면 운영자가 콘솔에서), 서버 역할 폴백은 지금 맞추지 않고
     문서화·점검만(B5-023 — 설계 D3-02, 폴백은 `role` 사본을 지울 때 서버·rules가 함께 없앤다).
   - 사용자 요청 — 근무 불가 사유를 보여 주는 화면과 근무 창 알림은 만들었다(설계 실행 묶음 1 U2·2026-12-16 — `docs/설계-체계/05-상태-생애주기.md` '만든 것'), 처리방침 문구(A6-007 — 사실표의 정본은 `docs/설계-체계/09-문서-거버넌스.md` '개인정보 범위', 설계 D8-07).
   사용자 결정: 2026-11-24 날짜 락은 센터 전체 단위 그대로(`schedule-busy`가 잦으면 다시 본다)·역할을 로그인 토큰(custom claims)에 넣지 않는다. 2026-11-25 사회복지사에게
   지운(비활성) 대상자는 없는 대상자(`client-not-found` — 정리는 관리자). 2026-11-30 로컬 권한 설정 좁힘(추적 끊기는 나중)·AI 근무표 조정은 이름이 나온 대상자만·
   근무 불가 사유는 계속 저장·할 일 내용은 변경 이력에 남김(730일)·가입 신청 정보는 지금처럼 최소.
