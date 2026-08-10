# Errors

재현 가능한 오류와 그 해소 내역을 기록하는 운영 대장. 새 항목은 맨 위에 추가한다.

형식: `날짜 | 증상 | 원인 | 조치 | 재발 방지`

## 2026-08-10 — 근무 저장 전면 실패 (`9 FAILED_PRECONDITION: The query requires an index`)

- 증상: 달력에서 근무를 저장하면 모달에 `저장 중 오류가 발생했습니다. (9 FAILED_PRECONDITION: The query requires an index ... collectionGroups/houseCoachShifts/indexes/...)`. 주거코치 근무뿐 아니라 **일반 근무 저장·삭제도 전부** 실패.
- 원인: `firestore.indexes.json`의 `houseCoachShifts (coachId ASC, date ASC)` 복합 인덱스가 **배포되지 않음**. 이 인덱스는 614b9a5(읽기 절감 — 충돌검사 스코프화)에서 추가됐고 커밋 메시지·CLAUDE.md에 "코드보다 먼저 배포" 경고가 있었으나 실행되지 않았다. `/api/house-coach-shifts`뿐 아니라 `/api/schedules`의 겸직 이중배정 교차검사(`src/server/routes/schedules.ts:145-152`)도 같은 쿼리를 쓰기 때문에 영향 범위가 문서보다 넓었다.
- 조치: `npm run deploy:indexes`(= `firebase deploy --only firestore:indexes --project smart-schedule-v2`). 콘솔 링크로 단건 생성해도 되지만, 마지막 인덱스 배포 기록이 2026-05-26이라 **e68c232 `clients(team,isActive)` · fec6b42 `scheduleScenarios(year,month,updatedAt)` · 614b9a5 `houseCoachShifts(coachId,date)` 3건이 함께 누락**된 상태 → 파일 전체 배포로 한 번에 맞춘다. 인덱스가 `Ready`가 될 때까지(수 분) 대기.
- 재발 방지: ① `deploy:indexes`/`deploy:rules` npm 스크립트 추가(한 줄로 실행 가능) ② `firestore.indexes.json`이 바뀐 커밋은 앱 배포 **전에** 인덱스부터 배포 — `git log --oneline -- firestore.indexes.json`으로 마지막 배포 기록(`docs/deployment/firebase-vercel-release.md`) 이후 변경분을 확인할 것.

## 2026-08-10 — 모든 페이지에서 `/favicon.ico` 404

- 증상: 콘솔에 `Failed to load resource: the server responded with a status of 404 ()`가 상시 출력. 실제 오류 판독을 방해.
- 원인: `metadata.icons`에 `apple`만 있고 `icon`이 없어 브라우저가 `/favicon.ico`를 자동 요청했는데, 저장소에 favicon 파일이 없다(`public/`에는 `apple-touch-icon.png`·`icons/*`만 존재).
- 조치: `src/app/layout.tsx`의 `metadata.icons.icon`을 `/icons/icon-192.png`로 지정.
- 재발 방지: 콘솔 404를 기능 오류와 혼동하지 말 것 — Firestore 권한/인덱스 오류는 404가 아니라 `FirebaseError`(permission-denied / failed-precondition)로 나타난다.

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
