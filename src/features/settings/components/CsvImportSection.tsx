// src/features/settings/components/CsvImportSection.tsx
// 관리 화면의 'CSV 일괄 등록' 접힘 블록 — 계정·대상자·패턴 세 화면이 같은 틀을 복사해 두던 것을 모았다(A6-074).
// 처음엔 접혀 있다(목록을 먼저 보이게). 펼치면 템플릿 다운로드·파일 선택·오류 목록이 있고, 파일을 고르면
// "N개 ○○ 준비됨:" 미리보기(내용은 화면마다 다르다 — children)와 일괄 등록·취소 단추가 나온다.
// 파일 입력은 ref로 다룬다 — 예전에는 `document.querySelector('input[type="file"]')`로 찾아 다른 입력을 비울 수 있었다.
"use client";
import { useRef, useState, type ChangeEvent, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { CsvErrorList } from "@/components/ui/CsvErrorList";
import type { ParseError } from "@/domain/shared/csv/core";

/** 블록 색 — 대상자 화면만 초록 계열을 쓴다. */
const TONES = {
  primary: {
    box: "bg-primary/5 border-primary/20",
    link: "text-primary",
    file: "file:bg-primary file:text-primary-foreground",
  },
  emerald: {
    box: "bg-emerald-50/50 border-emerald-200/50",
    link: "text-emerald-600",
    file: "file:bg-emerald-600 file:text-white",
  },
} as const;

interface Props {
  /** 오류 파일 이름·미리보기 문구의 명사 — "계정" · "대상자" · "패턴" */
  itemLabel: string;
  tone?: keyof typeof TONES;
  /** 템플릿 다운로드 위에 두는 안내(동명이인 규칙 등) */
  help?: ReactNode;
  errors: ParseError[];
  /** 준비된 행 수 — 0이면 미리보기와 등록 단추를 감춘다. */
  previewCount: number;
  /** 미리보기 상자 최대 높이(Tailwind 클래스) */
  previewMaxHeight?: string;
  /** 미리보기 본문(표·이름 칩) */
  children: ReactNode;
  importing: boolean;
  onDownloadTemplate: () => void;
  onFileSelect: (event: ChangeEvent<HTMLInputElement>) => void;
  onImport: () => void;
  /** 미리보기·오류를 비운다. 파일 입력은 이 블록이 비운다. */
  onCancel: () => void;
  /** 등록을 마친 뒤 부르는 쪽이 파일 입력을 비울 때 넘긴다. 없으면 블록 안에서만 쓴다. */
  inputRef?: RefObject<HTMLInputElement>;
}

export function CsvImportSection({
  itemLabel,
  tone = "primary",
  help,
  errors,
  previewCount,
  previewMaxHeight = "max-h-40",
  children,
  importing,
  onDownloadTemplate,
  onFileSelect,
  onImport,
  onCancel,
  inputRef,
}: Props) {
  const [open, setOpen] = useState(false);
  const ownInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = inputRef ?? ownInputRef;
  const colors = TONES[tone];

  const cancel = () => {
    onCancel();
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        aria-expanded={open}
      >
        <svg className={`w-4 h-4 transition-transform ${open ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
        CSV 일괄 등록
      </button>
      {open && (
        <div className={`mt-2 rounded-xl p-4 space-y-3 border ${colors.box}`}>
          {help}
          <div className="flex items-center justify-end">
            <button type="button" onClick={onDownloadTemplate} className={`text-xs hover:underline font-medium ${colors.link}`}>
              템플릿 다운로드
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={onFileSelect}
            className={`settings-input text-sm file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:cursor-pointer ${colors.file}`}
          />

          <CsvErrorList errors={errors} fileLabel={itemLabel} />

          {previewCount > 0 && (
            <>
              <div className={`bg-card border border-border rounded-lg p-3 overflow-y-auto ${previewMaxHeight}`}>
                <p className="text-xs font-medium text-foreground mb-2">{previewCount}개 {itemLabel} 준비됨:</p>
                {children}
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={onImport} disabled={importing}>
                  {importing ? "등록 중..." : "일괄 등록"}
                </Button>
                <Button size="sm" variant="secondary" onClick={cancel}>
                  취소
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
