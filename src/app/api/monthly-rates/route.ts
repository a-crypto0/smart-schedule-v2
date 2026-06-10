import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, requireAdmin } from "@/lib/firebase-admin";
import { buildMonthlyRateAuditLog } from "@/utils/auditLog";
import type { MonthlyRateScope } from "@/types";

export const runtime = "nodejs";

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

function validateInput(body: unknown): MonthlyRateInput {
  const b = body as Partial<MonthlyRateInput>;
  if (
    !b ||
    typeof b.scope !== "string" ||
    !SCOPES.includes(b.scope as MonthlyRateScope) ||
    typeof b.year !== "number" || !Number.isInteger(b.year) || b.year < 2020 || b.year > 2100 ||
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
    if (typeof key !== "string" || key.length === 0 || key.length > MAX_KEY_LENGTH || !isValidRate(value)) {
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

function statusFor(message: string): number {
  if (message === "missing-token") return 401;
  if (message === "admin-required" || message === "active-user-required") return 403;
  if (message.startsWith("invalid-")) return 400;
  return 500;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request.headers.get("authorization"));
    const input = validateInput(await request.json());
    const db = getAdminDb();
    const now = new Date().toISOString();
    const id = `${input.scope}-${input.year}-${String(input.month).padStart(2, "0")}`;
    const ref = db.collection("monthlyRates").doc(id);

    await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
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
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: statusFor(message) });
  }
}
