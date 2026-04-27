// src/components/settings/HolidayPanel.tsx
"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  getApiKey, saveApiKey, subscribeHolidays,
  fetchAndSaveHolidays, addHoliday, deleteHoliday,
} from "@/services/holiday.service";
import toast from "react-hot-toast";
import type { Holiday } from "@/types";

export function HolidayPanel() {
  const [apiKey, setApiKey] = useState("");
  const [savedKey, setSavedKey] = useState("");
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [fetchYear, setFetchYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [newName, setNewName] = useState("");

  useEffect(() => {
    getApiKey().then((k) => { setApiKey(k); setSavedKey(k); });
    const unsub = subscribeHolidays(setHolidays);
    return unsub;
  }, []);

  const handleSaveKey = async () => {
    try {
      await saveApiKey(apiKey);
      setSavedKey(apiKey);
      toast.success("API 키가 저장됐습니다.");
    } catch {
      toast.error("저장 중 오류가 발생했습니다.");
    }
  };

  const handleFetch = async () => {
    if (!savedKey) { toast.error("API 키를 먼저 저장해주세요."); return; }
    setLoading(true);
    try {
      const count = await fetchAndSaveHolidays(fetchYear, savedKey);
      toast.success(`${fetchYear}년 공휴일 ${count}건을 가져왔습니다.`);
    } catch {
      toast.error("공휴일을 가져오는 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async () => {
    if (!newDate || !newName.trim()) { toast.error("날짜와 이름을 입력해주세요."); return; }
    try {
      await addHoliday(newDate, newName.trim());
      setNewDate(""); setNewName("");
      toast.success("공휴일이 추가됐습니다.");
    } catch {
      toast.error("추가 중 오류가 발생했습니다.");
    }
  };

  const handleDelete = async (date: string) => {
    try {
      await deleteHoliday(date);
      toast.success("삭제됐습니다.");
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  const sorted = [...holidays].sort((a, b) => a.date.localeCompare(b.date));
  const currentYear = new Date().getFullYear();
  const thisYearHolidays = sorted.filter(h => h.date.startsWith(String(currentYear)));
  const otherHolidays = sorted.filter(h => !h.date.startsWith(String(currentYear)));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h3 className="text-lg font-semibold text-foreground">공휴일 관리</h3>
        <p className="text-sm text-muted-foreground mt-0.5">
          공휴일을 등록하면 달력에 표시되고 근무 시간이 자동 가산됩니다
        </p>
      </div>

      {/* API Key Section */}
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
            placeholder="인증키 입력"
            className="settings-input flex-1 font-mono text-xs"
          />
          <Button size="sm" onClick={handleSaveKey}>저장</Button>
        </div>
        <p className="text-xs text-muted-foreground">
          <a href="https://data.go.kr" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">data.go.kr</a>
          {" "}에서 한국천문연구원_특일정보 API 인증키를 발급받으세요
        </p>
      </div>

      {/* Fetch Section */}
      <div className="bg-primary/5 rounded-xl p-4 border border-primary/20">
        <div className="flex items-center gap-2 mb-3">
          <svg className="w-5 h-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          <span className="text-sm font-medium text-foreground">공휴일 자동 불러오기</span>
        </div>
        <div className="flex gap-2 items-center">
          <select
            value={fetchYear}
            onChange={(e) => setFetchYear(Number(e.target.value))}
            className="settings-select"
          >
            {[currentYear - 1, currentYear, currentYear + 1].map(y => (
              <option key={y} value={y}>{y}년</option>
            ))}
          </select>
          <Button size="sm" onClick={handleFetch} disabled={loading || !savedKey}>
            {loading ? (
              <span className="flex items-center gap-1.5">
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                불러오는 중
              </span>
            ) : "불러오기"}
          </Button>
        </div>
      </div>

      {/* Manual Add */}
      <div className="bg-muted/50 rounded-xl p-4 border border-border">
        <div className="flex items-center gap-2 mb-3">
          <svg className="w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
          </svg>
          <span className="text-sm font-medium text-foreground">수동 추가</span>
        </div>
        <div className="flex gap-2">
          <input 
            type="date" 
            value={newDate} 
            onChange={(e) => setNewDate(e.target.value)} 
            className="settings-input w-40" 
          />
          <input 
            type="text" 
            value={newName} 
            onChange={(e) => setNewName(e.target.value)} 
            placeholder="공휴일명" 
            className="settings-input flex-1" 
          />
          <Button size="sm" onClick={handleAdd}>추가</Button>
        </div>
      </div>

      {/* Holiday List */}
      <div>
        <h4 className="settings-label mb-2">
          {currentYear}년 공휴일 ({thisYearHolidays.length}건)
        </h4>
        {thisYearHolidays.length > 0 ? (
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {thisYearHolidays.map((h) => (
              <li key={h.date} className="flex items-center justify-between px-4 py-2.5 bg-card hover:bg-muted/30 transition-colors">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-mono text-muted-foreground w-24">{h.date}</span>
                  <span className="text-sm text-foreground">{h.name}</span>
                  {h.isManual && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200">수동</span>
                  )}
                </div>
                <button 
                  onClick={() => handleDelete(h.date)} 
                  className="text-xs text-destructive/70 hover:text-destructive transition-colors"
                >
                  삭제
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-center py-8 text-muted-foreground text-sm border border-dashed border-border rounded-xl">
            등록된 공휴일이 없습니다
          </div>
        )}
      </div>

      {/* Other Years */}
      {otherHolidays.length > 0 && (
        <div>
          <h4 className="settings-label mb-2">기타 연도 ({otherHolidays.length}건)</h4>
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden max-h-40 overflow-y-auto">
            {otherHolidays.map((h) => (
              <li key={h.date} className="flex items-center justify-between px-4 py-2 bg-muted/30 text-sm">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-muted-foreground w-24">{h.date}</span>
                  <span className="text-foreground/70">{h.name}</span>
                </div>
                <button 
                  onClick={() => handleDelete(h.date)} 
                  className="text-xs text-destructive/50 hover:text-destructive transition-colors"
                >
                  삭제
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
