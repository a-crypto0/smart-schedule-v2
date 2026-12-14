# 운영 스크립트 시나리오

`docs/구동흐름도.md`에 있던 내용을 옮겼다. 그 문서는 **모듈 사이의 데이터 흐름**을 그리는
자리이고, 아래는 **운영자가 실행하는 스크립트**의 절차라 축이 다르다.

## 시나리오 1: Preview 릴리스 검증

운영자 `npm run release:verify:preview` 실행
→ `scripts/release-verify.js`: target=preview, 대표 year/month 결정
→ [로컬 검증] lint/test/build/rules/audit/diff 실행 (Firestore 읽기 0)
→ [환경 검증] strict readiness → `check:roles`(users 문서 수만큼 읽기) → `measure:schedule-api`(count()와 표본 저장마다 1건 조회 — 시작할 때 예상 상한 출력, 인력 150·대상자 130·표본 20이면 ≈1,400) ⚠️ Firebase Admin credential 필요
→ [원격 검증] Preview URL 기준 role smoke, Playwright remote, accessibility 실행 ⚠️ URL과 역할 계정 env 필요
→ 결과 exit code로 배포 가능 여부 결정 (단계 목록 `scripts/release-verify-core.js` — 없는 npm 스크립트를 부르면 `npm test`가 실패한다)
⚠️ 전체 ≈1,500~3,500읽기(원격 E2E에 관리자 계정을 주면 위쪽). 일일 한도를 사용자와 나눠 쓰므로 **태평양 자정 직후**(한국 16:00, 서머타임 해제 기간 17:00)에 돌린다.
⚠️ 레거시 마이그레이션 dry-run은 게이트에 넣지 않는다 — `--yes`를 붙이면 읽기 가드를 건너뛰어 수만 건을 조용히 읽고,
   빼면 가드가 예상치를 보이고 exit 1로 멈춘다. 마이그레이션이 필요한 배포는 runbook "Release verification gate"의 절차로 따로 돌린다.

## 시나리오 2: 일정 저장 성능 측정

운영자 `npm run measure:schedule-api -- --year=YYYY --month=M [--sample=20]` 실행
→ `directories/workers`·`directories/clients`(2읽기)에서 활성 지원인력·대상자 id를 얻는다(문서가 없으면 멈춘다 — 앱 접속으로 자가 치유 뒤 재실행)
→ id마다 그 달 저장 창 범위(월 ±2일)의 근무를, 대상자마다 연간 돌봄코치를 **count()로 센다**(문서를 받지 않는다)
→ 근무가 가장 많은 표본(축마다 `--sample`명)의 5일 구간마다 첫 근무 1건(근무자·대상자·날짜만)을 읽고, 그 근무를 저장할 때의
  두 축을 저장 경로와 같은 창(`readScopedSchedules`: 같은 근무자·같은 대상자의 D±2일, 겸직 코치 근무)으로 **함께** 센다
  ⚠️ 축별 P95를 따로 더하지 않는다 — 기관 서비스 근무자(근무자 축이 두껍다)와 24시간 대상자(대상자 축이 두껍다)는 한 저장에 함께 오지 않는다
  ⚠️ 인덱스는 저장 경로와 같은 (workerId|clientId, date)·(clientId, service, date)·(coachId, date)만 쓴다
→ 단건 저장 P95(돌봄코치 연간 제외, 고정 읽기 10 포함)가 100(서버 저장 경로의 회귀 천장 — 정상 최대인 기관 서비스 저장 ≈66과
  창이 한 달·조직 전체로 넓어지는 회귀 사이)을, 최악(돌봄코치 연간 포함 상한)이 500(일일 한도의 1%)을 넘으면 실패 exit code
  ⚠️ 서버 쪽만 잰다 — `measure:read-budget`은 저장 1건의 서버 몫을 이 모델(`singleSaveReads`)에서 가져가고(두 모델은
  `readBudgetModel.test.ts`가 묶는다, 실측 p95는 `--save-server-reads`로 넘긴다) 브라우저 검증·달력 재요청은 `singleSaveCost`가 더한다
→ 하루 총합은 이 스크립트가 아니라 `measure:read-budget`이 본다
→ 마이그레이션·백필·백업은 예상 읽기 수를 보여주고 `--yes`가 있어야 진행한다(`--dry-run`도 같은 양을 읽는다)

## 시나리오 3: 핵심 화면 UI 검증

검증자 Playwright 실행
→ mobile/tablet/desktop viewport로 `/login`, `/dashboard`, `/calendar`, `/settings` 접속
→ 콘솔 오류, 앱 오류 텍스트, 큰 가로 overflow 검사
→ remote 계정 env가 있을 때 로그인 후 달력 월/목록 전환과 설정 탭 접근 확인 ⚠️ 운영 Production에서는 쓰기 금지

## 시나리오 4: 파생 요약 문서 자가 치유

읽기 4·5차 최적화가 도입한 파생 요약(`holidayIndex/{YYYY}`·`directories/workers`·
`directories/clients`)은 운영자가 백필을 돌리지 않아도 앱이 스스로 만든다.

운영자 코드 배포(머지)
→ 운영자 `npx firebase-tools deploy --only firestore:rules --project smart-schedule-v2`
  ⚠️ **사람이 하는 일은 이것뿐이다.** 안 하면 파생 문서 읽기가 거부되어 원본 폴백으로 동작한다
  (정상 동작하지만 읽기 절감을 못 받는다)
→ 사용자가 앱 진입 → 클라이언트가 요약이 없거나 조각임을 감지
→ `POST /api/directories/rebuild` (세션당 최대 1회, `permission-denied`에서는 요청하지 않음)
→ 서버가 `users`·`holidays`·`clients` 전체에서 요약을 다시 만들고 `complete: true`를 찍는다
→ 이미 붙어 있는 `onSnapshot`이 완전한 문서로 다시 발화 → 폴백 자동 해제

`directories/clients`는 관리자만 직접 읽는다(관리자 홈 — 조각·누락이면 위와 같이 재생성을 요청하고
그동안 `clients` 원본으로 폴백). 다른 역할은 감지 지점이 다르다 — 주거코치가 첫 검색을 하면
`/api/clients/search`가 조각·누락을 보고 **서버에서** 재생성한 뒤 결과를 돌려준다. 관리자 경로의
`/api/schedules/by-clients`도 이 요약으로 "있는 대상자인가"를 보고, 조각이면 원본으로 판정한다.
운영자가 할 일은 여기서도 없다.

확인: Firestore에서 `directories/workers`·`directories/clients`와 `holidayIndex/{올해}`에
`complete: true`가 있는지.

요약이 완전한데도 원본과 어긋났다면(Firestore를 직접 편집한 경우) 관리자 계정으로
`POST /api/directories/rebuild?force=1`을 호출해 강제 재생성한다.

## 시나리오 5: 일일 읽기 예산 점검

운영자 `npm run measure:read-budget -- --admins=5 --staff=20 --workers=150 --sessions=2` 실행
→ count() 집계와 디렉터리 2건으로 규모를 재고, 역할별 인원 × 콜드 세션 수와 저장·일괄·가입을 더해 **읽기·쓰기·삭제 일일 총합**을 낸다
  ⚠️ Firebase Admin credential 필요
→ 종료 코드: 평균일(경보 한도의 70% — 읽기 35,000 / 실패 100%)과 동작 1회 S2·S3(하루 읽기의 10%)
  월초 피크일과 S1(현황 이월 재계산 1요청 — A3-004의 요청당 2달 상한)은 NOTE로 안내만 한다
⚠️ 세는 것 자체도 읽기다 — 시작 전에 예상치를 보이고(목표 규모 ≈400), 문서를 받는 `--detail`이나 2,500 초과는 `--yes`가 있어야 진행한다.
   가능하면 하루 시작 직후 1회만 실행한다. 모델과 결과 표는 `docs/deployment/firestore-free-tier-optimization.md` 7차.

## 시나리오 6: 근무를 넣은 뒤 공휴일을 바꿨을 때 — 저장된 가산 다시 계산

가산은 근무를 **저장할 때** 그 시점의 공휴일로 계산해 근무 문서(`bonusHours`)에 넣는다(`/api/schedules`).
공휴일 화면(관리 › 근무 기준 › 공휴일)의 추가·삭제·불러오기는 근무를 저절로 다시 계산하지 않는다(A6-006) — 대신 바뀐 날짜를 모은
**'공휴일이 바뀐 날짜' 칸**이 나타나 그 자리에서 세고 다시 계산한다(아래 '가장 쉬운 길', 설계 E32).

| 바로 반영된다 | 바뀌지 않는다(다시 저장해야 한다) |
| --- | --- |
| 급여·자부담·주거코치 급여 정산, 장기요양 금액 — 정산할 때 공휴일을 다시 읽고, 공휴일 저장이 `holidays` 게이트를 올려 캐시를 식힌다 | 저장된 가산을 쓰는 곳 — 현황 표의 사용·잔여·이월(바우처), 달력·인쇄·엑셀의 가산 표시, 지원인력 실적 |

영향받는 근무: 바뀐 날짜에 시작한 근무와 **전날 밤에 시작해 그날로 넘어온** 근무 중 가산이 있는 서비스
(활동지원·자부담·방문요양·방문목욕·돌봄코치·일용근로). 시니어·주간활동·데이케어는 가산이 없어 할 일이 없다.
공휴일 토스트가 바뀐 날짜를 보여 준다 — 불러오기에서 "바뀐 것이 없습니다"면 할 일이 없다(값이 같은 날짜는 서버가 쓰지 않는다, B4-004).

**가장 쉬운 길 — 공휴일 화면의 '공휴일이 바뀐 날짜' 칸(설계 E32 — U37)**
→ 공휴일을 추가·삭제·불러오면 목록 위에 칸이 나타난다(닫을 때까지 바뀐 날짜를 모은다) → '영향 받는 근무 세기'(읽기만) →
  'N건 다시 계산' → 확인. 관리 › 데이터 '근무 다시 계산'과 같은 API·같은 계획이고 6개 서비스를 모두 고친다
→ 이번 달 1일 앞의 날짜는 정산이 끝났을 수 있어 기본으로 뺀다 — 그 달도 고칠 때만 '지난 달 날짜도 다시 계산'을 고른다
→ 날짜가 31일을 넘거나 근무가 3,000건을 넘으면 칸이 알려 준다 — 아래 '근무 다시 계산'에서 기간을 나눠 한다

**몇 건이면 — 근무 창에서 다시 저장**
→ 근무표에서 그 날짜 근무를 근무 창으로 열어 **바꾸지 않고 저장**한다. 서버가 지금 공휴일로 가산을 다시 계산하고
  캐시·달력 신호를 함께 올린다. 활동지원·자부담은 같은 지원인력·같은 날 근무의 일 4h 캡도 함께 다시 나눈다(형제 갱신)
→ 비용: 저장 1건 ≈130~190읽기(서버 ≈25 + 브라우저 검증 + 달력·근무자 캐시 재요청 — `measure:read-budget`의 "근무 단건 저장 1회").
  저장은 겹침·한도도 다시 검사하므로 그사이 바뀐 한도에 걸리면 근무 창에 사유가 뜬다

**많으면 — 관리 › 데이터 '근무 다시 계산'(터미널 없이, 설계 D10-07)**
→ 관리자로 **관리 › 시스템 › 데이터**(`/settings/data`)의 '근무 다시 계산' 카드 → 시작일·종료일에 바뀐 날짜를 **둘 다** 적는다
  (그 날짜에 걸친 근무 — 그날 시작한 근무와 전날 밤 시작해 그날로 넘어온 근무). 서비스 칸은 **모두** 고른다(가산이 있는 6개 — 활동지원·자부담은 한 칸) → '미리 보기'
→ 바뀔 근무(실근무·가산 전후)를 보고 'N건 다시 계산' → 확인. 계획은 아래 스크립트와 같은 함수다(`src/domain/schedule/scheduleRecalcPlan.ts`).
  고친 근무는 `updatedBy`가 누른 관리자이고 관리 › 변경 이력에 '근무 다시 계산' 1건이 남는다
→ 한 번에 92일·근무 3,000건까지 — 넘으면 날짜를 나눈다. 건너뛴 근무가 있다고 나오면 '미리 보기'를 다시 눌러 남은 근무를 실행한다

**많으면 — 재계산 스크립트(날짜 범위, 자격증명이 있는 운영자)**
→ `npm run migrate:recalc-surcharge-break -- --from=YYYY-MM-DD --to=YYYY-MM-DD --dry-run` — 바뀐 날짜 하루면 `--from`·`--to`에 그 날짜를
  둘 다 적는다(그 날짜에 **걸친** 근무 — 그날 시작한 근무와 전날 밤 시작해 그날로 넘어온 근무, 양 끝 포함. `=`로 붙여 적는다 —
  `--from 2026-12-25`처럼 띄어 쓰면 멈춘다). 읽기 예상치(근무·분할 대상자·공휴일 조회의 문서 수)만 보이고 멈춘다
→ 수치를 확인했으면 `-- … --dry-run --yes`로 바뀔 근무 목록을 보고, `-- … --yes`로 실제로 고친다(멱등)
  범위를 주지 않으면 **전 기간**을 읽고 고친다 — 1년치면 일일 읽기 한도를 넘을 수 있고 정산이 끝난 지난 급여에 닿는다.
  범위 앞 3일·뒤 2일을 더 읽는다(전날 밤 근무 + 활동지원·자부담 일 4h 캡 그룹이 자정 분할로 이웃 날과 이어진다). **태평양 자정 직후**에 돌린다
  `--services=돌봄코치,일용근로`처럼 서비스를 좁힐 수 있다(기본은 활동지원·자부담·방문요양·방문목욕·돌봄코치·일용근로 6개,
  활동지원·자부담은 함께만). 방문요양·방문목욕·돌봄코치·일용근로는 가산과 함께 실근무(`hours`, 휴게 공제)도 지금 규칙으로 다시 쓰고,
  활동지원·자부담은 가산과 자정 분할 사본만 고친다 — 분할 여부는 대상자 설정에서 읽는다
  고친 근무는 `updatedBy: "migrate:recalc-surcharge-break"`로 남고, 캐시 게이트·달력 신호는 근무 갱신과 **같은 배치**로 올라간다
  (`commitScheduleUpdates` — 중간에 멈춰도 커밋된 근무의 캐시는 식어 있다)
→ 스크립트는 맨 먼저 `대상: 실제 프로젝트 …` 또는 `대상: 에뮬레이터 …`를 출력한다 — 의도한 곳이 아니면 바로 멈춘다(Ctrl+C).
  설정한 프로젝트(`FIREBASE_PROJECT_ID`)와 서비스 계정 키의 프로젝트가 다르면 스크립트가 스스로 멈춘다
→ 실제로 고치면 문서마다 변경 전 값이 `backups/migrations/<스크립트>-<시각>.jsonl`(만든 사람만 읽음)에 남고,
  관리 › 변경 이력에 '운영 스크립트 일괄 수정' 1건(고친 건수·필드·기록 파일 이름)이 남는다. 되돌릴 때는 이 파일의 `before`를 쓴다.
  다시 돌려 바뀐 것이 없으면 파일도 이력도 남지 않는다(B5-021)
→ 돌봄코치 실근무가 바뀌면 끝에 **알림만** 나온다 — 그 달 60시간 이상인 인력, 연간 한도를 넘는 대상자(고치지 않는다 — 근무를 옮기거나
  나눌지는 사람이 정한다). 대상자 연간은 그 해 돌봄코치 근무를 다시 읽어 세고, 읽을 수를 먼저 보인다

## 시나리오 7: 레거시 폴백 점검 — 지워도 되는지 운영 데이터로 확인

이 점검은 저장 모양 바꾸기(시나리오 9)의 끝 단계 — 3 확인 → 4 좁히기 — 다. 새로 바꾸는 모양도 마지막에 여기서 0건을 확인하고 폴백을 지운다.

코드에는 옛 문서를 위한 폴백이 남아 있다(옛 `role` 단일값, 만드는 곳이 없는 `isPublicHolidaySession`, ownerId 없는 시나리오,
휴게 분 없는 주거코치 근무, 표 밖 서비스명, 기준 연도 없는 이월, 정본 하나로 모은 개념의 옛 사본 — `시니어SessionLimit`·패턴 `skipHolidays`·
숫자 하나 요일, 설계 D1-03). 쓸 때 검사(설계 D5-04)가 생기기 전에 저장된 목록 밖 값(등급·패턴 서비스·한도 키)과 rules·서버가 다르게 보는
역할 모양도 함께 센다. 지워도 되는지는 **운영 DB에 그런 문서가 0건인지**로만 안다 —
CI·에뮬레이터에는 운영 데이터가 없다(종합분석 B2 묶음 3). 그래서 폴백은 이 점검의 0건 증적이 생긴 뒤에만, 항목마다 별도 배포로 지운다.

운영자 `npm run check:legacy` 실행(쓰기 없음)
→ 맨 먼저 `대상: 실제 프로젝트 …`를 출력한다 — 의도한 곳이 아니면 바로 멈춘다(Ctrl+C). 설정 프로젝트와 서비스 계정 키가 다르면 스스로 멈춘다
→ 1단계: 컬렉션 전체 수 count() 5건, 2단계: 점검 count() 13건 — 시작 전에 예상 읽기를 보인다(목표 규모 ≈100읽기, 근무 수만 건이면 그만큼 1,000건당 1)
→ 점검마다 **보낸 조회 그대로**(`users.where("roles", "array-contains-any", […]).count()` 꼴)와 건수, 건수에 맞는 할 일을 출력한다.
  Firestore는 '필드가 없는 문서'를 직접 고를 수 없어 옛 모양 = 전체 − 현행 모양으로 센다(필터는 그 필드가 없는 문서를 늘 뺀다 —
  에뮬레이터 통합 테스트 `tests/integration/legacyDataCheck.emulator.test.ts`가 이 의미를 확인한다)
→ `npm run check:legacy -- --detail --yes` — 문서를 받아야 아는 것(대상자 전체 두 번(이월 필드·한도 맵)·시나리오 전체·주거코치 근무 전체(유형·휴게 두 필드)·사용자 전체(roles 한 필드)·표 밖 서비스 근무 최대 500건·상시 가용성 문서 1건)까지.
  `--yes`가 없으면 예상치만 보이고 문서를 받기 전에 멈춘다
→ 끝에 `docs/운영-점검표.md` '증적'에 옮길 **증적 한 줄**(`check:legacy YYYY-MM-DD (대상): 점검=건수, …`)이 나온다 — 그대로 남긴다
⚠️ 한도의 하루는 태평양 자정(한국 16:00, 서머타임 해제 기간 17:00)에 바뀐다 — 그 직후에 돌린다. 에뮬레이터는 `FIRESTORE_EMULATOR_HOST`를 주고 돌린다.

| 점검 | 0건이면 → 지울 것(별도 배포) | 있으면 → 먼저 할 것 |
| --- | --- | --- |
| `users-without-roles` — roles에 아는 역할이 없는 사용자(roles 없음·빈 배열·모르는 값뿐) | ① 코드 폴백: `src/domain/access/roles.ts:46`(getUserRoles의 `role` 폴백) · `src/server/access/activeAdmins.ts:17`(`role ==` 조회) · `src/types/user.ts:17`(roles 필수로). `role` 필드(대표 역할)는 남긴다 ② 그 배포 **뒤** rules: `firestore.rules:25-27` `rolesOf` — 먼저 `tests/firestore/firestore.rules.test.ts`의 legacy-worker 단언(1000행 부근)을 '역할 없음'으로 바꾼다 (마이그레이션 보관은 이것만으로 정하지 않는다 — 아래 `one-off-migrations`) | `npm run check:roles`로 문서 확인 → `npm run migrate:roles -- --dry-run --yes` → `-- --yes` → 다시 점검. roles가 빈 배열·모르는 값뿐·배열 아닌 계정이 있으면 `migrate:roles`가 그 계정의 `role`을 목록으로 보이고 **쓰기 전에 멈춘다** — 관리 › 계정에서 각 `role`이 맞는지 본 뒤 `--roles-reviewed`를 붙여 돌린다(설계 D3-02). 0건 전에는 지우지 않는다(그 사용자가 권한을 잃는다) |
| `users-empty-roles` — roles가 빈 배열(B5-023) | 할 일 없음 | 브라우저(rules)에서 역할 없음으로, 서버는 옛 `role`로 본다 — `role`을 확인한 뒤 `migrate:roles -- --yes --roles-reviewed`로 채운다 |
| `schedules-public-holiday-session` — `isPublicHolidaySession == true`(A5-057, 만드는 코드 없음) | `src/types/schedule.ts:21` 필드와 읽는 곳 전부(`grep -rn isPublicHolidaySession src` — 달력·인쇄·현황·바우처·roster, `server/routes/schedules/by-clients.ts` 필드 목록·`worker-summary.ts`), 시니어 회차 설명(`domain/schedule/seniorSessions.ts`)과 테스트 픽스처 | 시니어 회차에 세는 옛 문서다 — 지울지 사람이 정한 뒤 마이그레이션(변경 전 값 기록 — `scripts/lib/migrationRunner.ts`)으로 정리하고 다시 점검 |
| `scenarios-without-owner` — ownerId 없는 시나리오(B5-026) | `src/server/routes/schedule-scenarios.ts:150-152`(assertScenarioOwner의 `undefined`)·`:205`(`ownerId !== undefined`) — ownerId가 undefined로 쓰기에 들어가지 않게 가드는 남긴다 | 관리자가 필요 없는 옛 시나리오를 지운다(백필하지 않기로 했다) |
| `schedules-day-activity-extended`·`patterns-day-activity-extended` — 서비스가 옛 이름 "주간활동(확장형)"(A7-041) | 할 일 없음 — 보관은 아래 `one-off-migrations`가 다른 점검과 함께 정한다 | `npm run migrate:day-activity-extended -- --dry-run --yes` → `-- --yes` → 다시 점검 |
| `clients-day-activity-extended-limit` — `serviceLimits["주간활동(확장형)"]`(숫자)가 남은 대상자. 조회는 `clients.where("serviceLimits.주간활동(확장형)", ">=", -Infinity)` — 범위 비교는 같은 타입끼리라 숫자만 센다(마이그레이션도 숫자만 옮긴다) | 할 일 없음 — 보관은 아래 `one-off-migrations` | 그 대상자는 `주간활동ExtendedHours`가 없어 확장형으로 보이지 않고, 활동지원 복지부 배정에서 그 해 차감 시간을 빼지 않는다(한도·이월이 그만큼 크다 — A2-002). `migrate:day-activity-extended`가 옮긴다 — 위와 같은 순서 |
| `schedules-unlisted-service` — 능력표 밖 서비스명(service 없음 포함) | **유지 권장** — `src/domain/service/serviceRegistry.ts`의 `UNLISTED_SERVICE_SUNDAY_FACTOR`·`serviceDisplay`(표 밖 회색 표시) | `--detail --yes`로 이름을 본다. 이름을 고칠지(가산·색이 바뀐다) 사람이 정한다 |
| `clients-senior-session-limit` — 옛 시니어 회차 칸 `시니어SessionLimit`(숫자)가 남은 대상자(설계 D1-03). 정본은 `serviceLimits.시니어`이고 서버는 옛 칸을 더 쓰지도 지우지도 않는다 | `src/domain/client/clientLimits.ts:81`(getSeniorSessionLimit의 `시니어SessionLimit` 분기)·`src/types/client.ts:29` | 0건으로 만들려면 옛 값을 `serviceLimits.시니어`로 옮기고 칸을 지우는 일회성 마이그레이션이 필요하다(아직 없다 — 건수를 보고 사람이 정한다). 그 전에는 폴백을 지우지 않는다 — 옛 칸만 있는 대상자의 한도가 기본 20회로 바뀐다 |
| `clients-ltc-grade-unlisted` — 장기요양 등급이 목록(1~5등급·인지지원등급) 밖 글자인 대상자(설계 D5-04). 조회는 `not-in` — 등급이 없거나 null인 대상자는 걸리지 않는다 | 할 일 없음 | 등급별 단가와 맞지 않아 '공통' 단가만 적용된다(없으면 0원). 관리 › 대상자에서 등급을 목록에서 다시 고른다(편집 칸이 '목록 밖 — 다시 골라 주세요'로 보인다). 서버는 바꾸지 않은 옛 값은 그대로 둔다 |
| `patterns-without-holiday-policy` — 공휴일 처리(`holidayPolicy`)가 목록 값이 아닌 반복 패턴(옛 사본 `skipHolidays`로 해석, 설계 D1-03) | `src/domain/voucher/patternHolidayPolicy.ts:19`(resolvePatternHolidayPolicy의 `skipHolidays` 해석)·`src/types/schedule.ts:149`·옛 화면 탭이 보내는 `skipHolidays`를 받는 분기(`src/server/routes/patterns.ts`) | 관리 › 반복 패턴에서 그 패턴을 열어 다시 저장하면 `holidayPolicy`로 저장되고 사본은 사라진다. 그 전에는 지우지 않는다 — '공휴일 제외' 패턴이 공휴일에도 근무를 만든다 |
| `patterns-unlisted-service` — 능력표 밖 서비스명의 반복 패턴(service 없음·옛 이름 포함, 설계 D5-04) | 할 일 없음 | 적용하면 서버가 근무 저장을 거부한다. 옛 이름 "주간활동(확장형)"은 `migrate:day-activity-extended`가 고친다. 그 밖은 관리 › 반복 패턴에서 서비스를 다시 골라 저장하거나 지운다(사람이 정한다) |
| `patterns-day-of-week-number` — 반복 요일 `dayOfWeek`가 배열이 아니라 숫자 하나인 패턴. 조회는 `>= -Infinity` — 범위 비교는 같은 타입끼리라 배열은 걸리지 않는다 | `src/domain/voucher/patternApply.ts:53`·`src/domain/voucher/patternDeviation.ts:114`의 `Array.isArray(pattern.dayOfWeek)` 분기 | 관리 › 반복 패턴에서 그 패턴을 열어 요일을 확인하고 다시 저장한다(서버는 배열만 받는다) |
| `one-off-migrations` — 일회성 마이그레이션 `migrate:roles`·`migrate:day-activity-extended`를 보관해도 되나(A7-041, 출력에 근거 건수와 함께 나온다) | 위 `users-without-roles`·`schedules-/patterns-day-activity-extended`·`clients-day-activity-extended-limit`가 **모두** 0건이고 `npm run check:roles`도 '문제 0개'일 때만 — roles에 아는 역할과 모르는 값이 섞인 사용자(`migrate:roles`가 모르는 값을 뺀다)는 count()로 셀 수 없어 `check:roles`가 문서를 받아 본다(B2 §4). 그때 `scripts/migrate-roles.ts`·`scripts/migrate-day-activity-extended.ts`를 scripts 아래 archive 폴더(그때 만든다)로 옮기고 package.json `migrate:roles`·`migrate:day-activity-extended`와 `tests/scripts/migrationRunner.test.ts` 목록의 두 이름을 지운다(게이트에서는 2026-11-09에 이미 뺐다 — A1-004·A1-005) | "아직 아니다" — 남은 점검의 할 일대로 마이그레이션을 돌리고 다시 점검한다. `check:roles`에 `roles missing or not array`·`roles empty`·`roles contains invalid values` 줄이 있으면 `migrate:roles`가 먼저다. 그 전에는 스크립트를 지우지 않는다(옛 문서를 고칠 수단이 없어진다) |
| `clients-carryover-reseed`(`--detail`) — 기준 연도 없이 시작값·1월 아닌 시작월이 있는 대상자 | **유지 권장** — `src/domain/client/carryover.ts:56, 62`의 `startYear === undefined` 분기(지우면 상세 경고 `ClientInlineDetail`·편집 검사 `clientEditorForm`도) | 관리 › 대상자에서 이월 기준 연도를 채운다(사람이 판단 — 이월 시간이 바뀔 수 있다) |
| `coach-work-shifts-without-break`(`--detail`) — 휴게 분(`breakMinutes`)이 숫자가 아닌 주거코치 **근무**(`dayType` 없음·`work` — 급여와 같은 판정, A6-001). 주휴·연차·교육 표시는 지금 앱도 휴게 없이 저장하지만 급여가 휴게를 읽지 않아 세지 않는다 | **유지 권장** — `src/domain/payroll/coachPayroll.ts:68`의 `COACH_DEFAULT_BREAK_MINUTES` 폴백(지우면 근무 창 기본값 `src/features/coach/HouseCoachModal.tsx`도 함께) | 급여가 휴게 60분을 뺀다 — 폴백을 지우려면 breakMinutes 백필(채울 값은 사람이 정한다 — 급여 금액이 바뀔 수 있다)과 영향 월 `reportSources` 올림이 먼저 |
| `scenarios-baseline-without-fingerprint`(`--detail`) — 지문 없는 baseline | `src/domain/scenario/scenarioPromote.ts:176-178`(updatedAt 판정)·`src/types/scenario.ts:26`(`fingerprint?` → 필수)·`scenarioPromote.test.ts` 옛 사례 | 반영 때 확인 창이 더 뜰 뿐이다 — 필요 없는 옛 시나리오를 지운다 |
| `clients-service-limit-unlisted-keys`(`--detail`) — `serviceLimits`에 서비스 목록 밖 키가 있는 대상자(옛 확장형 키는 `clients-day-activity-extended-limit`가 따로 센다, 설계 D5-04) | 할 일 없음 | 관리 › 대상자에서 그 대상자의 한도를 확인해 저장하면 편집 화면이 아는 서비스의 한도만 보내 목록 밖 키가 빠진다. 어느 서비스의 한도였는지 모르면 저장 전에 사람이 문서를 본다 |
| `users-roles-needs-review`(`--detail`) — roles가 빈 배열·모르는 값뿐·배열 아닌 사용자(rules는 역할 없음, 서버는 옛 `role` — B5-023·설계 D3-02). 판정은 `rolesShape`(`src/domain/access/roles.ts`) | 할 일 없음 | `migrate:roles`가 이 계정들의 `role`을 목록으로 보이고 멈춘다 — 관리 › 계정에서 각 `role`을 확인한 뒤 `--roles-reviewed`를 붙여 돌린다 |
| `weekly-availability-empty`(`--detail`) — 상시 가용성이 `{}`(모든 요일 불가)인 인력(A6-003) | 할 일 없음(지울 폴백이 아니다) | 2026-11-03 전에는 '시간대 지정'을 끈 저장이 `{}`로 남았다(원래 뜻은 '언제든 가능'). 출력된 인력 id를 관리 › 근무 불가에서 보고, 아니면 '시간대 지정'을 끄고 저장해 미설정으로 돌린다 — 일부러 모든 요일 불가로 둔 사람은 그대로(사람이 판단) |

**count()로 셀 수 없어 콘솔에서 보는 것**(점검 출력 끝에도 나온다)
- `firestore.indexes.json:114-121` `users (role, isActive)` — 쓰는 조회가 없다. 콘솔 › Firestore › 색인 사용량이 0이면 지운다(B2-013 — role 폴백 제거와 묶지 않는다).
  색인 삭제 배포는 `firebase deploy --only firestore:indexes`가 지울지 묻는다(`--force` 없이 확인하고 지운다)
- `firestore.indexes.json:47-55` `schedules (workerId, date, startTime)` — 쓰는 조회가 없다(A3-039). 사용량 0이면 같은 방법으로 지운다
- Cloud Monitoring 지표 이름 — Metrics Explorer에서 `firestore.googleapis.com/document/read_count`·`write_count`에 시계열이 없으면
  `src/server/monitoring/firestoreUsage.ts:22-29`의 예전 이름 후보를 지운다(현행 `read_ops_count`·`write_ops_count`만 남긴다)

## 시나리오 8: 휴게 새 규칙 배포 뒤 12월 이후 근무 다시 계산(일회성 — 설계 D6-12)

2026-12-01 이후 시작한 돌봄코치·일용근로 근무가 정확히 4시간이면 휴게 0이다(`FOUR_HOUR_BREAK_EXEMPT_FROM`). 규칙이 배포되기 전에 저장한
그 근무는 실근무 3.5h로 남아 있으므로, **12월분 급여 정산 전에** 배포하고 다시 계산한다. 시행일 전 근무는 값이 그대로다(멱등).

**화면으로(운영자 — 터미널 없이, 설계 D10-07)**: 앱 배포(규칙이 든 버전과 '근무 다시 계산' 단추) 확인
→ 관리자로 로그인해 **관리 › 시스템 › 데이터**(`/settings/data`)의 '근무 다시 계산' 카드
→ 시작일 `2026-12-01`·종료일 `2026-12-31`(기본이 이번 달이다), 서비스는 **돌봄코치·일용근로**만 고른다 → '미리 보기'
  — 바뀔 근무(실근무 `3.5h → 4h`)와 돌봄코치 한도 알림(그 달 60시간 이상 인력·연간 한도를 넘는 대상자)을 본다. 읽기만 한다
→ 'N건 다시 계산' → 확인. 끝에 고친 건수가 나온다. 한도 알림은 담당자에게 전한다 — 화면은 고치지 않는다
→ '그 사이 다른 사람이 고친 근무가 섞여 N건은 건너뛰었습니다'가 나오면 '미리 보기'를 다시 눌러 남은 근무를 실행한다
→ 다시 '미리 보기'가 '바뀔 근무가 없습니다'면 끝. 급여 화면(관리 › 정산)에서 12월 돌봄코치 4시간 근무가 4시간으로 잡히는지 한 명 확인한다.
  관리 › 변경 이력에 '근무 다시 계산' 1건(범위·서비스·건수)이 남는다

읽기는 1회(미리 보기 또는 실행)마다 읽는 범위의 고른 서비스 근무 수(12월 돌봄코치·일용근로면 ≈300~1,900 — 앞 3일·뒤 2일 포함)와
미리 보기의 돌봄코치 연간 확인이다. 한 번에 92일·근무 3,000건까지이고 넘으면 날짜를 나누라고 알린다.

**스크립트로(같은 계획 — 자격증명이 있는 운영자)**: 앱 배포 확인
→ **태평양 자정 직후** `npm run migrate:recalc-surcharge-break -- --from=2026-12-01 --services=돌봄코치,일용근로 --dry-run`
  — 예상 읽기(≈300~1,900 — 12월 이후 두 서비스 근무 수 + 앞 3일·뒤 2일)를 확인. 11-30 밤에 시작한 근무도 함께 보지만 옛 휴게 식이라 값이 그대로다
→ `-- --from=2026-12-01 --services=돌봄코치,일용근로 --dry-run --yes` — 바뀔 근무(`hours 3.5 → 4`)와 돌봄코치 한도 알림을 본다
→ `-- --from=2026-12-01 --services=돌봄코치,일용근로 --yes` — 실제로 고친다. 끝의 알림(그 달 60시간 이상 인력·연간 한도를 넘는 대상자)을
  담당자에게 전한다 — 스크립트는 고치지 않는다
→ 다시 돌려 `0건 조정 대상`이면 끝. 급여 화면(관리 › 정산)에서 12월 돌봄코치 4시간 근무가 4시간으로 잡히는지 한 명 확인한다

## 시나리오 9: 저장 모양 바꾸기 — 넓히기 → 옮기기 → 확인 → 좁히기(설계 D8-04)

문서의 필드 이름이나 모양을 바꿀 때(예: 대상자 `assignedStaffIds` → `assigneeIds` — 설계 실행 목록 E5) 한동안 **옛 탭·옛 문서·옛 rules**가 새 앱과 함께 있다.
한 번에 바꾸면 옛 탭이 보낸 편집이 사라지거나, 목록 쿼리가 옛 문서 하나에 걸려 통째로 거부된다. 그래서 네 단계로 나누고, 단계마다 넘어가는 조건을 본 뒤 다음으로 간다.
진행 중인 변경은 `docs/운영-점검표.md` '저장 모양 대장'에 한 줄 — 번호가 곧 데이터 모양 버전이다(원본 문서에 버전 필드는 두지 않는다 — 쓰기마다 필드가 늘고,
옛 문서를 버전으로 거르려 해도 결국 같은 마이그레이션이 필요하다).

| 단계 | 하는 일 | 배포 순서 | 넘어가는 조건 |
| --- | --- | --- | --- |
| 1 넓히기 | 새 모양 색인 → 앱이 두 모양을 읽고 새 모양으로 쓴다(입력의 옛 모양도 받는다) → rules가 두 모양을 허용한다 | 색인(Ready 확인) → 앱 → rules — `docs/deployment/firebase-vercel-release.md` | 색인 Ready, 앱·rules 배포 끝 |
| 2 옮기기 | 마이그레이션 스크립트 — 변경 전 값 파일·감사 1건(`scripts/lib/migrationRunner.ts`), 근무를 고치면 캐시 게이트·신호를 같은 배치에서(`commitScheduleUpdates` — 설계 D2-02) | 태평양 자정 직후 `--dry-run` → `--yes` | `--dry-run` 건수가 예상과 같다 |
| 3 확인 | `check:legacy`에 '옛 모양 남음' 점검을 더해(`scripts/lib/legacyDataCheck.ts`) 운영 데이터로 센다 | 스크립트 | 0건 — 증적 한 줄을 대장·'증적'에 |
| 4 좁히기 | 앱이 새 모양만 → rules가 새 모양만 → 옛 키 지우기(옛 탭이 사라진 뒤 — 앱 배포에서 하루 이상) → 옛 색인 삭제 | 앱 → rules → 스크립트 → 색인, 항목마다 별도 배포 | 시나리오 7 — 0건이 된 것만 |

- rules가 읽는 필드(권한 필드)는 1·4단계의 rules를 두 모양 모두에 대해 rules 테스트(`tests/firestore/firestore.rules.test.ts`)로 고정한 뒤 배포한다. 거꾸로 하면 옛 모양에 기대던 계정이 브라우저에서 거부된다.
- 근무 문서를 고치는 옮기기는 `commitScheduleUpdates`만 쓴다 — 게이트를 나중에 올리면 달력·현황이 낡은 캐시를 준다('운영 규칙' 아래).
- 캐시 문서(`reportCaches`)의 모양은 이 절차가 아니다 — `schemaVersion`을 올리면(`src/server/cache/reportCache.ts`) 옛 캐시가 미스로 다시 만들어진다.

## 운영 규칙: 캐시 게이트는 캐시와 함께만 지운다(설계 D2-02)

`reportSources/*`(게이트)는 `reportCaches/*`(캐시)가 "언제 만들어졌는지"를 재는 버전이다. 콘솔에서 게이트만 지우면 버전이 0부터 다시
세어져, 예전 버전 0에 찍힌 낡은 캐시가 다시 히트할 수 있다. 캐시를 비우고 싶으면 **캐시만** 지운다(다음 요청이 원본에서 다시 만든다).
게이트를 지워야 하면 그 게이트를 보는 캐시를 함께 지운다 — 조직 월 `schedules-{월}`은 급여·자부담·현황 이월 캐시, `schedulesClient-*`·
`schedulesWorker-*`는 그 대상자·근무자의 월 근무 캐시다(키의 정본은 `src/server/schedules/scheduleCacheBumps.ts` 머리 주석).

## 상시 검증 (CI)

위 시나리오는 운영자가 수동으로 한다. 매 푸시마다 도는 것은 `.github/workflows/ci.yml`이다:
`static`(lint · tsc · vitest · build · diff check) + `emulator`(rules · integration · e2e).
