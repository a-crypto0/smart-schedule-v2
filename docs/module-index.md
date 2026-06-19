# Module Index

이 문서는 운영 배포 완성도 98%+ 작업의 모듈 경계를 기록한다. 세부 흐름은 `docs/구동흐름도.md`를 참조한다.

| Module | Version | Layer | Status | Responsibility |
| --- | --- | --- | --- | --- |
| release-operations | 1.0.0 | scripts/docs | 구현완료 | Preview/Production 릴리스 검증 게이트, 운영 증거 기록 |
| data-schedule-performance | 1.0.0 | api/db | 구현완료 | 일정 API 읽기 범위, Firestore index, 비용 측정 |
| frontend-quality | 1.0.0 | frontend/test | 구현완료 | 핵심 화면 Playwright smoke와 접근성 검증 |

## Layer Connections

- `release-operations`는 npm scripts에서 시작해 기존 검증 스크립트와 원격 smoke를 순차 실행한다.
- `data-schedule-performance`는 `/api/schedules`와 Firestore `schedules` index, `measure:schedule-api`가 연결된다.
- `frontend-quality`는 Playwright 설정과 `tests/e2e` 시나리오로 `/login`, `/dashboard`, `/calendar`, `/settings` 화면을 검증한다.
