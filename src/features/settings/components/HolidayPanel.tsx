// src/features/settings/components/HolidayPanel.tsx
"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import {
  getApiKey, saveApiKey, subscribeHolidaysByYear,
  fetchAndSaveHolidays, addHoliday, deleteHoliday, HolidayImportError,
} from "@/services/holiday.service";
import toast from "react-hot-toast";
import type { Holiday } from "@/types";

/**
 * 가산은 근무를 **저장할 때** 그때의 공휴일로 계산해 근무 문서에 넣는다(`/api/schedules`).
 * 그래서 공휴일을 추가·삭제·불러와도 이미 저장된 근무의 가산(현황 표의 사용 시간·달력 표시)은
 * 그대로다 — 예전 화면은 "자동 가산"이라고만 써서 관리자가 다시 저장할 이유를 몰랐다(A6-006).
 * 급여·자부담 정산은 공휴일을 다시 읽어 계산하므로 바로 반영된다.
 * 절차는 `docs/development/operations-scenarios.md` 시나리오 6.
 */
const RESAVE_HINT = "이미 저장된 근무의 가산은 바뀌지 않습니다 — 그 날짜 근무를 근무 창에서 다시 저장하면 새로 계산됩니다.";
/** 성공 토스트지만 할 일(다시 저장)이 담겨 있어 기본 2초보다 오래 띄운다. */
const NOTICE_DURATION = 8000;

/** 바뀐 날짜를 3개까지 보여 주고 나머지는 건수로 줄인다 — 첫 불러오기는 전부(≈17건)가 바뀐다. */
function formatDates(dates: string[]): string {
  const sorted = [...dates].sort();
  const shown = sorted.slice(0, 3).join(", ");
  return sorted.length > 3 ? `${shown} 외 ${sorted.length - 3}건` : shown;
}

export function HolidayPanel() {
  const [apiKey, setApiKey] = useState("");
  const [savedKey, setSavedKey] = useState("");
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [fetchYear, setFetchYear] = useState(new Date().getFullYear());
  const [viewYear, setViewYear] = useState(new Date().getFullYear());
  const [loading, setLoading] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [newName, setNewName] = useState("");

  useEffect(() => { getApiKey().then((k) => { setApiKey(k); setSavedKey(k); }); }, []);

  // 한 번에 한 연도만 구독한다 — 전체 컬렉션 구독은 운영 연차가 쌓일수록 읽기량이
  // 선형으로 늘어난다(연도 선택으로 과거 연도도 그대로 조회·삭제할 수 있다).
  useEffect(() => subscribeHolidaysByYear(viewYear, setHolidays), [viewYear]);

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
    const year = fetchYear;
    try {
      const { count, changedDates } = await fetchAndSaveHolidays(year);
      // 불러온 해를 목록에 바로 보여 준다 — 보기 연도가 따로 놀면 다른 해를 불러와도 목록이 그대로라
      // 불러오기가 안 된 것처럼 보였다.
      setViewYear(year);
      if (count === 0) {
        // 12개월이 모두 응답했는데 0건이면 아직 발표 전이거나 응답이 비정상이다. 성공으로 보이면 안 된다.
        toast.error(`${year}년 공휴일을 찾지 못해 아무것도 저장하지 않았습니다. 아직 발표되지 않은 해인지 확인해주세요.`);
      } else if (changedDates.length === 0) {
        toast.success(`${year}년 공휴일 ${count}건을 확인했습니다. 이미 저장된 것과 같아 바뀐 것이 없습니다.`);
      } else {
        toast.success(
          `${year}년 공휴일 ${count}건을 확인하고 ${changedDates.length}건을 새로 저장했습니다(${formatDates(changedDates)}). ${RESAVE_HINT}`,
          { duration: NOTICE_DURATION },
        );
      }
    } catch (error) {
      if (error instanceof HolidayImportError) {
        const allFailed = error.failedMonths.length === 12;
        toast.error(allFailed
          ? `${year}년 공휴일을 한 달도 불러오지 못해 아무것도 저장하지 않았습니다. API 키가 맞는지 확인해주세요.`
          : `${year}년 ${error.failedMonths.join("·")}월 공휴일을 불러오지 못해 아무것도 저장하지 않았습니다. 잠시 뒤 다시 불러와 주세요.`,
          { duration: NOTICE_DURATION });
      } else {
        toast.error("공휴일을 가져오는 중 오류가 발생했습니다. 아무것도 저장하지 않았습니다.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = async () => {
    if (!newDate || !newName.trim()) { toast.error("날짜와 이름을 입력해주세요."); return; }
    try {
      const changedDates = await addHoliday(newDate, newName.trim());
      setNewDate(""); setNewName("");
      if (changedDates.length === 0) toast.success("이미 같은 이름으로 등록된 공휴일입니다. 바뀐 것이 없습니다.");
      else toast.success(`${newDate} 공휴일이 추가됐습니다. ${RESAVE_HINT}`, { duration: NOTICE_DURATION });
    } catch {
      toast.error("추가 중 오류가 발생했습니다.");
    }
  };

  const handleDelete = async (holiday: Holiday) => {
    // 작은 글자 링크 한 번으로 주거코치 유급휴일수당과 모든 대상자의 휴일 가산이 바뀐다 — 날짜·이름을 보여 묻는다.
    if (!confirm(`${holiday.date} ${holiday.name}을(를) 공휴일에서 삭제할까요?\n${RESAVE_HINT}`)) return;
    try {
      await deleteHoliday(holiday.date);
      toast.success(`${holiday.date} ${holiday.name}을(를) 삭제했습니다. ${RESAVE_HINT}`, { duration: NOTICE_DURATION });
    } catch {
      toast.error("삭제 중 오류가 발생했습니다.");
    }
  };

  // 선택 연도만 구독하므로 목록은 그 연도 것뿐이다 — 올해·다른 해로 다시 나누지 않는다.
  const sorted = [...holidays].sort((a, b) => a.date.localeCompare(b.date));
  const currentYear = new Date().getFullYear();
  const viewYearOptions = Array.from({ length: 7 }, (_, index) => currentYear + 1 - index);

  return (
    <div className="space-y-6">
      {/* Header */}
      <SettingsPanelHeader
        title="공휴일 관리"
        description="공휴일은 달력에 표시되고, 앞으로 저장하는 근무의 휴일 가산과 급여·자부담 정산에 쓰입니다. 이미 저장된 근무의 가산은 바뀌지 않으니, 근무를 넣은 뒤 공휴일을 바꿨다면 그 날짜 근무를 근무 창에서 다시 저장하세요."
      />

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
        <div className="mb-2 flex items-center gap-2">
          <h4 className="settings-label">공휴일 ({sorted.length}건)</h4>
          <select
            value={viewYear}
            onChange={(e) => setViewYear(Number(e.target.value))}
            className="settings-select"
            aria-label="조회 연도"
          >
            {viewYearOptions.map((y) => (
              <option key={y} value={y}>{y}년</option>
            ))}
          </select>
        </div>
        {sorted.length > 0 ? (
          <ul className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {sorted.map((h) => (
              <li key={h.date} className="flex items-center justify-between px-4 py-2.5 bg-card hover:bg-muted/30 transition-colors">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-mono text-muted-foreground w-24">{h.date}</span>
                  <span className="text-sm text-foreground">{h.name}</span>
                  {h.isManual && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200">수동</span>
                  )}
                </div>
                <button 
                  onClick={() => handleDelete(h)}
                  className="text-xs text-destructive/70 hover:text-destructive transition-colors"
                  aria-label={`${h.date} ${h.name} 삭제`}
                >
                  삭제
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-center py-8 text-muted-foreground text-sm border border-dashed border-border rounded-xl">
            {viewYear}년에 등록된 공휴일이 없습니다
          </div>
        )}
      </div>
    </div>
  );
}
