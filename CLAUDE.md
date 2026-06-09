# 근무표 관리 시스템 (Schedule Manager) — CLAUDE.md

> 이 파일은 Claude가 매 대화 세션에서 프로젝트 전체 맥락을 즉시 파악할 수 있도록 유지되는 문서입니다.
> 개선 작업 후 사용자가 "CLAUDE.md 파일에 저장해줘"라고 요청하면 변경 내용을 반영해 업데이트합니다.
>
> 마지막 업데이트: 2026-06-09

---

## 0. 최근 변경 사항 (2026-06-09)

> 이번 개선에서 적용된 코드 변경 및 문서 동기화 내역.

- **센터 공통 할일 표시 수정**: `clientId=null`(센터 일반 업무) 할일이 달력에 표시되지 않던 버그 수정.
  `todo.service.ts`에 센터 할일 구독(`clientId == null`) 추가, `UnifiedCalendar.getTodosForDate`가 센터 할일을 항상 표시.
- **활동지원 이월 연도 경계 처리**: `carryover.ts`가 이월 시작월이 연 후반(예 10월)일 때 전년도→당해로 누적되도록 수정.
  `UnifiedCalendar` 이월용 히스토리 로드가 필요 시 전년도 데이터까지 포함.
- **자동 배치 추천(신규)**: `utils/workerSuggestion.ts` — 해당 시간 배정 가능 여부 + 당일 부하 기준으로 지원인력 추천.
  `ScheduleModal`에 "자동 추천" 버튼·추천 칩 UI 추가.
- **락 문서 누적 방지**: `api/schedules/route.ts`의 `scheduleMutationLocks`를 set(merge) → delete로 변경(직렬화 유지 + 무한 증가 제거).
- **공휴일 API 보안**: `api/holidays/route.ts`를 GET(쿼리스트링 키) → POST(본문 키)로 변경, 관리자 인증(requireAdmin) 추가,
  서버 환경변수 `HOLIDAY_API_KEY` 우선 사용.
- **CSV 파서 견고화**: `utils/csv-parser.ts`가 따옴표·이스케이프(`""`)·필드 내 쉼표/줄바꿈·CRLF를 처리(RFC 4180).
- **자부담 계산식 = 활동지원 동일화**: `자부담`을 `BREAK_SERVICES`에서 제거(휴게 공제 없음) + `TYPE_A_SERVICES`에 추가(가산 일 4h 캡).
  이제 `calcWork(자부담)` ≡ `calcWork(활동지원)` (바우처 시간/수당 동일). ※ 일일 한도(활동지원 12h 소프트)는 미적용 — 자부담은 별도 정책으로 유지.
- **테스트 추가**: `carryover`(연도 경계), `csv-parser`, `workerSuggestion`, `workCalculation`(자부담=활동지원) 단위 테스트 추가.

### CLAUDE.md 정정 (실제 코드와 불일치했던 항목)

- **역할 enum은 `coach`** (문서의 `houseCoach`는 오기). 실제 `UserRole = "admin" | "staff" | "coach" | "worker"`.
- **버전**: Next.js 15.5.18, Firebase 12.13.0(+ firebase-admin 13.10.0).
- **보안**: 모든 쓰기는 서버 API 라우트(Admin SDK)에서 인증·인가 후 처리, Firestore 규칙도 역할 기반으로 하드닝됨
  (단순 `auth != null` 아님).
- **인쇄/PDF, 단가·요금표는 구현 완료** (이전 TODO 아님).

---

## 1. 프로젝트 개요

| 항목 | 내용 |
|------|------|
| **앱 이름** | 근무표 관리 시스템 (Schedule Manager) |
| **목적** | 사회복지 센터에서 대상자별 지원인력 근무표 작성·관리, 바우처 사용 시간 추적, 야간 주거코치 일정 관리 |
| **프로젝트 경로** | `C:\ST` |
| **실행 브랜치** | `master` |
| **배포** | Vercel (GitHub 연결) |
| **DB** | Firebase Firestore + Firebase Auth |

### 기술 스택

| 레이어 | 기술 |
|--------|------|
| 프레임워크 | Next.js 15.5.18 (App Router) |
| UI | React 19.0.0, TypeScript 5.x, TailwindCSS 3.4.1 |
| 백엔드 | Firebase 12.13.0 (Auth + Firestore) + firebase-admin 13.10.0 (서버 API 라우트) |
| 실시간 | Firestore onSnapshot |
| DnD | @dnd-kit/core |
| 날짜 | date-fns 3.6.0 |
| Toast | react-hot-toast 2.4.1 |
| 인쇄/PDF | html2canvas + jspdf + jspdf-autotable |
| Excel | read-excel-file (단가표 가져오기) |
| 유틸 | clsx 2.1.1 |

### 실행 방법

```bash
cd C:\ST
npm run dev   # http://localhost:3000
npm run build
npm start
```

---

## 2. 파일 구조

```
C:\ST\src\
├── app/
│   ├── layout.tsx
│   ├── page.tsx                        ← / → /calendar 리다이렉트
│   ├── globals.css
│   ├── api/holidays/route.ts           ← 공공데이터포털 공휴일 API 프록시 (CORS 우회)
│   ├── login/page.tsx
│   ├── setup/page.tsx                  ← 최초 관리자 계정 생성 (사용자가 없을 때만 접근 가능)
│   └── (main)/
│       ├── layout.tsx                  ← 인증 가드 + 네비게이션 + 로그아웃
│       ├── dashboard/page.tsx          ← 담당 대상자 카드 목록
│       ├── calendar/page.tsx           ← 통합 달력
│       └── settings/page.tsx          ← 설정 (5탭: 대상자/계정/패턴/공휴일/데이터초기화)
├── components/
│   ├── ui/
│   │   ├── Button.tsx
│   │   └── Modal.tsx
│   ├── calendar/
│   │   ├── UnifiedCalendar.tsx        ← 메인 달력 (DnD + 실시간 구독 + 레이어 토글)
│   │   ├── CalendarCell.tsx           ← 날짜 셀 (DnD 드롭 대상, 공휴일 빨간색)
│   │   ├── DateActionMenu.tsx         ← 날짜 클릭 컨텍스트 메뉴
│   │   ├── PatternApplyPanel.tsx      ← 슬라이드 패널: 반복 패턴 일괄 적용 + 충돌 미리보기
│   │   ├── SummaryPanel.tsx           ← 바우처 사용 현황판 (서비스별 시간/한도)
│   │   └── cards/
│   │       ├── ScheduleCard.tsx
│   │       ├── TodoCard.tsx           ← 시간 표시 지원
│   │       └── HouseCoachCard.tsx
│   ├── modals/
│   │   ├── ScheduleModal.tsx          ← 근무 생성/수정 (계산 미리보기 + 한도 검증)
│   │   ├── TodoModal.tsx              ← 할일 생성/수정 (시간 지정 선택)
│   │   └── HouseCoachModal.tsx        ← 야간 코치 근무 생성/수정
│   └── settings/
│       ├── ClientList.tsx             ← 대상자 관리 + 서비스 한도 설정
│       ├── AccountList.tsx            ← 계정 생성 (단일 + CSV 대량)
│       ├── PatternList.tsx            ← 반복 패턴 목록 + 활성/비활성 토글
│       ├── PatternModal.tsx           ← 패턴 생성/수정
│       ├── HolidayPanel.tsx           ← API 키 관리 + 공휴일 불러오기 + 수동 추가
│       └── DataResetPanel.tsx         ← 전체 데이터 초기화 (관리자 전용)
├── services/
│   ├── settings.service.ts            ← 사용자/대상자 CRUD, 계정 생성 (secondary app)
│   ├── schedule.service.ts            ← 근무 CRUD + 월별 구독
│   ├── todo.service.ts                ← 할일 CRUD + 월별 구독
│   ├── house-coach.service.ts         ← 주거코치 CRUD
│   ├── pattern.service.ts             ← 패턴 CRUD + 활성 패턴 구독
│   └── holiday.service.ts             ← API 키 저장/조회, 공휴일 CRUD, buildHolidaySet
├── lib/
│   ├── firebase.ts                    ← Firebase 초기화 + firebaseConfig export
│   └── auth-context.tsx               ← Auth Context Provider (가상 이메일 인증)
├── types/index.ts                     ← 전체 TypeScript 인터페이스
├── constants/index.ts                 ← SERVICES, ROLE_LABELS, SERVICE_COLORS, COLLECTIONS
└── utils/
    ├── workCalculation.ts             ← ⭐ 핵심 근무 계산 엔진
    ├── carryover.ts                   ← 활동지원 이월 + 돌봄코치 연간 한도
    ├── overlap.ts                     ← 근무 중복 감지
    ├── permissions.ts                 ← 역할 기반 권한 제어
    └── csv-parser.ts                  ← CSV 대량 가져오기/내보내기
```

---

## 3. 핵심 데이터 모델 (Firestore 컬렉션 8개)

### 3-1. `users` — 앱 사용자

```typescript
interface AppUser {
  uid: string;             // Firebase Auth UID (doc ID)
  loginId: string;         // 로그인 ID (예: "kim01")
  name: string;
  role: "admin" | "staff" | "coach" | "worker";  // ⚠️ houseCoach 아님 — 실제 enum은 coach
  email: string;           // loginId@center.local (가상 이메일)
  isActive: boolean;
  createdAt: ISOTimestamp;
}
```

### 3-2. `clients` — 서비스 대상자

```typescript
interface Client {
  id: string;
  name: string;
  assignedStaffIds: string[];           // 담당 사회복지사 uid 목록
  isActive: boolean;
  createdAt: ISOTimestamp;
  serviceLimits?: Record<string, number>; // { "활동지원": 40, "방문요양": 20 }

  // 활동지원 바우처 (복지부만 이월 가능)
  활동지원Voucher?: { 복지부?: number; 서울시?: number; 지역구?: number };
  활동지원CarryoverStartMonth?: number;  // 1~12 (이월 시작월, 미설정 시 1월)
  활동지원InitialCarryover?: number;     // 복지부 초기 이월값 (예: 5.5h)

  // 주간활동
  주간활동Type?: "기본형" | "확장형";

  // 장기요양
  장기요양Grade?: string;               // "1등급"~"5등급" | "인지지원등급"
  장기요양MonthlyAmount?: number;       // 월 급여 한도 (원)

  // 돌봄코치
  돌봄코치AnnualLimit?: number;         // 연간 한도 (기본 240h, 매년 변경 가능)
}
```

### 3-3. `schedules` — 근무 기록

```typescript
interface Schedule {
  id: string;
  date: string;             // "YYYY-MM-DD"
  clientId: string;
  clientName: string;
  service: string;
  workerId: string;
  workerName: string;
  startTime: string;        // "HH:MM"
  endTime: string;          // "HH:MM"
  hours: number;            // 실근무 시간 (휴게 공제 후) — effectiveHours
  bonusHours?: number;      // 가산 시간 (야간·공휴일·일요일)
  isOvernightEnd?: boolean; // 익일 종료 여부 (true면 endTime은 다음날 기준)
  note: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}
```

### 3-4. `todos` — 할일

```typescript
interface Todo {
  id: string;
  date: string;
  clientId: string | null;  // null = 센터 일반 업무
  clientName: string;
  content: string;
  isDone: boolean;
  startTime?: string;       // 시간 지정 선택 시
  endTime?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}
```

### 3-5. `houseCoachShifts` — 주거코치 야간 근무

```typescript
interface HouseCoachShift {
  id: string;
  coachId: string;
  coachName: string;
  date: string;
  startTime: string;
  endTime: string;
  isOvernightEnd: boolean;
  breakMinutes?: number;    // 직접 입력 (자동 계산 아님), 기본 60분, 30분 단위
  note: string;
  createdBy: string;
  updatedBy: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}
```

### 3-6. `patterns` — 반복 근무 패턴

```typescript
interface Pattern {
  id: string;
  clientId: string;
  clientName: string;
  dayOfWeek: number[];      // 0=일, 1=월, ..., 6=토 (복수 선택 가능)
  service: string;
  workerId: string;
  workerName: string;
  startTime: string;
  endTime: string;
  skipHolidays: boolean;    // 공휴일 건너뛰기
  note: string;
  isActive: boolean;
  createdAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;
}
```

### 3-7. `holidays` — 공휴일

```typescript
interface Holiday {
  date: string;       // "YYYY-MM-DD" (doc ID로도 사용)
  name: string;       // 공휴일 이름
  isManual?: boolean; // 수동 추가 여부
}
```

### 3-8. `settings` — 앱 설정

```
doc ID: "apiConfig"
  holidayApiKey: string  ← 공공데이터포털 API 키
```

---

## 4. ⭐ 근무 계산 로직 (`src/utils/workCalculation.ts`)

> **이 섹션은 가장 중요합니다. 어떤 수정 시에도 아래 규칙이 모두 반영되어야 합니다.**

### 4-1. 서비스 분류 (4개 그룹)

| 상수 | 해당 서비스 | 의미 |
|------|------------|------|
| `BREAK_SERVICES` | 돌봄코치, 일용근로 | 휴게시간 자동 공제 대상 |
| `NO_BONUS_SERVICES` | 시니어, 주간활동, 주간활동(확장형), 데이케어 | 가산 수당 미적용 |
| `TYPE_A_SERVICES` | 활동지원, 자부담 | 휴게 공제 없음 + 일 가산 4시간 캡 (자부담=활동지원 동일) |
| `LTC_SERVICES` | 방문요양, 데이케어, 방문목욕 | 일요일 0.3x 가산 (타 서비스는 0.5x) |

### 4-2. 계산 흐름

```
rawMinutes = 총 경과 시간 (startTime ~ endTime)
  ↓ (isOvernightEnd이면 자정 기준으로 분할 → 세그먼트별 처리)
breakMinutes = calcBreakMinutes(rawMinutes, service)
effectiveMinutes = rawMinutes - breakMinutes
  ↓
bonusMinutes = Σ calcSegmentBonusMinutes(seg, service, holidaySet)
totalMinutes = effectiveMinutes + bonusMinutes
  ↓
hours      = effectiveMinutes / 60   ← Firestore에 저장되는 값
bonusHours = bonusMinutes / 60       ← Firestore에 저장되는 값
```

### 4-3. 휴게시간 공제 (근로기준법 제54조)

**적용 대상**: `BREAK_SERVICES`만 (돌봄코치, 일용근로) — 자부담은 활동지원과 동일하게 휴게 공제 없음

| rawMinutes 범위 | 공제 시간 |
|----------------|----------|
| < 4시간 (240분) | 0분 |
| 4시간 이상 ~ 8.5시간 미만 | 30분 |
| 8.5시간 이상 ~ 13시간 미만 | 60분 |
| 13시간 이상 | 90분 |

> 임계값이 4.5h씩 증가하는 이유: 휴게시간 자체가 rawMinutes에 포함되기 때문

```typescript
export function calcBreakMinutes(rawMin: number, service: string): number {
  if (!BREAK_SERVICES.has(service)) return 0;
  if (rawMin < 4 * 60) return 0;
  if (rawMin < 8.5 * 60) return 30;
  if (rawMin < 13 * 60) return 60;
  return 90;
}
```

### 4-4. 야간 가산 (0.5x)

**야간 구간**: 22:00~24:00 (1320~1440분) + 00:00~06:00 (0~360분)

```typescript
function calcNightMinutes(startMin: number, endMin: number): number {
  return overlap(startMin, endMin, 1320, 1440)
       + overlap(startMin, endMin, 0, 360);
}
// bonusMin += nightMin * 0.5
```

- `NO_BONUS_SERVICES`에는 야간 가산 없음
- 익일 종료 시 세그먼트별로 각각 계산

### 4-5. 공휴일·일요일 가산

| 구분 | LTC_SERVICES (방문요양·데이케어·방문목욕) | 그 외 서비스 |
|------|----------------------------------------|------------|
| **공휴일** | rawMin × 0.5 | rawMin × 0.5 |
| **일요일** | rawMin × 0.3 | rawMin × 0.5 |
| **`NO_BONUS_SERVICES`** | 가산 없음 | 가산 없음 |

- 공휴일 여부: `holidaySet.has(seg.date)` (Set<"YYYY-MM-DD">)
- 일요일 여부: `new Date(y, mo-1, d).getDay() === 0`
- 공휴일이면 일요일 가산 미적용 (if/else if)
- **가산 중복 적용 가능**: 야간 + 공휴일 또는 야간 + 일요일은 동시 적용됨

### 4-6. 활동지원·자부담 일 가산 캡 (Type A)

활동지원·자부담 서비스는 **하루 가산 최대 4시간**(4 × 60분). 두 서비스는 시간(휴게 공제 없음)·수당(가산 4h 캡) 계산이 완전히 동일하다:

```typescript
if (TYPE_A_SERVICES.has(service)) {  // 활동지원, 자부담
  bonusMin = Math.min(bonusMin, 4 * 60);
}
```

### 4-7. 익일 종료 처리 (자정 분할)

`isOvernightEnd = true`이면 자정(00:00)을 기준으로 2개 세그먼트로 분할:

- **세그먼트 1**: 당일 (startTime ~ 24:00), date = 입력 date
- **세그먼트 2**: 익일 (00:00 ~ endTime), date = nextDayStr(date)

각 세그먼트는 독립적으로 공휴일·요일 확인 후 가산 계산.

```typescript
function splitAtMidnight(date, startTime, endTime, isOvernightEnd): DaySegment[]
```

### 4-8. 일일 근무 한도

```typescript
export function getDailyLimitHours(service: string): number | undefined {
  if (service === "활동지원") return 12;   // 소프트 (경고만)
  if (LTC_SERVICES.has(service)) return 8; // 소프트 (경고만)
  if (service === "시니어") return 3;      // 하드 (저장 불가)
  return undefined;                        // 한도 없음
}

export function isDailyLimitHard(service: string): boolean {
  return service === "시니어";  // 시니어만 하드 리밋
}
```

### 4-9. WorkCalcResult 인터페이스

```typescript
interface WorkCalcResult {
  rawMinutes: number;       // 총 경과 시간 (분)
  breakMinutes: number;     // 공제 휴게시간 (분)
  effectiveMinutes: number; // rawMinutes - breakMinutes
  bonusMinutes: number;     // 가산 수당 시간 (분)
  totalMinutes: number;     // effectiveMinutes + bonusMinutes
  effectiveHours: number;   // effectiveMinutes / 60 → Firestore hours
  bonusHours: number;       // bonusMinutes / 60 → Firestore bonusHours
  totalHours: number;       // totalMinutes / 60
  label: string;            // "기본 8h + 가산 1h = 총 9h" 또는 "8h"
}
```

---

## 5. 활동지원 이월 + 돌봄코치 연간 한도 (`src/utils/carryover.ts`)

### 5-1. 활동지원 복지부 이월 계산

- **이월 대상**: 활동지원의 복지부(복지부) 바우처만. 서울시·지역구는 이월 없음.
- **규칙**: 월 잔여 < 0.5h이면 0으로 처리 (버림)

```typescript
export function calcActiveSupportCarryover(
  clientId, monthlyBase, client, historicalSchedules, targetYear, targetMonth
): number {
  const startMonth = client.활동지원CarryoverStartMonth ?? 1;
  if (targetMonth === startMonth) return client.활동지원InitialCarryover ?? 0;

  let balance = 0;
  for (let m = startMonth; m < targetMonth; m++) {
    const used = // 해당 월 활동지원 사용 시간 합산
    const remainder = balance + monthlyBase - used;
    balance = remainder >= 0.5 ? remainder : 0;
  }
  return balance;
}
```

### 5-2. 돌봄코치 연간 한도

- 월 초과는 허용, **연간 합계가 하드 리밋** (기본 240h, 대상자별 변경 가능)
- 신규 저장 시 `usedSoFar + newHours > annualLimit`이면 저장 차단

```typescript
export function calcCareCoachAnnualStats(
  clientId, annualLimit, historicalSchedules, currentMonthSchedules, targetYear
): { usedSoFar: number; remainingAnnual: number }
```

---

## 6. 근무 중복 감지 (`src/utils/overlap.ts`)

### 6-1. 지원인력 중복 (checkWorkerOverlap)

같은 workerId가 같은 날 시간이 겹치면 차단.

### 6-2. 대상자 서비스 중복 (checkClientOverlap)

같은 clientId의 서비스 간 시간 겹침 규칙:

| 서비스 A | 서비스 B | 판정 |
|---------|---------|------|
| 시니어 | 활동지원, 방문요양, 돌봄코치, 일용근로, 자부담 (방문형) | **허용** |
| 시니어 | 주간활동, 주간활동(확장형), 데이케어 (기관형) | **차단** |
| 방문요양 | 방문목욕 또는 데이케어 (LTC 내부) | **차단** |
| 그 외 모든 조합 | | **차단** |

---

## 7. 사용자 역할 및 권한 (`src/utils/permissions.ts`)

### 역할 정의

| 역할 | 한국어 | 설명 |
|------|--------|------|
| `admin` | 관리자 (센터장/팀장) | 모든 기능 접근 |
| `staff` | 사회복지사 | 담당 대상자 관리, 설정 일부 접근 |
| `coach` | 주거코치 | 달력 조회만 (야간 격일제) |
| `worker` | 지원인력 | 담당 대상자 달력 조회만 |

### 권한 규칙

```
canViewClient(user, clientId, clients):
  - houseCoach: 모든 대상자 조회 가능
  - worker: assignedStaffIds에 자신이 포함된 대상자만
  - admin/staff: 모든 대상자 조회 가능

canEditSchedule(user, schedule, clients):
  - houseCoach/worker: 불가
  - admin/staff: assignedStaffIds에 자신이 포함된 대상자만

isReadOnlyClient(user, clientId, clients):
  - admin/staff가 비담당 대상자를 볼 때 true (읽기만 가능)
```

### 설정 탭 접근

| 탭 | 접근 가능 역할 |
|----|--------------|
| 대상자 | admin, staff |
| 계정 | admin만 |
| 패턴 | admin, staff |
| 공휴일 | admin만 |
| 데이터 초기화 | admin만 |

---

## 8. 서비스 목록 및 UI 설정 (`src/constants/index.ts`)

### 10개 서비스

| 서비스명 | 약어 | 색상 |
|---------|------|------|
| 활동지원 | 활 | #3B82F6 (Blue) |
| 방문요양 | 요 | #10B981 (Green) |
| 주간활동 | 주 | #8B5CF6 (Purple) |
| 주간활동(확장형) | 주확 | #6D28D9 (Deep Purple) |
| 데이케어 | 데 | #F59E0B (Amber) |
| 방문목욕 | 목 | #06B6D4 (Cyan) |
| 시니어 | 시 | #EC4899 (Pink) |
| 돌봄코치 | 돌 | #F97316 (Orange) |
| 일용근로 | 일 | #6B7280 (Gray) |
| 자부담 | 자 | #9CA3AF (Light Gray) |

---

## 9. 인증 시스템 (`src/lib/auth-context.tsx`)

```typescript
// 가상 이메일 패턴
const email = `${loginId}@center.local`;
await signInWithEmailAndPassword(auth, email, password);

// 계정 생성 시 세션 보호 (secondary Firebase App)
const secondaryApp = initializeApp(firebaseConfig, `secondary-${Date.now()}`);
const secondaryAuth = getAuth(secondaryApp);
try {
  await createUserWithEmailAndPassword(secondaryAuth, email, password);
} finally {
  await deleteApp(secondaryApp); // 반드시 정리
}
```

---

## 10. 주요 컴포넌트 역할

| 컴포넌트 | 핵심 기능 |
|---------|---------|
| `UnifiedCalendar` | DnD 이동, 복사(Ctrl+드래그), 레이어 토글(근무/할일/코치), 월별 실시간 구독 |
| `CalendarCell` | DnD 드롭 대상, 공휴일 날짜 빨간 표시 |
| `PatternApplyPanel` | 반복 패턴 선택 → 충돌 미리보기 → 일괄 근무 생성 |
| `SummaryPanel` | 대상자별·서비스별 사용 시간 집계, 이월 표시, 연간 한도 표시 |
| `ScheduleModal` | 근무 생성/수정 + 실시간 계산 미리보기 + 한도 검증 + 중복 검사 |
| `HouseCoachModal` | 야간 코치 근무 + 익일 종료 토글 + 수동 휴게시간 입력 |
| `ClientList` | 대상자 생성/비활성화, 서비스 한도 설정, 바우처 분배, 이월 설정 |
| `AccountList` | 계정 생성 (단일/CSV), 활성 상태 토글 |
| `PatternList` | 반복 패턴 목록, 활성/비활성 토글 |
| `HolidayPanel` | API 키 저장, 공공데이터 API로 공휴일 불러오기, 수동 추가 |

---

## 11. Firestore 설정

### 컬렉션명 (COLLECTIONS 상수)

```typescript
USERS: "users"
CLIENTS: "clients"
SCHEDULES: "schedules"
TODOS: "todos"
HOUSE_COACH_SHIFTS: "houseCoachShifts"
PATTERNS: "patterns"
HOLIDAYS: "holidays"
SETTINGS: "settings"
```

### 복합 인덱스 (`firestore.indexes.json`)

- `schedules`: (date ASC, startTime ASC)
- `houseCoachShifts`: (date ASC, startTime ASC)

### 보안 규칙 (`firestore.rules`)

- **쓰기는 서버 API 라우트(Admin SDK) 경유**: 근무 생성/수정은 `/api/schedules`(트랜잭션 + 중복/한도 재검증),
  계정 생성·비번 리셋·활성토글은 `/api/admin/*`, 최초 셋업은 `/api/setup`. 각 라우트가 `firebase-admin`으로
  ID 토큰 검증 + 역할 인가(`requireAdmin` / `requireScheduleEditor` 등).
- **Firestore 규칙**: 단순 `auth != null`이 아니라 역할 기반(RBAC) + 필드 화이트리스트 + `isActive` 검증으로 하드닝됨.
  (예: `schedules` create/update는 규칙상 차단하고 서버 라우트만 허용, `users`는 자기 문서/역할별 제한.)
- 공휴일 API 프록시(`/api/holidays`)도 관리자 인증 필요(POST + Bearer 토큰).

### 월별 범위 쿼리 패턴

```typescript
const from = `${year}-${String(month).padStart(2, "0")}-01`;
const to   = `${year}-${String(month).padStart(2, "0")}-31`;
query(collection(db, COLLECTIONS.SCHEDULES),
  where("date", ">=", from), where("date", "<=", to),
  orderBy("date"), orderBy("startTime")
)
```

---

## 12. 공휴일 API 프록시

```
POST /api/holidays   (Authorization: Bearer <ID 토큰>, 관리자만)
body: { year, month, apiKey }
→ 공공데이터포털 API 호출 후 [{ date: "YYYY-MM-DD", name: "한글날" }, ...] 반환
```

- CORS 우회 목적으로 Next.js API Route 사용 (관리자 인증 필수)
- API 키 우선순위: 서버 환경변수 `HOLIDAY_API_KEY` → 요청 본문 `apiKey`(Firestore `settings/apiConfig.holidayApiKey`에 저장된 값)
- 키를 쿼리스트링이 아닌 본문으로 전송 (접근 로그/브라우저 히스토리 노출 방지)

---

## 13. 남은 작업 (TODO)

### ✅ 완료
- [x] PDF/인쇄 기능 (A4 가로): `PrintModal` + `utils/calendar-print.ts` (html2canvas + jspdf)
- [x] 단가·요금표 관리: `RateTablePanel` + `unit-price.service` (Excel 가져오기)
- [x] 자동 배치 추천: `utils/workerSuggestion.ts` + `ScheduleModal` 통합

### 🟡 MEDIUM
- [ ] 직원 근태 관리 (`staffAttendance` 컬렉션): 연차/반차/병가/공가, 잔여 연차 계산

### 🟢 LOW
- [ ] 감사 로그 (`auditLogs` 컬렉션): 모든 저장/삭제 시 기록 (규칙 스캐폴드만 존재, 쓰기 코드 미구현)
- [ ] 급여명세서 (주거코치/일용근로): 기본/야간/공휴일 시간 + 가산율, Excel/PDF 내보내기
- [ ] `scheduleMutationLocks` TTL 정책(선택): 현재 delete로 누적 방지하나, 보강용 TTL 정책 적용 가능
