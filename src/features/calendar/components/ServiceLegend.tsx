// src/features/calendar/components/ServiceLegend.tsx
// 달력 색상 범례 — 이번 달에 표시 중인 서비스의 약어 배지와 보조 레이어 색을 안내한다.
import { DEFAULT_SERVICE_COLOR_STYLE, SERVICE_ABBR, SERVICE_COLOR_STYLES } from "@/constants";

interface Props {
  services: string[];
  showTodo?: boolean;
  // 대상자 1명만 선택된 화면에서는 할일이 공통색이라 "(대상자별 색)" 표기를 뺀다
  todoColorByClient?: boolean;
  showCoach?: boolean;
}

export function ServiceLegend({ services, showTodo = true, todoColorByClient = true, showCoach = true }: Props) {
  if (services.length === 0 && !showTodo && !showCoach) return null;
  return (
    <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 bg-muted/30 border-b border-border text-xs text-muted-foreground">
      {services.map((s) => {
        const st = SERVICE_COLOR_STYLES[s] ?? DEFAULT_SERVICE_COLOR_STYLE;
        return (
          <span key={s} className="flex items-center gap-1">
            <span className={`${st.badge} px-1 py-0.5 rounded text-xs font-bold leading-none`}>
              {SERVICE_ABBR[s] ?? s}
            </span>
            {s}
          </span>
        );
      })}
      {showTodo && (
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-amber-50 border border-amber-300" />
          {todoColorByClient ? "할 일(대상자별 색)" : "할 일"}
        </span>
      )}
      {showCoach && (
        <span className="flex items-center gap-1">
          <span className="w-3 h-3 rounded bg-purple-100 border border-purple-300" />
          주거코치
        </span>
      )}
    </div>
  );
}
