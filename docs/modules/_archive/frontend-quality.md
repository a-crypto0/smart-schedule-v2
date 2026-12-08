# frontend-quality

> **기록(2026-07-16) — 고치지 않는다.** 지금 기능 설명은 `docs/modules/`다.

- Version: 1.0.0
- Layer: frontend/test
- Status: 구현완료

## Responsibility

운영 핵심 화면이 모바일/태블릿/데스크톱에서 로드되고, 중대 콘솔 오류와 큰 가로 overflow 없이 표시되는지 검증한다.

## Owned Files

- `playwright.config.js`
- `playwright.remote.config.js`
- `scripts/run-playwright.js`
- `tests/e2e/*`

## Interfaces

- Local: `npm run test:e2e:local`
- Remote: `SMOKE_BASE_URL` 또는 `VERCEL_PREVIEW_URL` 지정 후 `npm run test:e2e:remote`
- Accessibility: remote URL 지정 후 `npm run test:a11y`

## Change Log

- 1.0.0: 핵심 화면 Playwright smoke와 remote axe 접근성 gate 구현.
