// src/features/settings/components/HolidayApiKeySection.tsx
// 공휴일 관리의 공공데이터포털 API 키 칸 — 저장된 키는 **보여 주지 않고** 저장 여부만 알린다(B5-027).
// 예전에는 관리자 브라우저가 settings/apiConfig를 직접 읽어 키 원문을 입력칸에 채웠다. 지금은 서버가 저장 여부만 알려 주고
// (`GET /api/holidays/api-key`), 입력칸은 새 키를 넣을 때만 쓴다. 저장은 그대로 서버 경계(`PUT /api/holidays`)다.
"use client";
import { useState } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { saveApiKey } from "@/services/holiday.service";

/**
 * 저장된 API 키의 상태. 확인하지 못했으면(`unknown`) 불러오기는 막지 않는다 — 키가 없으면 서버가 실패로 알린다.
 */
export type HolidayApiKeyStatus = "loading" | "saved" | "missing" | "unknown";

const KEY_STATUS_TEXT: Record<HolidayApiKeyStatus, string> = {
  loading: "저장된 키를 확인하는 중입니다.",
  saved: "저장된 키가 있습니다. 키는 화면에 보이지 않습니다. 바꿀 때만 새 키를 넣고 저장하세요.",
  missing: "저장된 키가 없습니다. 인증키를 넣고 저장하세요.",
  unknown: "저장된 키가 있는지 확인하지 못했습니다. 새 키를 저장하거나 불러오기를 눌러 보세요.",
};

interface Props {
  status: HolidayApiKeyStatus;
  /** 새 키를 저장했을 때 — 공휴일 관리가 불러오기를 연다. */
  onSaved: () => void;
}

export function HolidayApiKeySection({ status, onSaved }: Props) {
  /** 새로 저장할 키(입력칸). 저장된 키는 읽어 오지 않는다. */
  const [apiKey, setApiKey] = useState("");

  const handleSave = async () => {
    const key = apiKey.trim();
    if (!key) return;
    try {
      await saveApiKey(key);
      setApiKey("");
      onSaved();
      toast.success("API 키가 저장됐습니다.");
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  };

  return (
    <div className="bg-muted/50 rounded-xl p-4 space-y-3 border border-border">
      <div className="flex items-center gap-2">
        <svg className="w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
        </svg>
        <span className="text-sm font-medium text-foreground">공공데이터포털 API 키</span>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={status === "saved" ? "새 인증키 입력(바꿀 때만)" : "인증키 입력"}
          aria-label="공공데이터포털 API 키"
          autoComplete="off"
          className="settings-input flex-1 font-mono text-xs"
        />
        <Button size="sm" onClick={handleSave} disabled={apiKey.trim() === ""}>저장</Button>
      </div>
      <p className="text-xs text-foreground" role="status">{KEY_STATUS_TEXT[status]}</p>
      <p className="text-xs text-muted-foreground">
        <a href="https://data.go.kr" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">data.go.kr</a>
        {" "}에서 한국천문연구원_특일정보 API 인증키를 발급받으세요
      </p>
    </div>
  );
}
