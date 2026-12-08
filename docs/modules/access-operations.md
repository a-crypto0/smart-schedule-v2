# 계정·운영 도메인 명세

- 버전: 1.1.1
- 코드: `src/domain/access`, `src/domain/admin`, `src/server/firebase/admin.ts`(Admin SDK·점검 표시), `src/app/api/admin`
- 소유 데이터: Firebase Auth, `users`, `auditLogs`, `systemOperations/data-reset`

ID 토큰 검증 실패는 `invalid-token` 401로 정규화하며 SDK 상세 오류를 응답에 노출하지 않는다. 사용 중지된 Auth 계정
(민감 경로의 `checkRevoked`가 알아챈다)은 사용자 문서 비활성과 같은 `active-user-required` 403이다. 화면은 이 둘(과 웹 SDK의
토큰 갱신 거부)을 끝난 세션으로 보고 안내 한 번 뒤 로그아웃해 `/login?session=expired|inactive`로 보낸다. 401은 서버 쪽 실패
(공개키·사용자 조회)에도 나므로 브라우저가 토큰을 새로 받아 거부될 때만 끝난 세션으로 본다 — 판정표는
`domain/access/sessionEnd.ts`, 흐름은 `docs/구동흐름도.md` §10(사용자 결정 2026-11-18). 계정 생성,
이름·활성 상태 변경, 승인·거절, 비밀번호 초기화는 Auth와 Firestore 중 두 번째 저장이 실패하면 첫 변경을
보상한다. 보상 실패는 `account-consistency-repair-required`로 표시하고 `GET /api/admin/accounts`에서 두
저장소의 누락·활성·이름 불일치를 점검할 수 있다.

데이터 초기화는 유지보수 잠금, 컬렉션 단계, 삭제 건수, 실패 감사 로그를 저장한다. 잠금 표시가 `running`이고 10분 안에
갱신됐을 때만 인증 API를 503으로 막는다(`isDataResetLockActive` — 멈춘 `running`은 점검이 아니다, 설계 D4-03). 관리 › 데이터가
상태(진행 중·멈춤·실패)를 보이고, 같은 요청이 마지막 컬렉션부터 '이어서 초기화'한다.

화면의 담당 판정은 `domain/access/permissions.ts` 한 곳이다 — 근무·할 일을 새로 넣을 대상자 `getAssignableClients`
(admin 전체 · staff는 담당 — 서버 `requireScheduleEditor`와 같다), 대상자에 배정할 인력 `getAssignableWorkers`(담당 목록이
없는 옛 문서는 아무도 없음 — 서버 `invalid-assignment`와 같다), 볼 수 있는 근무 `filterSchedulesForUser`(달력·시나리오 복제),
역할을 보지 않는 '내 담당' `getClientsAssignedTo`. 조회 범위 축 `getAssignedClients`는 주거코치 겸직·지원인력에서 값이 달라
따로 둔다(`assignmentFilters.test.ts`가 역할 × 겸직 기대값을 고정한다).

관리 › 지원인력·계정 화면(`features/settings/components/AccountList.tsx`)은 구역을 엮기만 한다 — 상태·동작은
`account/useAccountManagement.ts`, 구역은 `account/` 아래 새 계정 폼·검색과 역할 필터·가입 승인 대기·목록 한 행·비밀번호 재설정 창·
계정 수정 창(2026-11 3-3, 동작 불변).

주요 회귀 테스트: `signup.test.ts`, `roles.test.ts`, `sessionEnd.test.ts`, `assignmentFilters.test.ts`, `accountConsistency.test.ts`, `dataReset.test.ts`,
`auditLog.test.ts`, `features/settings/components/AccountList.behaviour.test.tsx`(계정 화면을 나누기 전에 고정한 요약·추가 폼·역할 필터·
승인 대기·수정 창·비밀번호 재설정 창), Firestore Rules emulator suite.
