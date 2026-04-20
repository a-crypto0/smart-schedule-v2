# 근무표 관리 시스템 (Schedule Manager) — 세션 인계 문서

> 마지막 업데이트: 2026-04-20  
> 프로젝트 경로: `C:\ST`  
> 참조 코드베이스: `E:\1. 코딩\근무표\smart-schedule`

---

## ✅ 현재 완성 상태

### 구현 완료 (10 커밋)

| 커밋 | 내용 |
|------|------|
| `60411ea` | Firestore 복합 인덱스 설정 (`firestore.indexes.json`) |
| `0b957cd` | 달력/설정/셋업 페이지 + 설정 컴포넌트 |
| `4d73212` | UnifiedCalendar 성능 최적화 (useMemo/useCallback) |
| `0e5ab42` | UnifiedCalendar (실시간 구독 + 필터 + 모달 통합) |
| `aac5a23` | ScheduleModal / TodoModal / HouseCoachModal |
| `c579b6b` | 달력 카드 3종 + DateActionMenu + CalendarCell |
| `9c8ff76` | UI 기반 컴포넌트 + 로그인 + 앱 레이아웃 |
| `07e00c8` | 서비스 레이어 + 중복감지 유틸 |
| `eba2b91` | Firebase 초기화 + Auth Context |
| `a3051eb` | TypeScript 타입 + 상수 정의 |

### 완성된 파일 구조

```
C:\ST\src\
├── app/
│   ├── layout.tsx              ← AuthProvider + Toaster 루트 레이아웃
│   ├── page.tsx                ← / → /calendar 리다이렉트
│   ├── globals.css
│   ├── login/page.tsx          ← ID/PW 로그인 (/setup 링크 포함)
│   ├── setup/page.tsx          ← 최초 관리자 계정 생성 (미인증 접근 가능)
│   └── (main)/
│       ├── layout.tsx          ← 인증 가드 + 상단 네비게이션
│       ├── calendar/page.tsx   ← 메인 달력 뷰
│       └── settings/page.tsx   ← 관리자 전용 설정 페이지
├── components/
│   ├── ui/
│   │   ├── Button.tsx          ← variant: primary/secondary/danger/ghost
│   │   └── Modal.tsx           ← 모바일 하단시트 / 데스크톱 센터 모달
│   ├── calendar/
│   │   ├── UnifiedCalendar.tsx ← 달력 메인 (42칸 그리드, 3레이어, 필터)
│   │   ├── CalendarCell.tsx    ← 날짜 셀 렌더링
│   │   ├── DateActionMenu.tsx  ← 날짜 클릭 시 팝업 메뉴
│   │   └── cards/
│   │       ├── ScheduleCard.tsx    ← 근무 카드 (서비스색+약어+시간)
│   │       ├── TodoCard.tsx        ← 일정 카드 (체크박스+완료처리)
│   │       └── HouseCoachCard.tsx  ← 주거코치 카드 (🌙+익일표시)
│   ├── modals/
│   │   ├── ScheduleModal.tsx   ← 근무 CRUD + 중복 감지
│   │   ├── TodoModal.tsx       ← 일정 CRUD
│   │   └── HouseCoachModal.tsx ← 주거코치 근무 CRUD
│   └── settings/
│       ├── ClientList.tsx      ← 대상자 추가/비활성화
│       ├── AccountList.tsx     ← 계정 생성 + 활성/비활성 토글
│       └── DataResetPanel.tsx  ← 전체 데이터 초기화 (이중 확인)
├── services/
│   ├── settings.service.ts     ← 클라이언트/유저 CRUD, createAccount, toggleUserActive
│   ├── schedule.service.ts     ← 근무 CRUD + 월별 구독
│   ├── todo.service.ts         ← 일정 CRUD + 월별 구독 + toggleTodoDone
│   └── house-coach.service.ts  ← 주거코치 근무 CRUD + 월별 구독
├── lib/
│   ├── firebase.ts             ← Firebase 싱글턴 (auth, db)
│   └── auth-context.tsx        ← AuthProvider, useAuth(), isAdmin()
├── types/index.ts              ← 전체 TypeScript 타입 정의
├── constants/index.ts          ← 서비스명/약어/색상/역할/컬렉션명
└── utils/
    └── overlap.ts              ← 근무 중복 감지 순수 함수
```

---

## 🔧 Firebase 설정 현황

- **Auth**: 이메일/비밀번호 로그인 활성화 완료
- **가상 이메일 패턴**: `loginId@center.local` (실제 이메일 불필요)
- **Firestore 보안 규칙** (Firebase Console에 적용 완료):
  ```
  /users/{uid}           → read: true, create: true, update: 인증 필요
  /clients/{id}          → read/write: 인증 필요
  /schedules/{id}        → read/write: 인증 필요
  /todos/{id}            → read/write: 인증 필요
  /houseCoachShifts/{id} → read/write: 인증 필요
  ```
- **Firestore 인덱스**: `firestore.indexes.json` 작성 완료  
  → Firebase Console 또는 `firebase deploy --only firestore:indexes` 로 배포 필요
- **GitHub 리모트**: 미연결 (로컬 git만 존재)

---

## 🚀 첫 실행 방법

```bash
cd C:\ST
npm run dev
# → http://localhost:3000/setup 에서 최초 관리자 계정 생성
# → 이후 /login 에서 로그인
```

---

## 📋 다음 구현 단계 (Phase 2)

### 🔴 우선순위 HIGH

#### A. 계정 생성 시 세션 전환 버그 수정
- **현상**: 관리자가 `설정 > 계정 관리`에서 새 계정을 추가하면, Firebase Auth가 새 계정으로 자동 로그인되어 관리자 세션이 끊김
- **원인**: `createUserWithEmailAndPassword`는 항상 새 계정으로 자동 로그인됨
- **해결책**: `AccountList.tsx`에서 계정 생성 후 기존 관리자로 재로그인하거나, 별도 Firebase App 인스턴스(`initializeApp(config, "secondary")`) 사용

```typescript
// 해결 방법: 보조 Firebase 앱 인스턴스 사용
import { initializeApp } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword } from "firebase/auth";

const secondaryApp = initializeApp(firebaseConfig, "secondary");
const secondaryAuth = getAuth(secondaryApp);
await createUserWithEmailAndPassword(secondaryAuth, email, password);
```

#### B. 패턴 자동생성 (근무 패턴 등록 → 월별 일정 자동 생성)
- 패턴 컬렉션: `patterns`
- 패턴 데이터 구조:
  ```typescript
  interface Pattern {
    id: string;
    clientId: string; clientName: string;
    dayOfWeek: "일"|"월"|"화"|"수"|"목"|"금"|"토";
    service: string;
    workerId: string; workerName: string;
    startTime: string; endTime: string;
    skipHolidays: boolean;
    note: string;
  }
  ```
- UI: `/settings` 내 패턴 탭 또는 달력 헤더 "패턴 생성" 버튼
- 자동생성 로직: 선택 월의 해당 요일 날짜 목록 → `writeBatch`로 Schedule 문서 일괄 생성

#### C. 근무표 인쇄/PDF (A4 가로)
- 패키지 추가: `npm install jspdf jspdf-autotable`
- 달력 헤더 "인쇄" 버튼 → 현재 월 근무표를 표 형태 A4 가로 PDF

### 🟡 우선순위 MEDIUM

#### D. SummaryPanel (바우처 현황판)
- 대상자별 서비스 사용 시간/금액 집계
- 월 한도 대비 사용률 표시 (100% 초과 시 빨간 강조)
- `/calendar` 사이드 패널 또는 별도 `/summary` 페이지

#### E. GitHub 리모트 연결
```bash
# github.com/new 에서 schedule-manager 저장소 생성 후:
cd C:\ST
git remote add origin https://github.com/<username>/schedule-manager.git
git push -u origin master
```

#### F. 직원 근태 관리
- 컬렉션: `staffAttendance`
- 연차/반차/병가/공가 기록 + 연차 잔여일수 계산

### 🟢 우선순위 LOW

#### G. AuditLog (수정 이력)
- 모든 저장/삭제 시 `auditLogs` 컬렉션에 기록
- 설정 페이지에서 열람 UI

#### H. 급여명세서 (주거코치/일용근로)
- 주거코치: 기본/야간/공휴일 시간 계산 + 가산율
- 엑셀(`xlsx`) / PDF(`jspdf`) 내보내기

---

## 🐛 알려진 이슈

| 이슈 | 상태 | 설명 |
|------|------|------|
| 계정 생성 시 세션 전환 | 🔴 미수정 | createUserWithEmailAndPassword 호출 시 관리자 세션 끊김 |
| Firestore 인덱스 미배포 | 🟡 파일만 존재 | `firebase deploy --only firestore:indexes` 실행 필요 |
| GitHub 리모트 없음 | 🟡 로컬만 | 백업 없음 |

---

## 💡 핵심 코드 패턴

```typescript
// 가상 이메일 인증 패턴 (ID/PW → Firebase Auth)
const email = `${loginId}@center.local`;
await signInWithEmailAndPassword(auth, email, password);

// Firestore 월별 범위 구독 패턴
const from = `${year}-${String(month).padStart(2, "0")}-01`;
const to   = `${year}-${String(month).padStart(2, "0")}-31`;
query(collection(db, "schedules"),
  where("date", ">=", from),
  where("date", "<=", to),
  orderBy("date"), orderBy("startTime")
)

// 근무 중복 감지 (순수 함수, Firebase 의존성 없음)
import { checkWorkerOverlap, checkClientOverlap } from "@/utils/overlap";
const result = checkWorkerOverlap(newSlot, existingSlots);
if (result.hasOverlap) toast.error(result.message);

// 서비스 약어 & 색상
import { SERVICE_ABBR, SERVICE_COLORS } from "@/constants";
// SERVICE_ABBR["활동지원"] === "활"
// SERVICE_COLORS["활동지원"] === "#3B82F6"

// Firestore 컬렉션명 (오타 방지)
import { COLLECTIONS } from "@/constants";
// COLLECTIONS.SCHEDULES, CLIENTS, TODOS, HOUSE_COACH_SHIFTS, USERS
```

---

## 📦 기술 스택

| 항목 | 버전 |
|------|------|
| Next.js | 15.x (App Router) |
| React | 19.x |
| TypeScript | 5.x |
| TailwindCSS | 3.x |
| Firebase | 10.x |
| date-fns | 3.x |
| react-hot-toast | 2.x |
| clsx | 2.x |
