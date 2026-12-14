// src/features/settings/components/PayrollTables.tsx
// 급여 화면의 표 셋 — 급여 표(인력 × 급여 종류), 주거코치 월급여(8항목), 상세 기록. 금액은 모두 `applyPayrollRates` 한
// 계산에서 온다 — 급여 표의 주거코치 줄 = 주거코치 표의 총급여(설계 D6-09).
import { HOUSE_COACH_SHIFT_LABEL, houseCoachDayTypeLabel } from "@/constants";
import { payrollEntryAmount, type PayrollEntry, type PayrollPaySummary, type PayrollSummary } from "@/domain/payroll/payroll";
import type { CoachPayrollSummary } from "@/domain/payroll/coachPayroll";
import { parseRateInput, payRateKey, type RateSheetValues } from "@/domain/payroll/rateSheet";
import { round2 } from "@/domain/shared/rounding";

/**
 * 종류별 시급 칸의 자리표시 — 이 사람의 옛 시급(종류 없이 저장된 값 — 모든 종류의 기본값)이 있으면 그 값, 없으면 기본 시급.
 * 비워 두면 그 값이 적용된다는 뜻이다.
 */
function wagePlaceholder(rateInputs: Record<string, string>, workerId: string, defaultRate: number): string {
  const legacy = parseRateInput(rateInputs[workerId] ?? "");
  if (legacy !== null) return `이 사람 ${legacy.toLocaleString()}`;
  return defaultRate > 0 ? `기본 ${defaultRate.toLocaleString()}` : "시급";
}

export function PayrollPayTable({ pay, total, emptyText, rateInputs, onRateChange, defaultRate }: {
  pay: PayrollPaySummary;
  total: PayrollSummary["total"];
  emptyText: string;
  rateInputs: Record<string, string>;
  onRateChange: (key: string, value: string) => void;
  defaultRate: number;
}) {
  if (pay.rows.length === 0) {
    return (
      <div className="border border-border rounded-xl overflow-hidden">
        <div className="p-8 text-center text-sm text-muted-foreground">{emptyText}</div>
      </div>
    );
  }
  return (
    <div className="border border-border rounded-xl overflow-hidden">
      {/* 좁은 화면: 가로 스크롤 + 직원 열 고정 */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium sticky left-0 z-10 bg-muted">직원</th>
              <th className="px-3 py-2 text-left font-medium">급여 종류</th>
              <th className="px-3 py-2 text-right font-medium">건수</th>
              <th className="px-3 py-2 text-right font-medium">기본</th>
              <th className="px-3 py-2 text-right font-medium">연장</th>
              <th className="px-3 py-2 text-right font-medium">야간</th>
              <th className="px-3 py-2 text-right font-medium">휴일</th>
              <th className="px-3 py-2 text-right font-medium">지급환산</th>
              <th className="px-3 py-2 text-right font-medium">시급</th>
              <th className="px-4 py-2 text-right font-medium">월급</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pay.rows.map((row) => {
              const key = payRateKey(row.workerId, row.payType);
              const isCoach = row.payType === HOUSE_COACH_SHIFT_LABEL;
              return (
                <tr key={key} className="bg-card">
                  <td className="px-4 py-2 font-medium text-foreground sticky left-0 z-10 bg-card">{row.workerName}</td>
                  <td className="px-3 py-2 text-muted-foreground">{row.payType}</td>
                  <td className="px-3 py-2 text-right text-muted-foreground">{row.entryCount}</td>
                  <td className="px-3 py-2 text-right">{row.basicHours}h</td>
                  <td className="px-3 py-2 text-right">{row.overtimeBonusHours}h</td>
                  <td className="px-3 py-2 text-right">{row.nightBonusHours}h</td>
                  <td className="px-3 py-2 text-right">{row.holidayBonusHours}h</td>
                  <td className="px-3 py-2 text-right font-semibold text-foreground">{row.totalPayableHours}h</td>
                  <td className="px-3 py-2 text-right">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={rateInputs[key] ?? ""}
                      onChange={(e) => onRateChange(key, e.target.value)}
                      placeholder={wagePlaceholder(rateInputs, row.workerId, defaultRate)}
                      aria-label={`${row.workerName} ${row.payType} 시급`}
                      className="w-28 h-8 px-2 text-right text-sm bg-background border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    />
                  </td>
                  <td className="px-4 py-2 text-right font-semibold text-foreground whitespace-nowrap">
                    {row.monthlyPay.toLocaleString()}원
                    {isCoach && <span className="block text-xs font-normal text-muted-foreground">주거코치 표 8항목 합</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-muted font-semibold text-foreground">
              <td className="px-4 py-2.5 sticky left-0 z-10 bg-muted">합계</td>
              <td className="px-3 py-2.5" />
              <td className="px-3 py-2.5 text-right text-muted-foreground">{total.entryCount}</td>
              <td className="px-3 py-2.5 text-right">{total.basicHours}h</td>
              <td className="px-3 py-2.5 text-right">{total.overtimeBonusHours}h</td>
              <td className="px-3 py-2.5 text-right">{total.nightBonusHours}h</td>
              <td className="px-3 py-2.5 text-right">{total.holidayBonusHours}h</td>
              <td className="px-3 py-2.5 text-right">{total.totalPayableHours}h</td>
              <td className="px-3 py-2.5" />
              <td className="px-4 py-2.5 text-right text-primary whitespace-nowrap">{pay.totalPay.toLocaleString()}원</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

const COACH_PAY_COLUMNS = ["기본급", "연장", "야간", "휴일근로", "주휴", "유급휴일", "연차수당", "추가"] as const;

export function CoachPayrollTable({ coach }: { coach: CoachPayrollSummary }) {
  if (coach.rows.length === 0) return null;
  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-base font-semibold text-foreground">주거코치 월급여</h4>
        <p className="text-sm text-muted-foreground">
          격일제 규칙 적용: 연장·야간·휴일 50% 가산 + 주휴수당(월 174시간 캡) + 유급휴일수당(공휴일 {coach.holidayCount}일)
          + 연차수당 + 교육·회의. 시급은 위 표의 &apos;주거코치 근무&apos; 줄 시급이고, 총급여가 그 줄의 월급입니다.
          1일 소정근로·주휴 대상 설정은 주거코치 근무표 탭에서 관리합니다.
        </p>
      </div>
      <div className="border border-border rounded-xl overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium">코치</th>
              <th className="px-3 py-2 text-right font-medium">근무</th>
              <th className="px-3 py-2 text-right font-medium">근로</th>
              <th className="px-3 py-2 text-right font-medium">연차</th>
              {COACH_PAY_COLUMNS.map((label) => <th key={label} className="px-3 py-2 text-right font-medium">{label}</th>)}
              <th className="px-4 py-2 text-right font-medium">총급여</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {coach.rows.map((row) => (
              <tr key={row.coachId} className="bg-card">
                <td className="px-4 py-2 font-medium text-foreground">
                  {row.coachName}
                  {!row.weeklyRestEligible && <span className="ml-1.5 text-xs text-muted-foreground">(주휴 제외)</span>}
                </td>
                <td className="px-3 py-2 text-right text-muted-foreground">{row.workDays}일</td>
                <td className="px-3 py-2 text-right">{row.workHours}h</td>
                <td className="px-3 py-2 text-right">{row.annualLeaveDays}일</td>
                {[row.basePay, row.overtimePay, row.nightPay, row.holidayWorkPay, row.weeklyRestPay, row.paidHolidayPay,
                  row.annualLeavePay, row.extraPay].map((amount, index) => (
                  <td key={COACH_PAY_COLUMNS[index]} className="px-3 py-2 text-right">{amount.toLocaleString()}</td>
                ))}
                <td className="px-4 py-2 text-right font-semibold text-foreground">{row.totalPay.toLocaleString()}원</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-muted/40 font-semibold text-foreground">
              <td className="px-4 py-2.5" colSpan={12}>합계</td>
              <td className="px-4 py-2.5 text-right text-primary">{coach.totalPay.toLocaleString()}원</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function entryNote(entry: PayrollEntry): string {
  if (!entry.dayType || entry.dayType === "work") return `원시간 ${entry.rawHours}h · 휴게 ${entry.breakHours}h`;
  return entry.dayType === "education"
    ? `교육·회의 ${round2((entry.educationMinutes ?? 0) / 60)}h — 추가급여로 지급`
    : "시간 집계 없음 — 주거코치 월급여에 반영";
}

export function PayrollEntryList({ entries, sheet }: { entries: PayrollEntry[]; sheet: RateSheetValues }) {
  if (entries.length === 0) return null;
  return (
    <div className="border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-2 bg-muted/60">
        <span className="text-xs font-semibold text-muted-foreground">상세 기록</span>
      </div>
      <div className="divide-y divide-border max-h-72 overflow-y-auto custom-scrollbar">
        {entries.map((entry) => {
          const isMarker = entry.dayType !== undefined && entry.dayType !== "work";
          const { amount } = payrollEntryAmount(entry, sheet);
          return (
            <div key={`${entry.source}-${entry.id}`} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[1fr_auto]">
              <div>
                <div className="font-medium text-foreground">
                  {entry.date} · {entry.workerName} · {entry.service}
                  {isMarker && ` (${houseCoachDayTypeLabel(entry.dayType!)})`}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">{entryNote(entry)}</div>
              </div>
              {!isMarker && (
                <div className="text-xs text-muted-foreground sm:text-right">
                  기본 {entry.basicHours}h · 연장 {entry.overtimeBonusHours}h · 야간 {entry.nightBonusHours}h · 휴일 {entry.holidayBonusHours}h
                  <span className="ml-1 font-medium text-foreground">
                    {amount === null ? "→ 주거코치 월급여에 반영" : `→ ${amount.toLocaleString()}원`}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
