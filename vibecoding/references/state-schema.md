# state.json 스키마 (vibecoding)

모든 페르소나가 읽고 쓰는 중앙 상태 저장소. 프로젝트 루트에 저장.
기존 vibepilot 스키마를 계승하되, 페르소나·중재 기록 필드를 추가했다.

```json
{
  "meta": {
    "vibecoding_version": "1.0.0",
    "created_at": "ISO 8601",
    "updated_at": "ISO 8601",
    "session_count": 1
  },

  "project": {
    "name": "프로젝트명",
    "goal": "목표 1문장 (아이디어노트에서 계승)",
    "target_users": "사용 대상",
    "tech_stack": { "frontend": "...", "backend": "...", "database": "...", "styling": "...", "deploy": "..." },
    "known_constraints": ["제약1"],
    "diagnostic": null
  },

  "pipeline": {
    "status": "IDLE | PLAN | DESIGN | CODE | REVIEW | TEST | SHIP | SUSPENDED | DONE | ARCHIVED",
    "current_phase": "현재 단계",
    "current_persona": "지금 일하는 페르소나 (재개 시 파일럿이 참조)",
    "completed_phases": [],
    "next_task": "다음 할 일 한 문장",
    "iteration_count": 0
  },

  "context_summary": "3~5줄. '다음 세션의 내가 읽는다' — 완료한 것·다음 할 것, 파일명·작업 ID 포함",

  "code_progress": {
    "total_tasks": 0,
    "completed": 0,
    "current": "T00N 또는 null",
    "batches": [["T001","T002"], ["T003"]]
  },

  "files_touched": ["src/types/index.ts"],

  "errors": [
    { "id": "ER-001", "module": "모듈명", "status": "완치 | 경과관찰 | 미조치", "resolved_at": "ISO 8601 | null" }
  ],

  "arbitrations": [
    { "id": "ARB-001", "issue": "쟁점 한 줄", "decision": "수석 결정", "reason": "근거 한 줄", "date": "ISO 8601" }
  ],

  "user_decisions": [
    { "what": "게이트 미충족 배포 강행 / 강화안 편입 등", "date": "ISO 8601" }
  ],

  "suspend": {
    "reason": "rate_limit | context_limit | manual | null",
    "suspended_at": "ISO 8601 | null",
    "resume_at": "ISO 8601 | null",
    "resume_prompt": "/이어서"
  }
}
```

## 문서 책임 분담 (state.json이 모든 것을 담지 않는다)

> 파일명은 영문(docs/ 하위), 본문은 한국어 (SKILL.md 명명 표준).

| 내용 | 위치 | 기록자 |
|------|------|--------|
| **사용자 페르소나** | **docs/user-persona.md** | **기획자(확정)·사용자대표(빙의)·전 제작 페르소나(기준점)** |
| **원본 요구 추적** | **docs/requirements.md** | **기획자(작성)·사용자대표/감사관(대조)** |
| 기능·작업 상세 | docs/plan.md | 기획자 |
| 화면·컴포넌트 명세 | docs/design-spec.md | 디자이너 |
| 모듈 구성·버전 | docs/module-index.md + docs/modules/ | 개발자(증분)·관리인 |
| **모듈 간 구동 흐름** | **docs/flow.md** | **개발자(작성)·감사관(통합 검증)** |
| 오류 이력 | docs/errors.md | 수리공 전속 |
| Minor 누적 | docs/review-notes.md | 개발자(쌓기)·정리담당(소거) |
| 확장 제안 | docs/roadmap.md | 개척자 전속 |
| **진행 상태·재개 정보** | **docs/state.json** | 모든 페르소나 (바통터치 시) |

state.json은 "지금 어디인가"만 담는다. 산출물 본문은 각 문서가 진실이다.

> **`project.diagnostic` (선택 필드 — 메타·진단 프로젝트 전용)**: 평소 `null`. `/아이디어 진단`으로 착수한 프로젝트만 `{ "purpose": "스킬 진단", "secondary_plan": "...", "gap_log": "docs/skill-gap-log.md" }` 식으로 채운다. 일반 프로젝트는 비워 둔다(없어도 무방). (carelog 교훈 — 임의 추가하던 필드를 표준 선택 필드로 수용)

## status 전환 규칙

```
IDLE → PLAN → DESIGN → CODE → REVIEW → TEST → SHIP → DONE → ARCHIVED
{any} → SUSPENDED → (해당 단계로 복귀)
REVIEW(일치율<90%) → CODE / TEST(버그) → CODE
DONE → ARCHIVED (/결산 — 명세 동결+재현 백업으로 프로젝트 닫기. s14)
DONE 또는 ARCHIVED → PLAN (v2 시작 시 — 새 사이클, meta.session_count 증가)
```

## suspend_reason별 재개

| 값 | 재개 방법 |
|----|----------|
| rate_limit | watcher.ps1이 resume_at에 "/이어서" 자동 재실행. resume_at: 한도 메시지에서 추출, 실패 시 +5시간 (Free: +1시간) |
| context_limit | context_summary 기반 재개 (브리핑에 "요약 기반"을 명시) |
| manual | 사용자 "/이어서" |
