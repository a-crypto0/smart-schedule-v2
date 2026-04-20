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

  return (
    <section className="space-y-6">
      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">공공데이터포털 API 키</h3>
        <div className="flex gap-2">
          <input
            type="text"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="인증키 입력"
            className="flex-1 border rounded px-3 py-1.5 text-sm font-mono"
          />
          <Button size="sm" onClick={handleSaveKey}>저장</Button>
        </div>
        <p className="text-xs text-gray-400 mt-1">
          data.go.kr → 한국천문연구원_특일정보 API 인증키
        </p>
      </div>

      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">공휴일 불러오기</h3>
        <div className="flex gap-2 items-center">
          <input
            type="number"
            value={fetchYear}
            onChange={(e) => setFetchYear(Number(e.target.value))}
            className="w-24 border rounded px-2 py-1.5 text-sm"
            min={2020} max={2030}
          />
          <span className="text-sm text-gray-600">년</span>
          <Button size="sm" onClick={handleFetch} disabled={loading}>
            {loading ? "불러오는 중..." : "불러오기"}
          </Button>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">수동 추가</h3>
        <div className="flex gap-2">
          <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className="border rounded px-2 py-1.5 text-sm" />
          <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="공휴일명" className="flex-1 border rounded px-2 py-1.5 text-sm" />
          <Button size="sm" onClick={handleAdd}>추가</Button>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
          등록된 공휴일 ({holidays.length}건)
        </h3>
        <ul className="space-y-1 max-h-64 overflow-y-auto">
          {sorted.map((h) => (
            <li key={h.date} className="flex items-center justify-between text-sm py-1 border-b border-gray-100 last:border-0">
              <span className="text-gray-600">{h.date}</span>
              <span className="flex-1 ml-3 text-gray-800">
                {h.name}
                {h.isManual && <span className="ml-1 text-xs text-gray-400">(수동)</span>}
              </span>
              <button onClick={() => handleDelete(h.date)} className="text-xs text-red-400 hover:text-red-600">삭제</button>
            </li>
          ))}
          {holidays.length === 0 && (
            <li className="text-xs text-gray-400 py-4 text-center">등록된 공휴일이 없습니다.</li>
          )}
        </ul>
      </div>
    </section>
  );
}
