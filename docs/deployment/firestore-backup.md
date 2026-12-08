# Firestore 백업·복구 가이드

> 작성: 2026-07-04 (완성도 세부평가 P0 후속)
> 배경: 자동 백업이 전무한 상태에서 설정 > 데이터 관리의 전체 초기화가 가능해, "복구 불가 데이터 손실"이 최우선(P0) 리스크로 평가됨(`docs/완성도-세부평가-2026-07-04.md` §5·§15). 이 문서는 플랜별 백업 수단과 복구 절차를 기록한다.

## 요약 — 플랜별 선택지

| 수단 | 플랜 요건 | 자동화 | 권장 용도 |
| --- | --- | --- | --- |
| ① 예약 백업(Scheduled Backups) | **Blaze 필요** | 일/주 단위 자동 | 운영 기본값 (Blaze 전환 시) |
| ② PITR(시점 복구) | **Blaze 필요** | 자동 (7일 창) | 실수 삭제·초기화 직후 복구 |
| ③ `npm run backup:export` (이 저장소 스크립트) | **Spark 가능** | 수동/스케줄러 | 무료 플랜 운영 구간, 초기화 직전 스냅샷 |

현재 프로젝트가 Spark(무료) 플랜이면 ①·②는 사용할 수 없다. **최소한 ③을 데이터 초기화·마이그레이션 전에 반드시 실행**하고, 운영 데이터가 쌓일수록 Blaze 전환 + ①·② 활성화를 권장한다(백업 스토리지 비용은 소규모 DB 기준 월 수십 원 수준).

## ① 예약 백업 (Blaze)

```bash
# gcloud 인증·프로젝트 설정 후 1회 실행
gcloud firestore backups schedules create \
  --database='(default)' \
  --recurrence=daily \
  --retention=7d

# 상태 확인
gcloud firestore backups schedules list --database='(default)'
gcloud firestore backups list --location=<리전>

# 백업에서 새 데이터베이스로 복원 (원본을 덮어쓰지 않음)
gcloud firestore databases restore \
  --source-backup=projects/<PROJECT>/locations/<리전>/backups/<BACKUP_ID> \
  --destination-database=restore-$(date +%Y%m%d)
```

복원은 항상 **새 데이터베이스**로 이뤄지므로, 복원 후 앱이 그 DB를 보게 하려면 데이터 검증 후 원본 `(default)`로 데이터를 옮기거나 (규모가 작으므로) ③ 스크립트 방식으로 재주입한다.

## ② PITR — 시점 복구 (Blaze)

```bash
# 활성화 (7일 버전 보존)
gcloud firestore databases update --database='(default)' --enable-pitr

# 특정 시점으로 새 DB 복원
gcloud firestore databases restore \
  --source-database='(default)' \
  --snapshot-time=2026-07-04T10:00:00Z \
  --destination-database=pitr-restore
```

PITR은 "초기화 버튼을 잘못 눌렀다" 같은 사고에서 **사고 직전 시점**으로 되돌릴 수 있는 가장 강한 안전망이다. 활성화 즉시부터의 변경만 보존한다(소급 불가)。

## ③ JSON 덤프 스크립트 (Spark 가능, 이 저장소 내장)

```bash
# 서버와 동일한 FIREBASE_* env 필요 (마이그레이션 스크립트와 동일)
npm run backup:export                                 # 예상 읽기 수(=전체 문서 수)만 보여주고 멈춘다
npm run backup:export -- --yes                        # ./backups/firestore-export-<시각>/
node scripts/export-firestore-json.js --out=./백업폴더 --yes  # 경로 지정
```

- ⚠️ **읽기 수 = 전체 문서 수**다. 무료 한도(읽기 50,000/일)를 앱과 함께 쓰므로, 먼저 count()로 센
  예상치를 보여주고 `--yes`가 있을 때만 받는다. 한도의 하루는 한국 16:00(서머타임 해제 기간 17:00)에
  바뀐다 — 그날 여유가 확인된 날 초기화 직전에 돌리면 다음 날 업무 몫을 쓰지 않는다.

- 시작하면 먼저 붙은 곳(`대상: 실제 프로젝트 …` / `대상: 에뮬레이터 …`)을 출력한다. 설정한 프로젝트와 서비스 계정 키의 프로젝트가 다르면 멈춘다.
- 루트 컬렉션 전체를 `컬렉션명.jsonl`(문서 1건=1줄) + `<덤프 폴더>/summary.json`(건수 검증용)으로 저장한다.
- 덤프는 개인정보 원문이라 **만든 사람만 읽게** 쓴다(폴더 0700·파일 0600 — Windows는 권한 표시가 없어 사용자 폴더 안에 둔다).
  `--out`에 이미 파일이 있으면 아무것도 읽지 않고 멈춘다(옛 덤프를 덮지 않는다) — 비어 있는 새 폴더를 지정한다(B5-021).
- `backups/`는 `.gitignore`에 포함 — 저장소에 커밋되지 않으므로 **덤프 파일을 별도 저장소(클라우드 드라이브 등)에 옮겨 보관**할 것.
- Timestamp 필드는 `{ "__type": "timestamp", "iso": "..." }`로 직렬화된다. 이 저장소 도메인 문서는 날짜를 문자열로 저장하므로 실질 영향은 `auditLogs.expireAt` 정도다.

### ③의 복원 절차

소량이면 Firebase 콘솔에서 수동 입력, 그 외에는 Node에서 BulkWriter로 재주입한다:

```js
// restore 예시 (필요 시 scripts/에 추가해 사용)
const lines = fs.readFileSync("backups/.../schedules.jsonl", "utf8").trim().split("\n");
const writer = db.bulkWriter();
for (const line of lines) {
  const { id, data } = JSON.parse(line);
  writer.set(db.collection("schedules").doc(id), data);
}
await writer.close();
```

복원 후 `reportSources`는 복원하지 말고 비워 두면(또는 버전 bump) 집계 캐시가 자동 재계산된다.

## 운영 수칙

1. **데이터 초기화·마이그레이션(`migrate:*`) 실행 직전에 ③을 1회 실행**한다. 초기화 UI에도 동일 안내가 표시된다.
2. Blaze 전환 시 ①(daily/7d) + ②(PITR)를 즉시 활성화하고, 이 문서의 명령으로 분기 1회 복원 리허설을 한다.
3. `<덤프 폴더>/summary.json`의 컬렉션별 건수를 콘솔 사용량 화면과 대조해 덤프 누락 여부를 확인한다.

## 실행 전제 (이 환경에서 실행 불가 사유)

①·②·③ 모두 운영 프로젝트 자격증명(gcloud 로그인 또는 `FIREBASE_*` env)이 필요하다. 저장소만으로는 실행할 수 없으므로, 이 문서와 스크립트는 **준비물**이고 실제 활성화는 운영자가 위 명령을 1회 실행해야 완료된다.
