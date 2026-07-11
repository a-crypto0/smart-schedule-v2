# 전역 검증 원장 (validation-log)

> Append-only. 어느 프로젝트에서든 명령·에이전트가 **실제로** 검증/공백/버그/개선된 순간 **1줄**씩 추가한다. 수정·삭제 금지(역사). 사용법·규율: `knowledge/README.md`. (사람이 보는 위키 뷰·여러 PC 공유본은 CLAUDE.md의 금고 경로에 별도 존재 — 금고가 cross-PC 집계처)
> 판정: **실증**(처음 실제 작동·통과) · **공백**(절차 부재로 사람이 메움) · **버그**(절차가 유발/방치) · **개선**(보강 후보)
> 층: **명령**(s01~s14) · **에이전트**(agents/)

| 날짜 | 프로젝트 | 층 | 대상 | 판정 | 관찰 (1줄) | 근거 |
|---|---|---|---|---|---|---|
| 2026-07-01 | code-quality-loop | 명령 | s13 /킥오프 C모드 블라인드 반론 | 실증 | C모드 첫 실작동 — 독립 반론 2건이 가안의 측정대상 오류(위생≠기능)를 포착, 가안 반려·재설계로 이어짐 | projects/code-quality-loop/meetings/2026-07-01-kickoff.md |
| 2026-07-02 | nightreport | 명령 | s09 /모듈 도입 모드(A) | 실증 | 외부 프로젝트(비-vibecoding, ~150파일) 도입 분기 첫 실작동 — 3분기 판정→구성안→사용자 확인→17모듈+인덱스 생성. 기존 README 체계와 실코드 드리프트도 포착 | nightreport/docs/module-index.md |
| 2026-07-02 | nightreport | 명령 | s07 /코드리뷰 A모드 전체 조망 | 실증 | 명세 부재 프로젝트에서 증상 기반 감사 첫 실작동 — 모듈지도로 대상 좁혀 알파 반복 결함(교차 입력·입력 유실)의 원인 후보 7건 특정, "완치 판정 후 재발"이 데이터 미청소+회귀테스트 부재임을 적발 | nightreport/docs/code-review.md 2차 |
| 2026-07-02 | nightreport | 명령 | s05 /오류수정 감사회부 일괄수술 | 실증 | 감사 지적 7건(ER-006~012)을 재현 테스트 선행 작성 후 격리 수술 — 314 테스트 전부 통과, 모듈 버전 동기화까지 완료. GDrive 폴더 npm 정지 → 로컬 사본 검증 우회 | nightreport/docs/errors.md ER-006~012 |
| 2026-07-02 | nightreport | 공백 | s05/s06 실행 환경 | 공백 | 클라우드 드라이브 폴더에서 npm install·테스트가 불가한 환경 제약을 절차가 예상 못 함 — 로컬 사본 복사 검증을 사람이 즉석 설계. 스킬에 "실행 환경 사전 점검(드라이브/권한)" 단계 후보 | nightreport/docs/test-report.md 2차 비고 |
| 2026-07-02 | nightreport | 명령 | s07 /코드리뷰 보안 감사(A모드) | 실증 | 보안 관점 감사 첫 실작동 — "인가가 클라이언트에만 있고 firestore.rules는 isAuthenticated만 검사"라는 구조적 권한상승(V-1)·전역접근(V-2) 적발, 취약점/즉시보완/다음버전 3분류 산출. "내부용" 전제를 백엔드 공개 위협모델로 교정 | nightreport/docs/security-review.md |
| 2026-07-02 | nightreport | 명령 | s05 /오류수정 보안 수술 + 재감사 | 실증 | 보안 지적 즉시보완 4건(V-1·3·6·8) 수술 후 재감사까지 1사이클 완주 — 재현/정책 테스트로 자가가입 폐쇄·비밀번호 정책 검증(320통과), 규칙 변경은 에뮬레이터 부재로 "배포·Playground 검증 필요"로 정직하게 미결 표기. 잔여 V-2/백도어를 "감수 위험"으로 명시 | nightreport/docs/security-review.md 2차 |
| 2026-07-02 | nightreport | 공백 | s07 규칙 검증 수단 | 공백 | firestore.rules 변경을 세션 내 런타임 검증할 수단 부재(에뮬레이터·rules-unit-testing 미설치) — 정적 심사+Playground 케이스 제시로 우회. 스킬에 "규칙 변경 시 rules-unit-testing 게이트" 후보 | nightreport/docs/security-review.md 2차 필수조치3 |
| 2026-07-02 | nightreport | 실증 | s11 /배포 실서버 반영 | 실증 | Firebase 규칙·함수를 실운영(n-report-91deb) 배포 + Playground로 V-1·V-6 실작동 검증(코치 자기승격 거부·관리자 허용). 구글드라이브 npm 정지→로컬빌드+드라이브배포 우회 정립. 프론트 호스팅은 알파테스트 대기 | nightreport/docs/handover.md |
| 2026-07-02 | nightreport | 공백 | 인수인계 절차 | 공백 | 세션 경계에서 새 대화가 이어받도록 docs/handover.md 수기 작성 — 배포계정·환경함정·미결과제·재개절차 집약. 스킬에 "/인수인계" 또는 state.json 확장 후보 | nightreport/docs/handover.md |
| 2026-07-03 | brain | 명령 | /위키정리 신뢰 계기판(trust_gauge) 배선 | 실증 | P0 T1~T3 첫 실작동 — 검산이 원장 3중 불일치(83/85/92)·미집계 10행을 실검출해 결재 제안 생성, R022 selftest(시뮬 재계산) 통과, 5행 리포트(드리프트·무짝L3 12건·적체 34건·축별표본·북극성) 가동. 쓰기=HITL 결재 유지 | brain vibecoding/meetings/brain/2026-07-02-kickoff-trust-gauge.md |

> (공개 배포본: 관찰 데이터 제거 — 각자 환경에서 누적)
