// scripts/lib/recalcArgs.ts
// 재계산 스크립트의 날짜 범위·서비스 인자. 계획과 서비스 판정은 관리 화면과 같은 `src/domain/schedule/scheduleRecalcPlan.ts`다.
import { normalizeRecalcServices, RECALC_SERVICES, type RecalcRange } from "@/domain/schedule/scheduleRecalcPlan";

export interface RecalcArgs {
  range: RecalcRange;
  services: string[];
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDateArg(name: string, value: string): string {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!DATE_PATTERN.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`--${name}=${value}: 날짜는 YYYY-MM-DD로 적습니다(예: --${name}=2026-12-01).`);
  }
  return value;
}

/** 범위·서비스 인자의 잘못 적은 모양 — 그냥 두면 인자가 없는 것으로 읽혀 전 기간·전 서비스로 넓어진다. */
const MISTYPED_ARG = /^--(from|to|services?)(?:=|$)/;

/**
 * `--from=YYYY-MM-DD`·`--to=YYYY-MM-DD`(그 날짜에 걸친 근무, 양 끝 포함)·`--services=돌봄코치,일용근로`.
 * 활동지원·자부담은 일 4h 가산 캡을 나눠 가지므로 **둘 다 넣거나 둘 다 뺀다**(`normalizeRecalcServices`).
 * `--from 2026-12-01`(띄어 씀)·`--service=`(단수)는 거부한다 — 조용히 넘기면 범위가 전 기간으로 넓어진다.
 */
export function parseRecalcArgs(argv: readonly string[], allowed: readonly string[] = RECALC_SERVICES): RecalcArgs {
  for (const arg of argv) {
    const match = MISTYPED_ARG.exec(arg);
    if (match && (match[1] === "service" || !arg.includes("="))) {
      throw new Error(`${arg}: --from=YYYY-MM-DD · --to=YYYY-MM-DD · --services=서비스,서비스 처럼 '='로 붙여 적습니다.`);
    }
  }
  const value = (name: string) => argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const fromArg = value("from");
  const toArg = value("to");
  const range: RecalcRange = {
    ...(fromArg !== undefined && { from: parseDateArg("from", fromArg) }),
    ...(toArg !== undefined && { to: parseDateArg("to", toArg) }),
  };
  if (range.from && range.to && range.from > range.to) {
    throw new Error(`--from(${range.from})이 --to(${range.to})보다 늦습니다.`);
  }

  const servicesArg = value("services");
  if (servicesArg === undefined) return { range, services: [...allowed] };
  const result = normalizeRecalcServices(servicesArg.split(","), allowed);
  if ("services" in result) return { range, services: result.services };
  const { problem } = result;
  if (problem.kind === "empty") throw new Error("--services가 비어 있습니다.");
  if (problem.kind === "unknown") {
    throw new Error(`--services: 다시 계산할 수 없는 서비스 ${problem.services.join(", ")} — 고를 수 있는 것: ${allowed.join(", ")}`);
  }
  throw new Error(`--services: ${problem.typeA.join("·")}는 가산 일 4h 캡을 나눠 가져 함께 넣거나 함께 뺍니다.`);
}
