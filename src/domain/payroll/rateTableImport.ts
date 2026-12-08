// src/domain/payroll/rateTableImport.ts
import { LTC_VISIT_SERVICES, type LtcVisitService } from "@/domain/service/serviceRegistry";
import type { UnitPrice } from "@/types";
import { LTC_RATE_GRADES } from "@/domain/service/voucherPricing";

type ImportedUnitPrice = Omit<UnitPrice, "id" | "createdAt" | "updatedAt">;

interface RateTableImportResult {
  items: ImportedUnitPrice[];
  errors: string[];
}

export function parseRateTableRows(
  year: number,
  rows: readonly (readonly unknown[])[],
): RateTableImportResult {
  const items: ImportedUnitPrice[] = [];
  const errors: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 5) continue;

    const [rawService, rawGrade, rawMinMinutes, rawMaxMinutes, rawBasePrice] = row;
    const service = String(rawService ?? "").trim();
    const grade = String(rawGrade ?? "").trim();
    const minMinutes = Number(rawMinMinutes);
    const maxMinutes = Number(rawMaxMinutes);
    const basePrice = Number(String(rawBasePrice ?? "").replace(/,/g, ""));

    if (!LTC_VISIT_SERVICES.includes(service as LtcVisitService)) {
      errors.push(`행 ${i + 1}: 서비스 "${service}"는 지원하지 않습니다.`);
      continue;
    }
    if (!(LTC_RATE_GRADES as readonly string[]).includes(grade)) {
      errors.push(`행 ${i + 1}: 등급 "${grade}"이 올바르지 않습니다.`);
      continue;
    }
    if (
      !Number.isFinite(minMinutes) ||
      !Number.isFinite(maxMinutes) ||
      !Number.isFinite(basePrice) ||
      minMinutes >= maxMinutes ||
      basePrice <= 0
    ) {
      errors.push(`행 ${i + 1}: 분 수 또는 단가가 올바르지 않습니다.`);
      continue;
    }

    items.push({ year, service, grade, minMinutes, maxMinutes, basePrice });
  }

  return { items, errors };
}
