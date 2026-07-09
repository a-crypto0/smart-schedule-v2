# Errors

재현 가능한 오류와 그 해소 내역을 기록하는 운영 대장. 새 항목은 맨 위에 추가한다.

형식: `날짜 | 증상 | 원인 | 조치 | 재발 방지`

## 2026-07-09 — 근무 저장 시 `9 FAILED_PRECONDITION: The query requires an index` (schedules `clientId+service+date`)

- 증상: 근무(특히 돌봄코치 연간 한도 대상) 저장 시 "저장 중 오류가 발생했습니다. (9 FAILED_PRECONDITION: The query requires an index...)" — 콘솔 링크가 `schedules`의 `clientId, service, date` 복합 인덱스 생성을 요구.
- 원인: **인덱스 정의 자체는 `firestore.indexes.json`에 이미 존재**(돌봄코치 연간 한도 검사 쿼리 `api/schedules/route.ts` — `clientId == · service == · date range`가 사용). 그러나 이 인덱스는 2026-06-19 릴리스(`e4346df`/`e5664e6`)에서 추가됐는데, **그 릴리스에 `firestore:indexes` 재배포가 누락**됐다. 마지막 인덱스 배포는 2026-05-26(13개)이라 라이브 프로젝트에는 이 인덱스가 없어 런타임에서 실패. 코드/정의 버그가 아니라 **배포 누락(인덱스 드리프트)**.
- 조치: (즉시 해소) 오류 메시지의 콘솔 링크를 열면 정확한 인덱스가 미리 채워짐 → 생성 후 `사용 설정됨(Ready)` 대기, 또는 `npm run deploy:firestore:indexes`(신규 스크립트) 실행. 인덱스 빌드는 데이터량에 따라 수 분 소요. (재발 방지) `package.json`에 `deploy:firestore:indexes`/`deploy:firestore:rules`/`deploy:firestore` 스크립트 추가로 배포 단계를 일회성 명령으로 표준화.
- 재발 방지: `firestore.indexes.json`(또는 `firestore.rules`)을 변경하는 커밋은 **반드시 같은 릴리스에서 `npm run deploy:firestore` 실행**하고 콘솔에서 인덱스 `Ready`를 확인할 것. 릴리스 러ン북의 "Confirm all new composite indexes reach `Ready`" 게이트를 스킵하지 말 것.

## 2026-07-04 — house-coach-shifts 겹침 검사가 전날 야간 근무를 놓침

- 증상: 비야간 신규 주거코치 근무 저장 시, 전날 시작해 당일 아침까지 이어지는 야간 근무와 시간이 겹쳐도 저장이 통과할 수 있음.
- 원인: 겹침 후보 조회 범위가 신규 근무의 `isOvernightEnd`일 때만 ±1일로 넓어지고, 비야간이면 당일만 조회(`occupiedRange`) — 전날 문서가 후보에 안 들어옴. schedules 라우트는 무조건 ±1일 조회라 비대칭.
- 조치: 조회 범위를 항상 ±1일로 확장 + schedules와 같은 `date-*` 뮤테이션 락 공유(P1 커밋).
- 재발 방지: 겹침 검사류 조회는 "무조건 ±1일" 규칙을 따를 것. 교차 컬렉션 검사에는 공유 락 필수.

## 2026-07-04 — `npm audit --audit-level=high` 게이트 실패 (undici)

- 증상: 문서에 "high audit 통과"로 기록된 게이트가 신규 advisory 공개로 실패.
- 원인: `firebase-tools → superstatic → re2 → node-gyp → undici ≤6.26.0` (dev 체인, 런타임 번들 무영향).
- 조치: `npm audit fix`(비파괴)로 해소(P0 커밋). moderate 5건(next 내부 postcss, firebase-tools 내부 otel)은 upstream 대기.
- 재발 방지: advisory는 시간이 지나면 새로 생긴다 — 게이트 실패를 코드 회귀로 오인하지 말고 `npm audit fix` 비파괴 여부부터 확인.
