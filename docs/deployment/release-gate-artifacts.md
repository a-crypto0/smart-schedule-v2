# 배포 검증 산출물

`npm run release:verify:preview` 또는 `npm run release:verify:production`은 실행마다
`artifacts/release-gates/<환경>-<시각>/`을 만들고 역할 데이터 품질 검사(`roles-data-quality.txt`),
일정 API 측정 결과(`schedule-api-measurement.txt` — `JSON_SUMMARY` 줄 포함), 최종 성공 결과(`<산출물 폴더>/result.json`)를
보존한다. 레거시 마이그레이션 dry-run은 게이트에서 뺐으므로 그 출력은 더 이상 남지 않는다 — 배포에 마이그레이션이
필요하면 runbook(`docs/deployment/firebase-vercel-release.md` "Release verification gate") 절차대로 따로 돌리고
그 출력을 승인 기록에 함께 남긴다.

이 폴더에는 운영 문서 ID가 포함될 수 있어 Git에는 커밋하지 않는다. CI에서는 해당 폴더를
보호된 빌드 산출물로 업로드하고, 운영 배포 승인 기록에 실행 폴더 또는 CI artifact 링크를 남긴다.

Firestore 브라우저 캐시는 **기본이 IndexedDB 영속**이고 로그아웃해도 지우지 않는다 — 읽기 예산
(50,000/일) 때문에 일부러 고른 기본값이다. 달력 대상자-월 캐시(IndexedDB)는 로그아웃 때 그 사람(uid)의 항목을 늘 지운다(A4-006).
공유 PC가 있는 배포는 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0`과 `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1`을
설정하고 다시 빌드·배포한다. 값의 의미와 한계는 `docs/deployment/firebase-vercel-release.md`의
"Environment Contract"를 본다.
