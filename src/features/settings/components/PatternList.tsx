// src/features/settings/components/PatternList.tsx
"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { SettingsPanelHeader } from "@/features/settings/components/SettingsPanelHeader";
import { useCsvPreview } from "@/features/settings/hooks/useCsvPreview";
import { CsvImportSection } from "@/features/settings/components/CsvImportSection";
import { PatternModal } from "./PatternModal";
import { subscribePatterns, togglePatternActive, savePattern } from "@/services/pattern.service";
import { subscribeClientsForUser } from "@/services/client.service";
import { subscribeWorkers } from "@/services/worker-directory.service";
import { useAuth } from "@/lib/auth-context";
import { getAssignedClients } from "@/domain/access/permissions";
import { hasRole } from "@/domain/access/roles";
import { WEEKDAY_LABELS } from "@/constants";
import { parsePatternsFromCSV, generatePatternTemplate, type ParsedPattern } from "@/domain/voucher/patternCsv";
import { CSV_HOMONYM_HELP } from "@/domain/shared/csv/core";
import { buildPersonNameMap, withCurrentWorkerNames } from "@/domain/shared/personName";
import {
  PATTERN_HOLIDAY_POLICIES, PATTERN_HOLIDAY_POLICY_TABLE, resolvePatternHolidayPolicy,
} from "@/domain/voucher/patternHolidayPolicy";
import toast from "react-hot-toast";
import type { Pattern, Client, Worker } from "@/types";
import { downloadTextFile } from "@/utils/downloadTextFile";
import { serviceDisplay } from "@/domain/service/serviceRegistry";

const SERVICE_ORDER: Record<string, number> = {
  "활동지원": 1,
  "주간활동": 2,
  "장기요양": 3,
};

export function PatternList() {
  const { user, isAdmin } = useAuth();
  const [rawPatterns, setPatterns] = useState<Pattern[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [editTarget, setEditTarget] = useState<Pattern | null | "new">(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const { csvPreview, setCSVPreview, csvErrors, setCSVErrors, csvImporting, setCSVImporting, handleCSVFileSelect } =
    useCsvPreview<ParsedPattern>((text) => parsePatternsFromCSV(text, clients, workers), "패턴");
  const csvInputRef = useRef<HTMLInputElement>(null);
  // 인력 이름은 저장 때의 사본 — 목록은 현재 이름(디렉터리에 없는 사용 중지 인력은 사본, 설계 D3-04·domain/shared/personName.ts).
  const patterns = useMemo(() => withCurrentWorkerNames(rawPatterns, buildPersonNameMap(workers)), [rawPatterns, workers]);

  // ⚠️ 무필터 `subscribeClients`를 쓰면 rules상 staff에게 **쿼리 전체가 거부된다**
  // (Firestore는 한 문서라도 걸리면 전체를 거부한다). ClientList와 같은 스코프 구독을 쓴다.
  useEffect(() => subscribeClientsForUser(user, setClients), [user]);

  // clients 배열 identity가 아니라 담당 대상자 목록의 "내용"으로 재구독을 판단한다.
  // (identity를 쓰면 대상자 스냅샷마다 패턴 전량 + 인력 ~130건을 다시 읽는다.)
  const admin = isAdmin();
  const assignedClientIdsKey = admin
    ? ""
    : getAssignedClients(user, clients).map((c) => c.id).sort().join(",");

  useEffect(() => {
    const assignedClients = admin ? [] : assignedClientIdsKey.split(",").filter(Boolean);
    const unsubs = [
      // 패턴은 admin(전체) 또는 staff(담당)만 조회 가능
      subscribePatterns(setPatterns, admin ? undefined : { role: "staff", assignedClients }),
      subscribeWorkers((all) => setWorkers(all.filter((w) => hasRole(w, "worker"))), { usersFallback: admin }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [admin, assignedClientIdsKey]);

  useEffect(() => {
    const saved = localStorage.getItem("patternGroupState");
    if (saved) {
      try {
        setExpandedGroups(JSON.parse(saved));
      } catch {
        // ignore parse errors
      }
    }
  }, []);

  const toggleGroupExpanded = (clientId: string) => {
    const updated = { ...expandedGroups, [clientId]: !expandedGroups[clientId] };
    setExpandedGroups(updated);
    localStorage.setItem("patternGroupState", JSON.stringify(updated));
  };

  const handleCSVImport = async () => {
    if (csvPreview.length === 0) return;
    setCSVImporting(true);
    let successCount = 0;
    let failCount = 0;

    for (const p of csvPreview) {
      const client = clients.find((c) => c.name === p.clientName);
      const worker = workers.find((w) => w.name === p.workerName);
      if (!client || !worker) { failCount++; continue; }
      try {
        await savePattern({
          clientId: client.id,
          clientName: client.name,
          workerId: worker.id,
          workerName: worker.name,
          dayOfWeek: p.dayOfWeek,
          service: p.service,
          startTime: p.startTime,
          endTime: p.endTime,
          holidayPolicy: p.holidayPolicy,
          isOvernightEnd: p.isOvernightEnd,
          note: p.note,
          isActive: true,
        });
        successCount++;
      } catch {
        failCount++;
      }
    }

    setCSVImporting(false);
    setCSVPreview([]);
    setCSVErrors([]);
    if (csvInputRef.current) csvInputRef.current.value = "";

    if (successCount > 0) toast.success(`${successCount}개의 패턴이 등록됐습니다.`);
    if (failCount > 0) toast.error(`${failCount}개의 패턴 등록에 실패했습니다.`);
  };

  // 파일 입력은 CsvImportSection이 비운다.
  const handleCSVCancel = () => {
    setCSVPreview([]);
    setCSVErrors([]);
  };

  const downloadTemplate = () => {
    downloadTextFile(generatePatternTemplate(), "pattern_template.csv");
  };

  const handleToggle = async (p: Pattern) => {
    if (!user) return;
    try {
      await togglePatternActive(p.id, !p.isActive);
    } catch {
      toast.error("변경 중 오류가 발생했습니다.");
    }
  };

  const grouped = patterns.reduce((acc, p) => {
    if (!acc[p.clientId]) acc[p.clientId] = [];
    acc[p.clientId].push(p);
    return acc;
  }, {} as Record<string, Pattern[]>);

  Object.keys(grouped).forEach((clientId) => {
    grouped[clientId].sort((a, b) => {
      const aOrder = SERVICE_ORDER[a.service] ?? 999;
      const bOrder = SERVICE_ORDER[b.service] ?? 999;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return 0;
    });
  });

  const sortedGroupKeys = Object.keys(grouped).sort((a, b) => {
    const clientA = clients.find((c) => c.id === a);
    const clientB = clients.find((c) => c.id === b);
    const nameA = clientA?.name || "";
    const nameB = clientB?.name || "";
    return nameA.localeCompare(nameB, "ko");
  });

  const totalPatterns = patterns.length;
  const activePatterns = patterns.filter(p => p.isActive).length;

  return (
    <div className="space-y-6">
      <SettingsPanelHeader
        title="반복 패턴"
        description={`총 ${totalPatterns}개 패턴 (활성 ${activePatterns}개)`}
        actions={
          <Button size="sm" onClick={() => setEditTarget("new")}>
            + 패턴 추가
          </Button>
        }
      />

      {/* 만들기(여기)와 적용(근무표)이 분리되어 있음을 안내 — "만들었는데 근무표에 안 나옴" 혼란 방지 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2.5">
        <p className="text-sm text-blue-800">
          여기서 만든 패턴은 자동으로 근무가 되지 않습니다. <strong>근무표 › 이달 채우기 › 반복 패턴 적용</strong>에서 월을 정해 적용하면 근무가 생성됩니다.
        </p>
        <Link
          href="/calendar"
          className="shrink-0 inline-flex items-center min-h-[36px] px-3 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          근무표에서 적용하기 →
        </Link>
      </div>

      {/* CSV 일괄 등록 (기본 접힘 — 목록을 먼저 보이게) */}
      <CsvImportSection
        itemLabel="패턴"
        help={<PatternCsvHelp />}
        errors={csvErrors}
        previewCount={csvPreview.length}
        previewMaxHeight="max-h-48"
        importing={csvImporting}
        onDownloadTemplate={downloadTemplate}
        onFileSelect={handleCSVFileSelect}
        onImport={handleCSVImport}
        onCancel={handleCSVCancel}
        inputRef={csvInputRef}
      >
        <table className="text-xs w-full">
          <thead className="border-b">
            <tr className="text-muted-foreground">
              <th className="px-2 py-1 text-left">대상자</th>
              <th className="px-2 py-1 text-left">요일</th>
              <th className="px-2 py-1 text-left">서비스</th>
              <th className="px-2 py-1 text-left">지원인력</th>
              <th className="px-2 py-1 text-left">시간</th>
              <th className="px-2 py-1 text-left">옵션</th>
            </tr>
          </thead>
          <tbody>
            {csvPreview.map((p, i) => (
              <tr key={i} className="border-b border-border/50">
                <td className="px-2 py-1.5">{p.clientName}</td>
                <td className="px-2 py-1.5 text-muted-foreground">
                  {p.dayOfWeek.map((d) => WEEKDAY_LABELS[d]).join("")}
                </td>
                <td className="px-2 py-1.5">{p.service}</td>
                <td className="px-2 py-1.5 text-muted-foreground">{p.workerName}</td>
                <td className="px-2 py-1.5">{p.startTime}~{p.endTime}</td>
                <td className="px-2 py-1.5 text-muted-foreground text-xs">
                  {csvPreviewOptions(p)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CsvImportSection>

      {patterns.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center border border-dashed border-border rounded-xl">
          <svg className="w-12 h-12 text-muted-foreground/30 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <p className="text-sm text-muted-foreground">등록된 패턴이 없습니다</p>
          <p className="text-xs text-muted-foreground/70 mt-1">패턴을 추가하여 자동으로 근무를 생성하세요</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedGroupKeys.map((clientId) => {
            const groupPatterns = grouped[clientId];
            const client = clients.find((c) => c.id === clientId);
            const clientName = client?.name || groupPatterns[0]?.clientName || "미정";
            const isExpanded = expandedGroups[clientId] !== false;
            const patternCount = groupPatterns.length;
            const activeCount = groupPatterns.filter(p => p.isActive).length;
            const uniqueServices = [...new Set(groupPatterns.map((p) => p.service))];

            return (
              <div key={clientId} className="rounded-xl border border-border overflow-hidden bg-card">
                <button
                  onClick={() => toggleGroupExpanded(clientId)}
                  className="w-full bg-muted/50 hover:bg-muted px-4 py-3 transition-colors text-left"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-5 h-5 inline-flex items-center justify-center text-muted-foreground transition-transform duration-200 ${
                        isExpanded ? "" : "-rotate-90"
                      }`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </span>
                    <span className="font-medium text-foreground">{clientName}</span>
                    <span className="text-xs text-muted-foreground">
                      {patternCount}개 패턴 ({activeCount}개 활성)
                    </span>
                  </div>
                  {/* 펼치지 않아도 어떤 서비스 패턴이 있는지 한눈에 */}
                  {uniqueServices.length > 0 && (
                    <div className="mt-1.5 ml-8 flex flex-wrap gap-1">
                      {uniqueServices.map((s) => (
                        <span
                          key={s}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs text-foreground"
                        >
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: serviceDisplay(s).color }} />
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
                {isExpanded && (
                  <ul className="divide-y divide-border">
                    {groupPatterns.map((p) => (
                      <li
                        key={p.id}
                        className={`flex items-center justify-between px-4 py-3 ${
                          p.isActive ? "bg-card" : "bg-muted/30 opacity-60"
                        }`}
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <div className="flex gap-0.5 shrink-0">
                            {(Array.isArray(p.dayOfWeek) ? p.dayOfWeek : [p.dayOfWeek]).map((d) => (
                              <span
                                key={d}
                                className={`w-6 h-6 flex items-center justify-center text-xs font-bold rounded-full ${
                                  d === 0 
                                    ? "bg-red-100 text-red-600" 
                                    : d === 6 
                                      ? "bg-blue-100 text-blue-600" 
                                      : "bg-primary/10 text-primary"
                                }`}
                              >
                                {WEEKDAY_LABELS[d]}
                              </span>
                            ))}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate text-sm">{p.service}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              {p.workerName} · {p.startTime}~{p.endTime}
                              {resolvePatternHolidayPolicy(p) === "exclude" && (
                                <span className="ml-1 text-amber-600">· {PATTERN_HOLIDAY_POLICY_TABLE.exclude.label}</span>
                              )}
                              {resolvePatternHolidayPolicy(p) === "only" && (
                                <span className="ml-1 text-emerald-600">· {PATTERN_HOLIDAY_POLICY_TABLE.only.label}</span>
                              )}
                              {p.isOvernightEnd && (
                                <span className="ml-1 text-purple-600">· 익일 종료</span>
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 ml-3 shrink-0">
                          <button
                            onClick={() => handleToggle(p)}
                            className={`text-xs px-2.5 py-1 rounded-full border transition-all duration-200 ${
                              p.isActive
                                ? "border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                                : "border-border text-muted-foreground hover:bg-muted"
                            }`}
                          >
                            {p.isActive ? "활성" : "비활성"}
                          </button>
                          <button
                            onClick={() => setEditTarget(p)}
                            className="text-xs text-primary hover:underline font-medium"
                          >
                            수정
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editTarget !== null && (
        <PatternModal
          pattern={editTarget === "new" ? null : editTarget}
          clients={clients}
          workers={workers}
          user={user}
          onClose={() => setEditTarget(null)}
        />
      )}
    </div>
  );
}

/** CSV 일괄 등록 안내 — 공휴일 칸의 말은 패턴 창 라벨 그대로다(`PATTERN_HOLIDAY_POLICY_TABLE`). */
function PatternCsvHelp() {
  const labels = PATTERN_HOLIDAY_POLICIES.map((policy) => `'${PATTERN_HOLIDAY_POLICY_TABLE[policy].label}'`).join("·");
  return (
    <p className="text-xs text-muted-foreground leading-relaxed">
      공휴일 칸에는 {labels} 중 하나를, 자정을 넘기는 패턴은 익일종료 칸에 &apos;예&apos;를 적습니다(비우면 요일대로·아니오).
      시각은 엑셀이 9:00처럼 앞자리 0을 빼도 됩니다. {CSV_HOMONYM_HELP}
    </p>
  );
}

/** 미리보기 '옵션' 칸 — 요일대로가 아닌 공휴일 처리와 익일 종료. */
function csvPreviewOptions(p: ParsedPattern): string {
  return [p.holidayPolicy !== "include" && PATTERN_HOLIDAY_POLICY_TABLE[p.holidayPolicy].label, p.isOvernightEnd && "익일 종료"]
    .filter(Boolean)
    .join(" · ");
}
