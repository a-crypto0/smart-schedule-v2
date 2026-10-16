# 운영 스크립트 시나리오

`docs/구동흐름도.md`에 있던 내용을 옮겼다. 그 문서는 **모듈 사이의 데이터 흐름**을 그리는
자리이고, 아래는 **운영자가 실행하는 스크립트**의 절차라 축이 다르다.

## 시나리오 1: Preview 릴리스 검증

운영자 `npm run release:verify:preview` 실행
→ `scripts/release-verify.js`: target=preview, 대표 year/month 결정
→ [로컬 검증] lint/test/build/rules/audit/diff 실행
→ [환경 검증] strict readiness, roles check, schedule API 측정 실행 ⚠️ Firebase Admin credential 필요
→ [원격 검증] Preview URL 기준 role smoke, Playwright remote, accessibility 실행 ⚠️ URL과 역할 계정 env 필요
→ 결과 exit code로 배포 가능 여부 결정

## 시나리오 2: 일정 저장 성능 측정

운영자 `npm run measure:schedule-api -- --year=YYYY --month=M` 실행
→ 대표 월±1일 일정/주거코치 후보를 **count()로 센다**(문서를 받지 않는다 — 예전엔 올해 근무 전체를 받아 1회로 한도를 넘겼다)
→ 돌봄코치 연간 후보를 service+date 범위로 측정(clientId만 받음) ⚠️ 인덱스 `schedules (service, date)` 필요(없으면 돌봄코치 전체로 폴백)
→ 마이그레이션·백필·백업은 예상 읽기 수를 보여주고 `--yes`가 있어야 진행한다(`--dry-run`도 같은 양을 읽는다)
→ 읽기 후보가 기준을 넘으면 실패 exit code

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

`directories/clients`는 클라이언트가 직접 읽지 못하므로(rules가 `workers`만 허용) 감지 지점이
다르다 — 주거코치가 첫 검색을 하면 `/api/clients/search`가 조각·누락을 보고 **서버에서**
재생성한 뒤 결과를 돌려준다. 운영자가 할 일은 여기서도 없다.

확인: Firestore에서 `directories/workers`·`directories/clients`와 `holidayIndex/{올해}`에
`complete: true`가 있는지.

요약이 완전한데도 원본과 어긋났다면(Firestore를 직접 편집한 경우) 관리자 계정으로
`POST /api/directories/rebuild?force=1`을 호출해 강제 재생성한다.

## 시나리오 5: 일일 읽기 예산 점검

운영자 `npm run measure:read-budget -- --admins=5 --staff=20 --workers=150 --sessions=2` 실행
→ 실데이터로 세션당 읽기를 재고 역할별 인원 × 콜드 세션 수를 곱해 **일일 총합**을 낸다
  ⚠️ Firebase Admin credential 필요
→ 경보 35,000 / 실패 50,000
⚠️ 쓰기는 없지만 **세는 것 자체가 읽기**다(한 번에 수만 건). 한도가 빡빡한 날엔 돌리지 말고,
   가능하면 하루 시작 직후 1회만 실행한다.

## 상시 검증 (CI)

위 네 가지는 운영자가 수동 실행한다. 매 푸시마다 도는 것은 `.github/workflows/ci.yml`이다:
`static`(lint · tsc · vitest · build · diff check) + `emulator`(rules · integration · e2e).
