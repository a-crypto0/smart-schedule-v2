# 배포 검증 산출물

`npm run release:verify:preview` 또는 `npm run release:verify:production`은 실행마다
`artifacts/release-gates/<환경>-<시각>/`을 만들고 역할·레거시 데이터 마이그레이션 dry-run,
역할 데이터 품질 검사, 최종 성공 결과를 보존한다.

이 폴더에는 운영 문서 ID가 포함될 수 있어 Git에는 커밋하지 않는다. CI에서는 해당 폴더를
보호된 빌드 산출물로 업로드하고, 운영 배포 승인 기록에 실행 폴더 또는 CI artifact 링크를 남긴다.

공유 PC에서는 Firestore 캐시가 기본적으로 메모리에만 유지된다. 개인 전용 기기에서 영속 캐시가
필요한 배포만 `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=1`을 설정한다.
