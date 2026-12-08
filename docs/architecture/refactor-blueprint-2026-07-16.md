# 재구조화 설계 — 2026-07-16

> **기록(2026-07-16) — 고치지 않는다.** 지금 구조는 `docs/module-index.md`와 `CLAUDE.md` '코드 구조'다.

## 목표

라우트 파일은 URL과 경계만 처리하고, 화면 상태와 유스케이스는 `features`, 순수 업무 규칙은
`domain`, 외부 I/O는 `services`, 관리자 SDK와 HTTP 경계는 `server`로 분리한다. 기능과 데이터
형식은 유지하면서 화면 구조·내비게이션·정보 계층을 전면 재편한다.

## 목표 디렉터리

```text
src/
  app/                    # 라우트, layout, error/loading 경계만
  features/
    access/               # 로그인, 가입, 초기 설정, 비밀번호 변경, 약관 화면
    app-shell/            # 인증 셸, 내비게이션, 사용자 메뉴
    dashboard/            # 대시보드 조회 모델과 섹션
    calendar/             # 달력 오케스트레이션, 명령, 필터/뷰
    coach/                # 달력·설정에서 공유하는 주거코치 유스케이스 UI
    settings/             # 설정 내비게이션과 패널 레지스트리
  components/
    ui/                   # 앱에 무관한 UI primitive
    layout/               # 하위 호환 공용 layout primitive
  domain/                 # Firebase/React 없는 순수 규칙
  services/               # 브라우저 Firebase/API 접근
  server/                 # 인증, Route Handler 공통 경계, 캐시
  types/                  # 공유 계약
```

## 의존 방향

```text
app → features → components/ui
               → services → Firebase client / HTTP
               → domain
app/api → server → domain → Firebase Admin
```

- `domain`은 React, Next.js, Firebase를 import하지 않는다.
- `features`끼리 내부 파일을 참조하지 않고 공개 진입점이나 domain helper를 사용한다.
- `app`에는 대규모 상태, SVG 집합, Firestore 구독을 두지 않는다.
- Route Handler의 인증·JSON·오류 응답은 공통 server helper에 위임한다.

## 화면 재설계

- 데스크톱: 상단 메뉴 대신 고정 사이드바와 넓은 작업 캔버스. 현재 위치·설명·주요 동작을 한 계층으로 정리.
- 모바일: 간결한 상단 앱 바와 기존 하단 탭을 유지하고 safe-area를 보장.
- 대시보드: 인사말 중심 화면에서 `오늘의 운영 상태 → 다음 행동 → 일정/대상자` 순서로 재배치.
- 달력: 월 이동·뷰·추가를 1차 명령, 일괄 작업을 2차 명령, 필터를 별도 밴드로 분리.
- 설정: 라우트는 패널 레지스트리만 소비하고 권한·탭·내비게이션은 feature workspace가 담당.

## 마이그레이션 원칙

1. 공개 URL, Firestore 문서, API 계약은 변경하지 않는다.
2. 기존 테스트를 이동 후 회귀 기준으로 사용한다.
3. 대형 파일은 데이터 훅 → 표시 컴포넌트 → 명령 컴포넌트 순서로 분리한다.
4. 각 단계에서 lint, 타입 검사, 관련 테스트를 통과시킨다.

## 구현 완료 상태

- `app`의 주 화면·공개 접근 페이지는 feature 진입점만 연결하는 얇은 어댑터로 전환했다.
- 23개 `app/api/**/route.ts`는 런타임과 HTTP 메서드만 공개하고 구현은 `server/routes`로 이동했다.
- Firebase Admin, JSON 본문, 오류 응답, 레이트리밋, 보고서 캐시는 `server` 경계로 통합했다.
- 달력은 데이터 훅·명령 바·필터 바·뷰·요약·일괄 패널로, 계정·대상자 편집과 근무 모달은 상태/명령과 표시 계층으로 분리했다.
- 기능 전용 컴포넌트는 `features`로 이동하고 `components`는 `layout`, `ui`만 남겼다.
- 공개 URL, API 메서드, Firestore 계약은 유지했으며 아키텍처 경계 테스트가 역행 import를 차단한다.
