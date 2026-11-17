// src/features/calendar/components/summary/LtcAmountSummary.tsx
// 현황 패널의 '요양급여 합산' — 요양급여는 금액 한도로 관리한다(시간·방문 횟수·지원인력은 위 표에 있다).
// 한도가 있으면 한도·사용·잔여(넘으면 'N원 초과'), 없으면 사용만. 패널 안 즉시 실행 함수였던 것을 꺼냈다(A5-060).
import { fmtWon } from "./summaryShared";

export function LtcAmountSummary({ totalCost, monthlyLimit }: { totalCost: number; monthlyLimit: number | undefined }) {
  const remaining = monthlyLimit !== undefined ? monthlyLimit - totalCost : undefined;
  const remainingColor =
    remaining === undefined ? "text-muted-foreground"
    : remaining > 0 ? "text-green-600"
    : remaining === 0 ? "text-muted-foreground"
    : "text-red-600";

  return (
    <div>
      <div className="flex items-center gap-1 text-xs text-foreground font-semibold">
        <span>🏥</span>
        <span>요양급여 합산</span>
      </div>

      <div className="mt-0.5 space-y-0.5 text-xs">
        {monthlyLimit !== undefined ? (
          <>
            <div className="text-muted-foreground">
              한도 <b className="text-foreground">{fmtWon(monthlyLimit)}</b>
            </div>
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="text-muted-foreground">
                사용 <b className="text-foreground">{fmtWon(totalCost)}</b>
              </span>
              <span className="text-muted-foreground">
                잔여{" "}
                <b className={remainingColor}>
                  {remaining !== undefined
                    ? remaining < 0
                      ? `${fmtWon(-remaining)} 초과`
                      : fmtWon(remaining)
                    : "—"}
                </b>
              </span>
            </div>
          </>
        ) : (
          <div className="text-muted-foreground">
            사용 <b className="text-foreground">{fmtWon(totalCost)}</b>
          </div>
        )}
      </div>
    </div>
  );
}
