# 앱 푸시 알림 · 전체공지 · 캘린더 연동 배포 가이드

세 기능(근무/할일 푸시 리마인더, 전체공지, 할일 ICS 캘린더 구독)을 운영에 반영하기 위한 **1회성 설정 절차**입니다. 코드 배포만으로는 동작하지 않으며 아래 단계를 완료해야 합니다.

## 1. Firebase 웹 푸시 키(VAPID) 발급

1. Firebase 콘솔 → 프로젝트 설정 → **Cloud Messaging** 탭.
2. "웹 푸시 인증서(Web Push certificates)"에서 키 쌍 생성 → **공개키** 복사.
3. Vercel 환경변수에 추가: `NEXT_PUBLIC_FIREBASE_VAPID_KEY=<공개키>` (Production/Preview 모두).
   - 이 값이 없으면 "이 기기에서 알림 받기"가 토큰을 발급하지 못합니다(설정 저장은 됨).

> FCM 서버 발송은 기존 Firebase Admin 자격증명(`FIREBASE_SERVICE_ACCOUNT_KEY` 또는 `FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY`)을 그대로 사용합니다. 추가 서버 키는 필요 없습니다.

## 2. 리마인더 디스패처 스케줄링(GitHub Actions, 무료)

푸시 리마인더는 5분마다 `POST /api/push/dispatch`를 호출해 발송합니다. Vercel Cron(Pro 필요)·Firebase Cloud Scheduler(Blaze 필요) 대신 GitHub Actions 예약 워크플로(`.github/workflows/notify-dispatch.yml`, 이미 포함)를 씁니다.

1. 공유 시크릿 생성(예: `openssl rand -hex 32`).
2. Vercel 환경변수: `CRON_SECRET=<시크릿>`.
3. GitHub 저장소 → Settings → Secrets and variables → **Actions**에 추가:
   - `CRON_SECRET` — 위와 동일한 값.
   - `NOTIFY_DISPATCH_URL` — `https://<프로덕션-도메인>/api/push/dispatch`.
4. Actions 탭에서 `notify-dispatch` 워크플로를 **수동 실행(Run workflow)**해 200 응답을 확인합니다.

> GitHub Actions 예약 작업은 최소 5분 간격이며, 실제 실행이 수 분 지연될 수 있습니다. 리마인더 정확도가 분 단위로 중요하면 별도 크론(cron-job.org 등)으로 같은 URL을 호출해도 됩니다. 중복 호출은 `notificationDispatchLog` 멱등 처리로 중복 발송되지 않습니다.

## 3. Firestore 규칙·인덱스 배포

새 컬렉션(`pushTokens`, `notificationDispatchLog`, `announcements`)과 `announcements` 복합 인덱스를 배포합니다.

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

- 인덱스(`announcements`: `recipientUids CONTAINS` + `createdAt DESC`)가 빌드될 때까지 공지 수신함 쿼리가 실패할 수 있으니 콘솔에서 인덱스 "사용 설정됨" 상태를 확인하세요.

## 4. iOS 사용자 안내

iOS(아이폰)는 **홈 화면에 설치된 PWA**에서만 웹 푸시를 지원합니다(iOS 16.4+). 안드로이드/데스크톱은 브라우저에서 바로 동작합니다.

- 아이폰 사용자: Safari에서 접속 → 공유 → "홈 화면에 추가"로 설치한 뒤, 설치된 앱에서 설정 → 알림 → "이 기기에서 알림 받기".
- 기존 대시보드의 설치 안내(InstallPrompt)가 이 과정을 돕습니다.

## 5. 캘린더 연동(사회복지사) 사용법

1. 설정 → 알림 → "캘린더 연동" → "캘린더 구독 주소 만들기".
2. 생성된 URL을 복사.
3. 구글 캘린더: 다른 캘린더 → **URL로 추가** → 붙여넣기.
   애플(iCloud) 캘린더: 파일 → **새로운 캘린더 구독** → 붙여넣기.
4. 근무 일정은 포함되지 않고 **할 일만** 표시됩니다. 갱신 주기는 캘린더 앱이 정합니다(보통 수십 분~수 시간).

> 구독 URL은 비밀입니다. 유출 시 "주소 재발급"으로 이전 URL을 무효화하세요.

## 동작 요약

| 기능 | 트리거 | 수신자 | 저장 |
| --- | --- | --- | --- |
| 근무 리마인더 | dispatch(5분) | 근무자(workerId) | 푸시 |
| 할일 리마인더 | dispatch(5분) | 대상자 담당 인력(assignedStaffIds) | 푸시 |
| 전체공지 | 작성 즉시 | 대상자 담당 인력 또는 센터 전체 | 푸시 + 인앱(종 아이콘) |
| 할일 캘린더 | 캘린더 앱 폴링 | 본인(staff) | ICS 피드 |
