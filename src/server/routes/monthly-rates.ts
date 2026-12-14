// src/server/routes/monthly-rates.ts
import { apiErrorResponse } from "@/server/http/apiErrorResponse";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody } from "@/server/http/jsonBody";
import { getAdminDb, requireAdmin } from "@/server/firebase/admin";
import { buildMonthlyRateAuditLog } from "@/domain/audit/auditLog";
import { isValidPeriodYear } from "@/domain/shared/inputLimits";
import { isValidFirestoreDocumentId } from "@/domain/shared/documentId";
import { PAYROLL_PAY_TYPES, splitPayRateKey } from "@/domain/payroll/rateSheet";
import type { Firestore, Transaction } from "@/server/firebase/firestore";
import type { MonthlyRateScope } from "@/types";
import { meterRoute } from "@/server/firebase/readMeter";

const SCOPES: MonthlyRateScope[] = ["payroll", "selfPay"];
const MAX_RATE = 100_000_000;
const MAX_ENTRIES = 1000;
const MAX_KEY_LENGTH = 200;

interface MonthlyRateInput {
  scope: MonthlyRateScope;
  year: number;
  month: number;
  defaultRate: number;
  rates: Record<string, number>;
}

function isValidRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_RATE;
}

/**
 * 키 — 급여는 인력 id(옛 키 — 모든 급여 종류) 또는 `인력 id/급여 종류`(설계 D6-09), 자부담은 대상자 id. 저장 전에 그 사람의 문서를
 * 읽으므로 id 부분이 경로를 깨면(`/` 등) 입력 오류로 끊는다.
 */
function isValidRateKey(scope: MonthlyRateScope, key: string): boolean {
  const { id, payType } = splitPayRateKey(key);
  if (!isValidFirestoreDocumentId(id)) return false;
  return payType === undefined || (scope === "payroll" && PAYROLL_PAY_TYPES.includes(payType));
}

function validateInput(body: unknown): MonthlyRateInput {
  const b = body as Partial<MonthlyRateInput>;
  if (
    !b ||
    typeof b.scope !== "string" ||
    !SCOPES.includes(b.scope as MonthlyRateScope) ||
    !isValidPeriodYear(b.year) ||
    typeof b.month !== "number" || !Number.isInteger(b.month) || b.month < 1 || b.month > 12 ||
    !isValidRate(b.defaultRate) ||
    typeof b.rates !== "object" || b.rates === null || Array.isArray(b.rates)
  ) {
    throw new Error("invalid-monthly-rate-input");
  }

  const entries = Object.entries(b.rates as Record<string, unknown>);
  if (entries.length > MAX_ENTRIES) throw new Error("invalid-monthly-rate-input");

  const rates: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (typeof key !== "string" || key.length > MAX_KEY_LENGTH || !isValidRateKey(b.scope as MonthlyRateScope, key) || !isValidRate(value)) {
      throw new Error("invalid-monthly-rate-input");
    }
    rates[key] = value;
  }

  return {
    scope: b.scope as MonthlyRateScope,
    year: b.year,
    month: b.month,
    defaultRate: b.defaultRate as number,
    rates,
  };
}

const sheetId = (scope: MonthlyRateScope, year: number, month: number) => `${scope}-${year}-${String(month).padStart(2, "0")}`;

/**
 * 시급표에 **새로** 넣는 키가 가리키는 사람이 있는지 — 급여는 사용자 문서, 자부담은 대상자 문서(설계 D3-03 — 다른 종류의 id가
 * 섞이지 않게 — 급여의 `인력/급여 종류` 키는 인력 id로 본다). 역할·활성은 보지 않는다: 시급은 **그 달 기록의 사람**에게 매긴다(급여 화면의 줄은 그 달 근무에서 나온다) — 지금
 * 사용 중지됐거나 역할이 바뀐 사람, 지운 대상자도 그 달 금액은 정해야 한다. 이번 달·지난달 저장분에 이미 있는 키는 대조하지 않는다
 * — '지난달 불러오기'로 옮겨 온 키가 저장을 막지 않게. 읽기: 지난달 1 + 새 키 수만큼(시급 저장은 드물다).
 */
async function assertKnownRateTargets(
  transaction: Transaction,
  db: Firestore,
  input: MonthlyRateInput,
  current: Record<string, unknown> | undefined,
): Promise<void> {
  const previous = input.month === 1 ? { year: input.year - 1, month: 12 } : { year: input.year, month: input.month - 1 };
  const previousSnap = await transaction.get(db.collection("monthlyRates").doc(sheetId(input.scope, previous.year, previous.month)));
  // 사람 단위로 대조한다 — 옛 인력 키가 있던 사람에게 종류 키를 더해도 다시 읽지 않는다.
  const idsOf = (rates: Record<string, unknown> | undefined) => new Set(Object.keys(rates ?? {}).map((key) => splitPayRateKey(key).id));
  const kept = new Set([...idsOf(previousSnap.data()?.rates as Record<string, unknown> | undefined), ...idsOf(current)]);
  const added = [...idsOf(input.rates)].filter((id) => !kept.has(id));
  if (added.length === 0) return;
  const collection = input.scope === "payroll" ? "users" : "clients";
  const targets = await transaction.getAll(...added.map((id) => db.collection(collection).doc(id)));
  if (targets.some((snap) => !snap.exists)) throw new Error("invalid-monthly-rate-target");
}

export async function POST(request: NextRequest) {
  meterRoute("POST /api/monthly-rates");
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const input = validateInput(await readJsonBody(request));
    const db = getAdminDb();
    const now = new Date().toISOString();
    const id = sheetId(input.scope, input.year, input.month);
    const ref = db.collection("monthlyRates").doc(id);

    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      await assertKnownRateTargets(transaction, db, input, snap.data()?.rates);
      const createdAt = (snap.exists ? snap.data()?.createdAt : undefined) ?? now;
      const data = {
        scope: input.scope,
        year: input.year,
        month: input.month,
        defaultRate: input.defaultRate,
        rates: input.rates,
        createdAt,
        updatedAt: now,
      };
      transaction.set(ref, data);
      transaction.set(db.collection("auditLogs").doc(), buildMonthlyRateAuditLog({
        actor: { ...actor, role: "admin" },
        sheet: { id, ...data },
        timestamp: now,
      }));
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
