# 정리보고

> **기록(2026-07-16) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`, 그 뒤 변경은 `docs/changelog.md`다.

일시: 2026-07-15  
출처: C 모드 독립 코드리뷰 정리담당 회부 3건

## 처리 결과

| 항목 | 분류 | 처리 | 효과 |
| --- | --- | --- | ---: |
| `subscribeStaffAttendanceByYear` | 죽은 코드 | 함수와 전용 `orderBy` import 제거 | -19줄 |
| `getCalendarPdfFileName` | 죽은 코드 | 함수와 실제 동작을 검증하지 않던 전용 테스트 파일 제거 | -15줄 |
| Firestore Rules 스키마 검증 함수군 | 죽은 코드 | 쓰기 전면 차단 이후 호출 0인 함수 10개 제거 | -211줄 |

코드·규칙 합계 **245줄 삭제**. 기존 API, 함수 시그니처, 데이터 형식, 화면 동작은 변경하지 않았다.

## 동작 불변 증명

- 정적 참조 재검색: 제거 심볼 호출 0건
- lint: 통과
- Vitest: 50 files / 360 tests 통과
- Next production build: 통과
- Firestore Rules emulator suite: 통과
- local HTTP smoke: 6개 경로 200
- `git diff --check`: 통과

## 보존한 항목

- `docs/modules/_archive/**`: 의도적으로 보존된 구조 이력이라 삭제하지 않음.
- 레거시 `role` 필드·Rules 폴백·`role + isActive` 인덱스: 운영 마이그레이션 증적 전 삭제 금지.
- README·CLAUDE의 과거 변경 이력: 삭제하지 않고 최신 운영 기준을 문서 상단에 분리.
- `node_modules`: 검증에 필요한 생성물이며 `.gitignore` 대상, Git 변경에 포함되지 않음.

## 감사관 재확인

회부된 세 항목만 재검했다. 참조 0건, 모든 회귀 게이트 통과로 정리 완료 판정한다.
