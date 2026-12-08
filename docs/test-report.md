# 테스트보고

> **기록(2026-11-03) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`, 그 뒤 변경은 `docs/changelog.md`다.

일시: 2026-07-16  
범위: 감사 후 P0·P1·P2 개선 + 기능 모듈/프론트엔드 재구조화

## 결과 요약

| 게이트 | 결과 | 비고 |
| --- | --- | --- |
| `npm.cmd run lint` | 통과 | warning 0 |
| `npm.cmd test` | 통과 | 58 files / 390 tests |
| `npm.cmd run build` | 통과 | Next.js 15.5.20 production build, 21 static pages |
| `npx.cmd tsc --noEmit` | 통과 | 앱과 테스트 fixture 전체 정적 타입 검사 |
| `npm.cmd run test:rules` | 통과 | Firestore emulator 25 tests |
| `npm.cmd run test:integration` | 통과 | 일정 API 트랜잭션 7 tests |
| `npm.cmd run smoke:http` | 통과 | login, signup, dashboard, calendar, settings, manifest 모두 200 |
| `npm.cmd run test:e2e:emulator` | 통과 | 실제 Auth/Firestore emulator + Chrome, 로그인·앱 셸·달력·설정·근무 CRUD 5개 |
| `git diff --check` | 통과 | 공백 오류 없음 |
| `npm.cmd audit --audit-level=high` | 재실행 제한 | 외부 npm registry로 의존성 메타데이터 전송 승인이 없어 차단. 의존성/lockfile은 감사 기준점 이후 변경 없음 |

기준점 감사에서는 high/critical 0, moderate 6이었다. 이번 작업은 `package.json`과 lockfile을 변경하지 않았다.

## 추가된 핵심 회귀선

- 12월 31일 야간 돌봄코치 근무의 양 연도 분할 귀속
- 자부담 월경계 형제 근무 가산 배분
- 휴일근로 휴게 안분
- overnight 시각 방향 불변식
- 주거코치 주 52시간 서버 하드가드
- 과거 일정 캐시 TTL·손상/레거시 무효화
- 계정 Auth/Firestore 정합성 탐지·보상 실패 상태
- 데이터 초기화 잠금 만료·재개 상태
- API UTF-8 실제 바이트 본문 상한과 자유문자열 상한
- 역할별 앱 셸·데스크톱 사이드바와 대시보드 운영 요약 렌더
- 달력 보기 스위치·보조 작업 메뉴와 설정 지연 패널 레지스트리
- 표준 API 오류 응답의 도메인 메시지 보존·임의 thrown 값 비노출
- app/API 어댑터, domain 순수성, 공용 컴포넌트, feature I/O·교차 import 경계 7개
- 다음 근무 선택 로직의 순수 domain 승격과 진행 중·익일·종료 근무 회귀

## 운영 환경에서 남은 검증

- Preview/Production 역할별 smoke와 접근성 E2E
- 운영 Admin credential을 사용한 마이그레이션 dry-run 및 `check:roles`
- 계정 보상·데이터 초기화의 실제 장애 주입 훈련
- 공유 PC 데이터 잔존 점검 — 기본은 IndexedDB 영속 캐시(로그아웃해도 남음)이므로, 공유 PC 배포 설정
  (`NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0` + `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`)에서 로그아웃 후
  IndexedDB에 근무 데이터가 남지 않는지 확인. sessionStorage의 이월 요약(`historical-…`)은 두 변수가 다루지 않아
  로그아웃 뒤에도 그 탭에 남으므로, 남은 항목과 브라우저를 닫으면 사라지는지도 함께 확인
