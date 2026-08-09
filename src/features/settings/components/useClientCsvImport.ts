// src/features/settings/components/useClientCsvImport.ts
// ClientList의 CSV 대량 등록 로직(파싱 미리보기 → 배치 등록 → 템플릿 다운로드)을
// 분리한 훅. 동작은 ClientList에 있던 구현을 그대로 옮긴 것이다.
"use client";
import { useState } from "react";
import { saveClientsBatch } from "@/services/settings.service";
import { parseClientsFromCSV, generateClientTemplate, type ParsedClient } from "@/domain/shared/csv/clients";
import type { ParseError } from "@/domain/shared/csv/core";
import toast from "react-hot-toast";
import type { Client } from "@/types";

export function useClientCsvImport(clients: Client[]) {
  const [csvPreview, setCSVPreview] = useState<ParsedClient[]>([]);
  const [csvErrors, setCSVErrors] = useState<ParseError[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);

  const clearCsv = () => {
    setCSVPreview([]);
    setCSVErrors([]);
  };

  const handleCSVFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const existingNames = clients.map((c) => c.name);
      const { valid, errors } = parseClientsFromCSV(text, existingNames);
      setCSVPreview(valid);
      setCSVErrors(errors);

      if (errors.length === 0 && valid.length > 0) {
        toast.success(`${valid.length}개의 대상자가 준비되었습니다.`);
      }
    } catch {
      toast.error("CSV 파일을 읽을 수 없습니다.");
    }
  };

  const handleCSVImport = async () => {
    if (csvPreview.length === 0) {
      toast.error("가져올 대상자가 없습니다.");
      return;
    }

    setCSVImporting(true);
    let successCount = 0;
    let failedCount = 0;

    // N명 = N회 왕복이던 순차 저장을 서버 배치(청크당 트랜잭션 1회)로 전환.
    // 청크 단위 전부-아니면-전무 — 실패 청크의 인원수만큼 실패로 집계된다.
    const BATCH_SIZE = 200;
    for (let start = 0; start < csvPreview.length; start += BATCH_SIZE) {
      const chunk = csvPreview.slice(start, start + BATCH_SIZE);
      try {
        await saveClientsBatch(chunk.map((client) => ({
          data: { name: client.name, assignedStaffIds: [], isActive: true },
        })));
        successCount += chunk.length;
      } catch {
        failedCount += chunk.length;
      }
    }

    setCSVImporting(false);
    clearCsv();
    (document.querySelector('input[type="file"][data-csv-client]') as HTMLInputElement).value = "";

    toast.success(`${successCount}개의 대상자가 추가되었습니다.`);
    if (failedCount > 0) {
      toast.error(`${failedCount}개의 대상자 추가에 실패했습니다.`);
    }
  };

  const downloadTemplate = () => {
    const template = generateClientTemplate();
    const blob = new Blob([template], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "client_template.csv";
    link.click();
  };

  return { csvPreview, csvErrors, csvImporting, clearCsv, handleCSVFileSelect, handleCSVImport, downloadTemplate };
}
