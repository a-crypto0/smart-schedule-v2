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
공휴일 화면(관리 › 근무 기준 › 공휴일)의 추가·삭제·불러오기는 근무를 다시 계산하지 않는다 — 화면과 토스트도
그렇게 안내한다(A6-006).

| 바로 반영된다 | 바뀌지 않는다(다시 저장해야 한다) |
| --- | --- |
| 급여·자부담·주거코치 급여 정산, 장기요양 금액 — 정산할 때 공휴일을 다시 읽고, 공휴일 저장이 `holidays` 게이트를 올려 캐시를 식힌다 | 저장된 가산을 쓰는 곳 — 현황 표의 사용·잔여·이월(바우처), 달력·인쇄·엑셀의 가산 표시, 지원인력 실적 |

영향받는 근무: 바뀐 날짜에 시작한 근무와 **전날 밤에 시작해 그날로 넘어온** 근무 중 가산이 있는 서비스
(활동지원·자부담·방문요양·방문목욕·돌봄코치·일용근로). 시니어·주간활동·데이케어는 가산이 없어 할 일이 없다.
공휴일 토스트가 바뀐 날짜를 보여 준다 — 불러오기에서 "바뀐 것이 없습니다"면 할 일이 없다(값이 같은 날짜는 서버가 쓰지 않는다, B4-004).

**몇 건이면 — 근무 창에서 다시 저장(권장)**
→ 근무표에서 그 날짜 근무를 근무 창으로 열어 **바꾸지 않고 저장**한다. 서버가 지금 공휴일로 가산을 다시 계산하고
  캐시·달력 신호를 함께 올린다. 활동지원·자부담은 같은 지원인력·같은 날 근무의 일 4h 캡도 함께 다시 나눈다(형제 갱신)
→ 비용: 저장 1건 ≈130~190읽기(서버 ≈25 + 브라우저 검증 + 달력·근무자 캐시 재요청 — `measure:read-budget`의 "근무 단건 저장 1회").
  저장은 겹침·한도도 다시 검사하므로 그사이 바뀐 한도에 걸리면 근무 창에 사유가 뜬다

**많으면 — 백필 스크립트(전체 재계산)**
→ `npm run migrate:recalc-surcharge-break -- --dry-run` — 읽기 예상치(아래 두 조회의 문서 수)만 보이고 멈춘다
→ 수치를 확인했으면 `-- --dry-run --yes`로 바뀔 근무 목록을 보고, `-- --yes`로 실제로 고친다(멱등)
  ⚠️ 날짜를 고를 수 없다 — 활동지원·자부담·돌봄코치·일용근로 **전 기간** 근무와 공휴일 전체를 읽는다(dry-run도 같은 양).
  일일 읽기 한도를 함께 쓰므로 **태평양 자정 직후**에 돌린다
  ⚠️ 방문요양·방문목욕은 고치지 않는다 — 그 근무는 근무 창에서 다시 저장한다
  ⚠️ 돌봄코치·일용근로는 가산과 함께 실근무(`hours`, 휴게 공제)도 지금 규칙으로 다시 쓴다. 고친 근무는
  `updatedBy: "migrate:recalc-surcharge-break"`로 남고, 캐시 게이트·달력 신호는 `bumpScheduleCacheSources`가 올린다
→ 스크립트는 맨 먼저 `대상: 실제 프로젝트 …` 또는 `대상: 에뮬레이터 …`를 출력한다 — 의도한 곳이 아니면 바로 멈춘다(Ctrl+C).
  설정한 프로젝트(`FIREBASE_PROJECT_ID`)와 서비스 계정 키의 프로젝트가 다르면 스크립트가 스스로 멈춘다
→ 실제로 고치면 문서마다 변경 전 값이 `backups/migrations/<스크립트>-<시각>.jsonl`(만든 사람만 읽음)에 남고,
  관리 › 변경 이력에 '운영 스크립트 일괄 수정' 1건(고친 건수·필드·기록 파일 이름)이 남는다. 되돌릴 때는 이 파일의 `before`를 쓴다.
  다시 돌려 바뀐 것이 없으면 파일도 이력도 남지 않는다(B5-021)

## 상시 검증 (CI)

위 시나리오는 운영자가 수동으로 한다. 매 푸시마다 도는 것은 `.github/workflows/ci.yml`이다:
`static`(lint · tsc · vitest · build · diff check) + `emulator`(rules · integration · e2e).
