# 코드리뷰보고

> **기록(2026-07-16) — 고치지 않는다.** 지금 상태는 `CLAUDE.md`, 그 뒤 변경은 `docs/changelog.md`다.

일시: 2026-07-15  
범위: 전체  
감사 회차: C 모드 독립 감사 + 원본 코드 교차검증  
기준: `master` / `5e6745b`

## 개선 적용 결과

2026-07-15 후속 작업에서 아래 P0 6건과 P1 7건을 구현했다. 전체 검증은 lint, 55 files / 380 tests,
production build, Rules emulator, 일정 API integration, HTTP smoke, diff check를 통과했다.

- P0: 연말 연도 귀속, 자부담 월경계, 휴일 휴게, overnight 불변식, 주거코치 양쪽 월 캐시, 원자적 소스 버전 완료
- P1: 계정 보상·정합성 점검, 초기화 잠금·재개·실패 감사, 주 52시간 서버 제한, 캐시 TTL, 토큰 401,
  release gate 산출물, 공유 PC 메모리 캐시 기본값 완료
- P2: 공통 본문/문자열 상한, 계정 검증 통합, 직원·연도 근태 구독, 현재 모듈 명세 복원 완료
- 운영 데이터 전제: 레거시 `role` 폴백·인덱스 제거는 release gate에서 문제 0건 확인 후 별도 수행

후속 완성도: 설계 90, 구조 91, 기능 90, 보안 89, 데이터 관리 91, 최적화 87, 테스트 92, 문서·운영 88,
종합 90(A-). 아래 내용은 기준 커밋 감사 당시 발견 기록으로 보존한다.

## 한눈에 보기

- **명세 일치율: 90% (통과, 잠정)** — 정식 `requirements.md`가 없어 README·CLAUDE·module-index·구동흐름도를 기준으로 산정했다.
- 구조 감사: 레이어 분리는 양호하나 재무 계산·캐시 무효화 경계에서 중복 규칙과 정합성 구멍이 확인됐다.
- 확정 Critical: 0건
- 확정 Important: 11건
- 운영·브라우저 확인 필요: 2건
- Minor/품질·비용: 8건
- 기준점 판정: **P0 수정 전 배포 보류 권고** → 현재 P0 해소 및 검증 완료

## 카테고리별 완성도

| 영역 | 점수 | 판단 |
| --- | ---: | --- |
| 설계·아키텍처 | 80 | domain/service/API 경계는 명확하나 계산 규칙이 보고서·한도 경계에서 다시 구현됨 |
| 모듈 구조 | 82 | 순수 도메인과 서버 경계가 잘 분리됨. 대형 화면·상세 모듈 명세 부재가 감점 |
| 기능 완성도 | 72 | 기능 폭은 넓지만 연말·월경계·휴게·52시간 경계 결함이 핵심 업무 결과를 바꿀 수 있음 |
| 보안 | 78 | 브라우저 직접 쓰기 차단과 서버 역할 검증은 강함. 토큰 오류·영속 캐시·교차 저장소 보상 미완성 |
| 데이터 관리 | 67 | 일정 트랜잭션은 강하지만 보고서 캐시, 데이터 초기화, Auth/Firestore 정합성이 취약 |
| 최적화 | 74 | 동적 import와 서버 캐시는 효과적이나 전체 연도 조회·무기한 구독·캐시 무효화 위험이 남음 |
| 테스트 | 76 | 360개 단위 테스트와 Rules·build·smoke가 통과했으나 장애·연말·월경계 회귀가 빠짐 |
| 문서·운영 | 68 | 운영 문서가 풍부하지만 최신 기준과 역사 기록이 섞였고 정식 요구원장이 없음 |

## 강점

- 운영 컬렉션의 브라우저 직접 쓰기를 차단하고 서버 API를 단일 쓰기 경계로 사용한다.
- 활성 사용자와 다중 역할을 서버에서 재검증하며 staff의 기존·신규 대상자 담당 권한을 모두 확인한다.
- 일정과 주거코치 쓰기에 날짜 락을 사용해 교차 컬렉션 겸직 충돌을 직렬화한다.
- 공개 가입과 최초 설정에는 Auth 생성 뒤 Firestore 실패 시 보상 삭제가 구현돼 있다.
- 도메인 순수 함수에 360개 단위 테스트가 있고 lint·build·Rules·로컬 HTTP smoke가 자동화돼 있다.

## P0 — 배포 차단

1. **연말 돌봄코치 한도 귀속 오류**  
   `src/domain/client/carryover.ts:83`, `src/app/api/schedules/route.ts:157`  
   12월 31일 야간 근무의 1월 1일 부분이 다음 연도 한도에서 누락되고, 서버는 시작 연도 전체 시간을 합산한다.
2. **자부담 월경계 가산 캡 부분집합 계산**  
   `src/lib/reportCache.ts:182`, `src/domain/payroll/selfPay.ts:101`  
   보고서가 조회 월 시작일 문서만 읽어 전날 야간·익일 형제 근무의 4시간 공유 캡을 정확히 배분하지 못한다.
3. **급여 휴일가산에 무급 휴게 포함**  
   `src/domain/payroll/payroll.ts:128`  
   휴일가산이 `rawMinutes`를 사용해 정규 일정 계산의 실근로 기준과 다르다.
4. **야간 종료 플래그·시각 방향 불일치 허용**  
   `src/domain/schedule/scheduleValidation.ts:31`, `src/app/api/patterns/route.ts:45`, `src/domain/coach/houseCoachValidation.ts:89`, `src/app/api/house-coach-config/route.ts:37`  
   `08:00–17:00 + overnight` 같은 입력이 33시간 근무로 계산될 수 있다.
5. **주거코치 월 이동 시 이전 월 캐시 미무효화**  
   `src/app/api/house-coach-shifts/route.ts:171`  
   수정 전 날짜가 아닌 새 날짜만 캐시 버전에 반영된다.
6. **보고서 버전 증가 실패가 본 쓰기와 비원자적**  
   `src/lib/reportCache.ts:45`  
   본 변경 후 best-effort 버전 증가가 실패하면 오래된 재무 보고서가 유효 캐시로 남을 수 있다.

## P1 — 다음 릴리스

1. 과거 일정 `sessionStorage` 캐시에 버전·TTL·쓰기 후 무효화가 없다 (`src/components/calendar/useCalendarData.ts:135`).
2. 관리자 계정 작업에서 Firebase Auth와 Firestore 사이 보상 트랜잭션이 없다 (`src/app/api/admin/accounts/route.ts:27` 등).
3. 데이터 초기화가 부분 성공·무감사·동시 쓰기 상태로 끝날 수 있다 (`src/app/api/admin/data-reset/route.ts:22`).
4. 주거코치 주 52시간 한도가 자동배정 미리보기에만 있고 서버 하드가드가 없다 (`src/domain/coach/coachAutoRoster.ts:7`).
5. 만료·변조 토큰이 401 대신 500과 SDK 오류문으로 노출될 수 있다 (`src/lib/firebase-admin.ts:45`).
6. `roles` 마이그레이션 전 Rules 배포 시 레거시 사용자 디렉터리 조회가 깨질 수 있다 (`firestore.rules`, 운영 데이터 확인 필요).
7. 공유 PC의 Firestore 영속 캐시에 개인정보가 남는지 브라우저 위협모델 검증이 필요하다 (`src/lib/firebase.ts:49`).

## P2 — 품질·비용

- 대상자 생성 payload에서 `splitBonusAtMidnight`가 누락된다.
- 일정 메모·패턴 메모·Todo·공휴일명 등 자유문자열 최대 길이 제한이 없다.
- 관리자/최초 설정 계정 입력 검증이 공개 가입보다 약하다.
- 연간 한도 미리보기가 센터 전체 1년 일정을 반복 조회한다.
- 선택 직원 근태 구독이 전 연도 데이터를 무기한 읽는다.
- 공개 가입 레이트리밋 문서 TTL과 프록시 IP 신뢰를 운영에서 확인해야 한다.
- 사용자 문서가 없는 Auth 계정 전환 시 이전 React 사용자 상태가 잠시 남을 가능성이 있다.
- README·CLAUDE·module-index의 최신 기준과 역사 기록을 계속 분리해야 한다.

## 정리담당 회부

- 미사용 `subscribeStaffAttendanceByYear` 제거.
- 실제 인쇄 경로에서 사용하지 않는 `getCalendarPdfFileName`과 전용 테스트 제거.
- 모든 클라이언트 쓰기 차단 후 호출되지 않는 Firestore Rules 스키마 검증 함수군 제거.

## 판정

기준점에서 회부한 P0 6건은 모두 수정됐고 회귀·통합 검증을 통과했다. 운영 배포는 역할별 원격 smoke와
마이그레이션 dry-run 산출물 승인을 남긴 뒤 진행한다.
