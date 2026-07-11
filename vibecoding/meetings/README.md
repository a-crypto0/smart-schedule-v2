# 회의록 저장소

## 디렉토리 구조
```
meetings/
├── README.md           ← 이 파일
├── _templates/         ← 회의록 양식
│   ├── kickoff.md
│   ├── checkpoint.md
│   └── approval.md
└── {프로젝트명}/       ← 프로젝트별 실제 회의록
    ├── 2025-01-15-kickoff.md
    ├── 2025-01-20-checkpoint.md
    └── 2025-01-25-approval.md
```

## 회의 간 연결 흐름
```
kickoff 회의록
    ↓ (완료 기준·방향성 정의)
checkpoint 회의록 (kickoff 참조 필수)
    ↓ (이탈 여부 확인·조정)
approval 회의록 (kickoff + checkpoint 전체 참조 필수)
    ↓
배포 결정
```

## 핵심 원칙
- 회의록 없이 결재 없음
- 각 회의록은 이전 회의록의 결정사항을 기준으로 평가
- 모든 반론은 대안과 함께 기록
- 사용자 대표 의견은 투표권 없어도 반드시 기재
