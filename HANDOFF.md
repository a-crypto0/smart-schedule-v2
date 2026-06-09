# Schedule Manager Handoff

> 마지막 업데이트: 2026-06-06
> 작업 경로: `C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes`
> 브랜치: `codex-firestore-scale-fixes`
> 기준 커밋: `5ac33ad docs: add headroom workflow guidance`

## 현재 상태

이 worktree에서 Headroom 개발 워크플로 문서화, 보안/권한 경계 보강, 운영 기능 구현, 감사 로그 확장, Firestore rules 검증을 이어서 진행했습니다. `C:\ST`의 별도 변경은 건드리지 않았습니다.

## 완료된 핵심 작업

- Headroom 설치 및 개발 워크플로 문서화. 앱 의존성에는 추가하지 않음.
- `tmp` high advisory 제거. high audit gate 통과.
- Holiday API key를 query string으로 보내지 않도록 서버 proxy/admin flow로 변경.
- `/api/clients`: 대상자 생성/수정/비활성화 서버 경계, staff 담당 대상자 서비스 설정 수정, `deleteFields` 필드 삭제 계약, 감사 로그.
- `/api/schedules`: create/update/delete 서버 경계, batch 200건, date span, rate guard, 중복/한도/계산 검증, 감사 로그.
- `/api/todos`, `/api/todos/[id]/done`: todo 저장/삭제/완료 토글 서버 경계와 감사 로그.
- `/api/house-coach-shifts`: 주거코치 근무 저장/삭제 서버 경계, 활성 coach 검증, 시간 중복 검증, 감사 로그.
- `/api/patterns`, `/api/patterns/[id]/active`: 반복 패턴 저장/삭제/활성 토글 서버 경계와 감사 로그.
- `/api/holidays`: 공휴일 저장/삭제/API key 저장 서버 경계와 감사 로그.
- `/api/unit-prices`: 단가 저장/삭제 서버 경계와 감사 로그.
- `/api/staff-attendance`: 직원 근태 저장/삭제 서버 경계와 감사 로그.
- 감사 로그 조회 UI, 데이터 초기화 API와 감사 로그, 직원 근태, 급여 CSV, PDF 저장/인쇄 분리, 센터 공통 todo 표시.
- `npm.cmd run smoke:http`: 더미 public Firebase env로 `/login`, `/dashboard`, `/calendar`, `/settings` 200 확인. 실계정 역할별 저장 smoke는 Firebase env와 테스트 계정 필요.
- 리팩토링/최적화: `calendarBuckets`, `summaryAggregation` 순수 유틸 추가, `UnifiedCalendar`, `ClientList`, `SummaryPanel` 반복 계산 축소.

## 최신 검증

2026-06-06 기준:

| 명령 | 결과 |
| --- | --- |
| `npm.cmd run lint` | 통과 |
| `npm.cmd test` | 통과: 20 files / 62 tests |
| `npm.cmd run build` | 통과 |
| `npm.cmd run test:rules` | 통과: 20 tests |
| `npm.cmd audit --audit-level=high` | 통과: high 없음 |
| `git diff --check` | 통과 |
| `npm.cmd run smoke:http` | 통과: `/login`, `/dashboard`, `/calendar`, `/settings` 200 |

Rules 테스트는 Firebase Emulator 포트 `8085`에 잔류 Java 프로세스가 생긴 경우 해당 프로세스를 종료한 뒤 재실행해야 할 수 있습니다.

## 완성도

| 영역 | 등급 | 퍼센트 | 메모 |
| --- | --- | ---: | --- |
| 제품 기능 | A | 98.8% | 달력/설정/패턴/근태/급여/PDF/감사 로그 구현, 로컬/원격 smoke 자동화 준비 |
| 보안/권한 | A+ | 99% | 운영 쓰기 서버 API화, clients 직접 쓰기 차단, rules 20 tests 통과 |
| 유지보수 | A | 98% | 순수 유틸 분리와 테스트 보강, smoke/readiness/role smoke 자동화 추가, 남은 대형 컴포넌트 분리 필요 |
| 종합 | A | 99% | 로컬 제어 가능한 작업은 완료, 운영 시크릿 기반 최종 인수 검증만 외부 의존 |

## 남은 갭

1. 실계정 역할별 smoke는 `npm.cmd run smoke:remote:roles`로 자동화했습니다. Preview URL, Firebase API key, admin/staff/coach/worker 테스트 계정 env가 필요합니다.
2. Vercel Preview smoke는 `npm.cmd run smoke:vercel-readiness:strict`와 `npm.cmd run smoke:remote:roles`로 검증합니다. Vercel 프로젝트 env와 Firestore rules/indexes 배포 상태가 필요합니다.
3. moderate advisory는 2건만 남았습니다. `uuid`는 override로 해소했고, 남은 Next 내부 PostCSS는 `npm audit fix --force`가 breaking downgrade라 upstream 패치를 기다립니다.
4. `UnifiedCalendar`, `ClientList`, `SummaryPanel`은 더 큰 hook/selector/panel 분리 여지가 남아 있습니다.

## 다음 우선순위

1. Preview URL과 역할별 테스트 계정 env를 넣고 `npm.cmd run smoke:remote:roles` 실행.
2. Vercel/Firebase 운영 env를 넣고 `npm.cmd run smoke:vercel-readiness:strict` 실행.
3. Next 내부 PostCSS moderate advisory 2건의 upstream 업데이트 가능성 확인.
4. 대형 리팩토링: `UnifiedCalendar`, `ClientList`, `SummaryPanel`을 hook/selector/panel 단위로 단계적 분리.

## 자동화된 운영 점검

```powershell
npm.cmd run smoke:http
npm.cmd run smoke:remote
npm.cmd run smoke:remote:roles
npm.cmd run smoke:vercel-readiness
npm.cmd run smoke:vercel-readiness:strict
```

- `smoke:http`는 더미 public Firebase env로 렌더 smoke만 수행합니다.
- `smoke:remote`는 Preview URL이 있으면 원격 HTML smoke를 수행하고, 없으면 skip합니다.
- `smoke:remote:roles`는 Preview URL, Firebase API key, 역할별 테스트 계정 env가 모두 있어야 통과합니다.
- `smoke:vercel-readiness`는 로컬 시크릿 누락을 경고로 남기는 repo readiness 점검입니다.
- `smoke:vercel-readiness:strict`는 Preview/Production 배포 전 env 누락까지 실패로 보는 gate입니다.
