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
→ 대표 월±1일 일정/주거코치 후보 조회
→ 돌봄코치 연간 후보를 clientId+service+date 범위로 측정 ⚠️ Firestore index 필요
→ 읽기 후보가 기준을 넘으면 실패 exit code

## 시나리오 3: 핵심 화면 UI 검증

검증자 Playwright 실행
→ mobile/tablet/desktop viewport로 `/login`, `/dashboard`, `/calendar`, `/settings` 접속
→ 콘솔 오류, 앱 오류 텍스트, 큰 가로 overflow 검사
→ remote 계정 env가 있을 때 로그인 후 달력 월/목록 전환과 설정 탭 접근 확인 ⚠️ 운영 Production에서는 쓰기 금지

## 상시 검증 (CI)

위 세 가지는 운영자가 수동 실행한다. 매 푸시마다 도는 것은 `.github/workflows/ci.yml`이다:
`static`(lint · tsc · vitest · build · diff check) + `emulator`(rules · integration · e2e).
