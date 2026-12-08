# data-schedule-performance

> **기록(2026-07-16) — 고치지 않는다.** 지금 기능 설명은 `docs/modules/`다.

- Version: 1.0.0
- Layer: api/db
- Status: 구현완료

## Responsibility

일정 저장 API의 Firestore 읽기 범위를 줄이고, 대표 월 기준 비용 후보를 수치로 측정한다.

## Owned Files

- `src/app/api/schedules/route.ts`
- `scripts/measure-schedule-api-load.js`
- `firestore.indexes.json`

## Interfaces

- `/api/schedules` 응답 shape은 변경하지 않는다.
- `measure:schedule-api`는 사람이 읽는 로그와 JSON summary를 함께 출력한다.

## Change Log

- 1.0.0: 돌봄코치 연간 한도 조회 범위 축소, 복합 인덱스, 읽기 후보 측정 기준 구현.
