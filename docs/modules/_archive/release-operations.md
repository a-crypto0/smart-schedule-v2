# release-operations

> **기록(2026-07-16) — 고치지 않는다.** 지금 기능 설명은 `docs/modules/`다.

- Version: 1.0.0
- Layer: scripts/docs
- Status: 구현완료

## Responsibility

Preview/Production 배포 전에 같은 검증 명령을 반복 실행하고, 실패한 게이트를 배포 차단 신호로 만든다.

## Owned Files

- `scripts/release-verify.js`
- `package.json`
- `docs/deployment/firebase-vercel-release.md`

## Interfaces

- 입력: `--target=preview|production`, 선택 `--year`, `--month`
- 출력: 각 gate의 표준 출력과 최종 성공/실패 exit code

## Change Log

- 1.0.0: Preview/Production 통합 release gate와 릴리스 문서 증거 기록 절차 구현.
