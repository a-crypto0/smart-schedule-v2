# 계정·운영 도메인 명세

- 버전: 1.1.0
- 코드: `src/domain/access`, `src/domain/admin`, `src/lib/firebase-admin.ts`, `src/app/api/admin`
- 소유 데이터: Firebase Auth, `users`, `auditLogs`, `systemOperations/data-reset`

ID 토큰 검증 실패는 `invalid-token` 401로 정규화하며 SDK 상세 오류를 응답에 노출하지 않는다. 계정 생성,
이름·활성 상태 변경, 승인·거절, 비밀번호 초기화는 Auth와 Firestore 중 두 번째 저장이 실패하면 첫 변경을
보상한다. 보상 실패는 `account-consistency-repair-required`로 표시하고 `GET /api/admin/accounts`에서 두
저장소의 누락·활성·이름 불일치를 점검할 수 있다.

데이터 초기화는 유지보수 잠금, 컬렉션 단계, 삭제 건수, 실패 감사 로그를 저장한다. 중단되면 마지막
컬렉션부터 다시 실행하며 10분 이상 갱신되지 않은 실행 잠금은 재개할 수 있다.

주요 회귀 테스트: `signup.test.ts`, `roles.test.ts`, `accountConsistency.test.ts`, `dataReset.test.ts`,
`auditLog.test.ts`, Firestore Rules emulator suite.
