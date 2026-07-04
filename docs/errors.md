# Errors

재현 가능한 오류와 그 해소 내역을 기록하는 운영 대장. 새 항목은 맨 위에 추가한다.

형식: `날짜 | 증상 | 원인 | 조치 | 재발 방지`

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
