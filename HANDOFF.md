# 근무표 관리 시스템 (Schedule Manager) — 세션 인계 문서

> 마지막 업데이트: 2026-04-21  
> 프로젝트 경로: `C:\ST`  
> 실행 브랜치: `master`

---

## ✅ 현재 완성 상태 (16 커밋)

| 커밋 | 내용 |
|------|------|
| `d02fb1f` | 패턴 관리 + 공휴일 관리 + 달력 패턴 적용 패널 |
| `7ca10db` | Todo 시간 입력 기능 추가 |
| `ab1dad0` | 계정 생성 시 세션 전환 버그 수정 (secondary Firebase app) |
| `d2bdabe` | Pattern / Holiday 타입 + 새 Firestore 컬렉션 상수 |
| `27897ae` | 세션 인계 문서 추가 |
| `60411ea` | Firestore 복합 인덱스 설정 |
| `0b957cd` | 달력/설정/셋업 페이지 + 설정 컴포넌트 |
| `4d73212` | UnifiedCalendar 성능 최적화 |
| `0e5ab42` | UnifiedCalendar (실시간 구독 + 필터 + 모달) |
| `aac5a23` | ScheduleModal / TodoModal / HouseCoachModal |
| `c579b6b` | 달력 카드 3종 + DateActionMenu + CalendarCell |
| `9c8ff76` | UI 컴포넌트 + 로그인 + 앱 레이아웃 |
| `07e00c8` | 서비스 레이어 + 중복 감지 유틸 |
| `eba2b91` | Firebase 초기화 + Auth Context |
| `a3051eb` | TypeScript 타입 + 상수 정의 |
| `c896560` | Next.js + Firebase 프로젝트 초기화 |

---

## 📁 전체 파일 구조

```
C:\ST\src\
├── app/
│   ├── layout.tsx
│   ├── page.tsx                    ← / → /calendar 리다이렉트
│   ├── globals.css
│   ├── api/
│   │   └── holidays/route.ts       ← 공공데이터포털 공휴일 API 프록시 (CORS 우회)
│   ├── login/page.tsx
│   ├── setup/page.tsx              ← 최초 관리자 계정 생성
│   └── (main)/
│       ├── layout.tsx              ← 인증 가드 + 네비게이션
│       ├── calendar/page.tsx
│       └── settings/page.tsx       ← 5탭: 대상자/계정/패턴/공휴일/데이터초기화
├── components/
│   ├── ui/
│   │   ├── Button.tsx
│   │   └── Modal.tsx
│   ├── calendar/
│   │   ├── UnifiedCalendar.tsx     ← DnD + 공휴일 + 패턴 구독 통합
│   │   ├── CalendarCell.tsx        ← DnD 드롭 대상 + 공휴일 빨간색
│   │   ├── DateActionMenu.tsx
│   │   ├── PatternApplyPanel.tsx   ← 슬라이드 패널: 충돌 감지 + 일괄 근무 생성
│   │   └── cards/
│   │       ├── ScheduleCard.tsx
│   │       ├── TodoCard.tsx        ← 시간 표시 지원
│   │       └── HouseCoachCard.tsx
│   ├── modals/
│   │   ├── ScheduleModal.tsx
│   │   ├── TodoModal.tsx           ← 시간 지정 체크박스 추가
│   │   └── HouseCoachModal.tsx
│   └── settings/
│       ├── ClientList.tsx
│       ├── AccountList.tsx
│       ├── DataResetPanel.tsx
│       ├── PatternList.tsx         ← 패턴 목록 + 활성/비활성 토글
│       ├── PatternModal.tsx        ← 패턴 추가/수정 모달
│       └── HolidayPanel.tsx        ← API 키 관리 + 공휴일 불러오기 + 수동 추가
├── services/
│   ├── settings.service.ts         ← createAccount: secondary app으로 세션 보호
│   ├── schedule.service.ts
│   ├── todo.service.ts
│   ├── house-coach.service.ts
│   ├── pattern.service.ts          ← 패턴 CRUD + 활성 패턴 구독
│   └── holiday.service.ts          ← API 키 저장/조회, 공휴일 CRUD, buildHolidaySet
├── lib/
│   ├── firebase.ts                 ← firebaseConfig export (secondary app용)
│   └── auth-context.tsx
├── types/index.ts                  ← Pattern, Holiday 타입 추가; Todo.startTime/endTime 옵션
├── constants/index.ts              ← PATTERNS, HOLIDAYS, SETTINGS 컬렉션 상수 추가
└── utils/
    └── overlap.ts
```

---

## 🔧 Firebase 설정 현황

- **Auth**: 이메일/비밀번호 로그인 활성화 완료
- **가상 이메일 패턴**: `loginId@center.local`
- **Firestore 컬렉션**:
  - `users`, `clients`, `schedules`, `todos`, `houseCoachShifts` (기존)
  - `patterns` — 근무 반복 패턴
  - `holidays` — 공휴일 (doc ID = "YYYY-MM-DD")
  - `settings` — API 키 등 앱 설정 (doc: `apiConfig.holidayApiKey`)
- **Firestore 보안 규칙** ← ⚠️ 새 컬렉션 규칙 미추가 (아래 참조)
- **Firestore 인덱스**: `firestore.indexes.json` 존재, `firebase deploy --only firestore:indexes`로 배포 가능
- **GitHub**: 연결 완료
- **Vercel**: 배포 완료

---

## ⚠️ Firestore 보안 규칙 업데이트 필요

Firebase Console → Firestore → Rules에 아래 규칙 추가:

```
match /patterns/{id} {
  allow read, write: if request.auth != null;
}
match /holidays/{id} {
  allow read, write: if request.auth != null;
}
match /settings/{id} {
  allow read, write: if request.auth != null;
}
```

---

## 🚀 실행 방법

```bash
cd C:\ST
npm run dev
# http://localhost:3000
```

---

## 📋 다음 구현 단계

### 🔴 HIGH

#### A. Firestore 보안 규칙 업데이트
Firebase Console에서 patterns / holidays / settings 컬렉션 규칙 추가 (위 참조)

#### B. 근무표 인쇄/PDF (A4 가로)
- `npm install jspdf jspdf-autotable`
- `src/components/calendar/PrintModal.tsx` — 인쇄 옵션 (월, 대상자 필터)
- `src/utils/print.ts` — PDF 생성 로직
- UnifiedCalendar 헤더에 "인쇄" 버튼 추가

### 🟡 MEDIUM

#### C. SummaryPanel (바우처 현황판)
- 대상자별 서비스 사용 시간/금액 집계
- 월 한도 대비 사용률 (100% 초과 시 빨간 강조)
- `/calendar` 사이드 패널 또는 `/summary` 별도 페이지

#### D. 직원 근태 관리
- 컬렉션: `staffAttendance`
- 연차/반차/병가/공가 기록 + 잔여 연차 계산

### 🟢 LOW

#### E. AuditLog (수정 이력)
- 모든 저장/삭제 시 `auditLogs` 컬렉션에 기록

#### F. 급여명세서 (주거코치/일용근로)
- 주거코치: 기본/야간/공휴일 시간 계산 + 가산율
- 엑셀(`xlsx`) / PDF(`jspdf`) 내보내기

---

## 💡 핵심 코드 패턴

```typescript
// 가상 이메일 인증
const email = `${loginId}@center.local`;
await signInWithEmailAndPassword(auth, email, password);

// Secondary Firebase App (계정 생성 시 세션 보호)
const secondaryApp = initializeApp(firebaseConfig, `secondary-${Date.now()}`);
const secondaryAuth = getAuth(secondaryApp);
try {
  await createUserWithEmailAndPassword(secondaryAuth, email, password);
} finally {
  await deleteApp(secondaryApp);
}

// 공휴일 집합 생성
import { buildHolidaySet } from "@/services/holiday.service";
const holidaySet = buildHolidaySet(holidays); // Set<"YYYY-MM-DD">

// 근무 중복 감지
import { checkWorkerOverlap, checkClientOverlap } from "@/utils/overlap";
const result = checkWorkerOverlap(newSlot, existingSlots);
if (result.hasOverlap) toast.error(result.message);

// Firestore 컬렉션명
import { COLLECTIONS } from "@/constants";
// COLLECTIONS.PATTERNS, HOLIDAYS, SETTINGS, SCHEDULES, ...

// Firestore 월별 범위 구독
const from = `${year}-${String(month).padStart(2, "0")}-01`;
const to   = `${year}-${String(month).padStart(2, "0")}-31`;
query(collection(db, "schedules"),
  where("date", ">=", from), where("date", "<=", to),
  orderBy("date"), orderBy("startTime")
)
```

---

## 📦 기술 스택

| 항목 | 버전 |
|------|------|
| Next.js | 15.1.0 |
| React | 19.0.0 |
| TypeScript | 5.x |
| TailwindCSS | 3.4.1 |
| Firebase | 10.12.2 |
| @dnd-kit/core | latest |
| date-fns | 3.6.0 |
| react-hot-toast | 2.4.1 |
| clsx | 2.1.1 |
