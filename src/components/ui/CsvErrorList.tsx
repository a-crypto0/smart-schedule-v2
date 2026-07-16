// src/components/settings/CsvErrorList.tsx
// CSV 업로드 검증 오류 표시 — 화면에는 앞 5건만 보여주고,
// 6건 이상이면 전체 목록을 CSV 파일로 내려받을 수 있게 한다.
"use client";
import { generateParseErrorReport, type ParseError } from "@/domain/shared/csv-parser";

interface Props {
  errors: ParseError[];
  /** 다운로드 파일 이름 접두어 (예: "계정", "대상자", "패턴") */
  fileLabel: string;
}

export function CsvErrorList({ errors, fileLabel }: Props) {
  if (errors.length === 0) return null;

  const downloadReport = () => {
    const blob = new Blob([generateParseErrorReport(errors)], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${fileLabel}-오류목록.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="bg-destructive/10 border border-destructive/20 rounded-lg p-3">
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="text-xs font-medium text-destructive">검증 오류 {errors.length}건:</p>
        {errors.length > 5 && (
          <button
            type="button"
            onClick={downloadReport}
            className="text-xs font-medium text-destructive underline underline-offset-2 shrink-0"
          >
            오류 전체 다운로드
          </button>
        )}
      </div>
      <ul className="text-xs text-destructive/80 space-y-0.5">
        {errors.slice(0, 5).map((err, i) => (
          <li key={i}>줄 {err.lineNumber}: {err.errors.join(", ")}</li>
        ))}
        {errors.length > 5 && <li>... 외 {errors.length - 5}개 — 전체 목록은 &quot;오류 전체 다운로드&quot;로 확인하세요.</li>}
      </ul>
    </div>
  );
}
