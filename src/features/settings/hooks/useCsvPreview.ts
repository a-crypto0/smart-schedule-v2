// src/features/settings/hooks/useCsvPreview.ts
// CSV 대량 등록의 "파일 선택 → 파싱 → 미리보기/오류" 단계.
//
// 계정·대상자·패턴 세 화면이 같은 핸들러를 각자 들고 있었다(파서 이름과 명사만 달랐다).
// 등록(handleCSVImport)은 화면마다 저장 방식이 달라 각자 남긴다 — 여기 있는 것은
// 세 곳이 글자까지 같았던 부분뿐이다.
"use client";
import { useCallback, useState, type ChangeEvent } from "react";
import toast from "react-hot-toast";
import type { ParseError } from "@/domain/shared/csv/core";

export interface CsvParseResult<T> {
  valid: T[];
  errors: ParseError[];
}

/**
 * 주격 조사 — 받침이 있으면 "이", 없으면 "가".
 * 한글 음절은 U+AC00부터 초성·중성·종성 순으로 배열돼 (코드 − 0xAC00) % 28이 종성 인덱스다.
 * (계정 → 이 / 대상자 → 가 / 패턴 → 이)
 */
export function subjectParticle(noun: string): "이" | "가" {
  const last = noun.codePointAt(noun.length - 1) ?? 0;
  if (last < 0xac00 || last > 0xd7a3) return "가"; // 한글 음절이 아니면 받침 판정 불가
  return (last - 0xac00) % 28 === 0 ? "가" : "이";
}

export function useCsvPreview<T>(
  parse: (text: string) => CsvParseResult<T>,
  /** 성공 토스트에 쓸 명사 — "계정" · "대상자" · "패턴" */
  itemLabel: string,
) {
  const [csvPreview, setCSVPreview] = useState<T[]>([]);
  const [csvErrors, setCSVErrors] = useState<ParseError[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);

  const clearCsv = useCallback(() => {
    setCSVPreview([]);
    setCSVErrors([]);
  }, []);

  const handleCSVFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const { valid, errors } = parse(await file.text());
      setCSVPreview(valid);
      setCSVErrors(errors);
      if (errors.length === 0 && valid.length > 0) {
        toast.success(`${valid.length}개의 ${itemLabel}${subjectParticle(itemLabel)} 준비되었습니다.`);
      }
    } catch {
      toast.error("CSV 파일을 읽을 수 없습니다.");
    }
  };

  return {
    csvPreview, setCSVPreview,
    csvErrors, setCSVErrors,
    csvImporting, setCSVImporting,
    clearCsv, handleCSVFileSelect,
  };
}
