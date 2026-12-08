# Schedule Manager

사회복지 센터(장애인 활동지원·요양·주거코치)의 근무표 관리 앱입니다. 대상자별 지원인력 근무, 바우처 사용 시간,
주거코치 근무, 반복 패턴, 공휴일, 장기요양 단가, 직원 근태와 급여 기초 자료를 다룹니다.
주 사용자는 고령 지원인력과 엑셀에 익숙한 사회복지사이고, 사용법은 앱 안의 사용 설명서(`/help`)에 있습니다.

Next.js(App Router) · React · TypeScript · Firebase Auth와 Cloud Firestore · Vercel 배포.

## 실행

```bash
npm install
npm run dev          # 개발 서버 — Firebase 공개 설정은 .env.example을 보고 .env.local에
npm run lint
npx tsc --noEmit
npm test             # 에뮬레이터 없이 도는 테스트
npm run build
```

Firestore 규칙·서버 통합·브라우저(Playwright) 테스트는 Firebase 에뮬레이터가 필요하고, 에뮬레이터는 Java가 필요합니다.
명령 전체와 CI가 도는 것은 `CLAUDE.md` '실행과 검증'에 있습니다.

## 문서

| 알고 싶은 것 | 문서 |
| --- | --- |
| 지금 상태 요약 — 구조·규칙·주의점 | `CLAUDE.md` |
| 모듈 지도 | `docs/module-index.md` |
| 데이터 흐름 | `docs/구동흐름도.md` |
| 설계(데이터 사전·권한·상태·코드표·계산식·화면) | `docs/설계-체계/00-계획.md` |
| 배포 | `docs/deployment/firebase-vercel-release.md` |
| 운영 절차와 운영자 확인 | `docs/development/operations-scenarios.md` · `docs/운영-점검표.md` |
| 변경 이력 | `docs/changelog.md` |
| 어느 문서가 지금 상태이고 어느 것이 기록인가 | `docs/설계-체계/09-문서-거버넌스.md` '문서 지도' |
