# Clients Server API Implementation Plan

> **기록(2026-07-16) — 고치지 않는다.** 실행하지 않는다 — 경로·명령은 당시 기준이다. 지금 상태는 `CLAUDE.md`다.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the remaining `clients` mutations from direct Firestore client writes to audited server API mutations while preserving admin and staff permissions.

**Implementation status:** Completed on 2026-06-06. `/api/clients` now owns client create/update/soft-delete, `saveClient` and `deleteClient` call the server API, `deleteFields` replaces client-side Firestore sentinels, direct `clients` writes are denied in Firestore rules, and audit logs include safe client summaries.

**Architecture:** Keep Firestore listeners for reads. Route all `saveClient` and `deleteClient` calls through `/api/clients`, using Firebase Admin transactions for validation, field deletion, and audit logging. Preserve staff's limited ability to update service-limit fields for assigned clients.

**Tech Stack:** Next.js App Router API routes, Firebase Admin SDK, Firebase Web SDK, Firestore Rules, Vitest, Firebase Rules Unit Testing.

---

## File Structure

- Modify: `src/services/settings.service.ts`
  Replace `addDoc/updateDoc` client writes with authenticated fetch calls to `/api/clients`.
- Create: `src/app/api/clients/route.ts`
  Implement `POST` and `DELETE` for client create/update/soft-delete.
- Modify: `src/components/settings/ClientList.tsx`
  Replace `deleteField()` sentinels with explicit `deleteFields` option passed to `saveClient`.
- Modify: `src/utils/auditLog.ts` and `src/utils/auditLogView.ts`
  Add client audit actions and safe summaries.
- Modify: `firestore.rules` and `tests/firestore/firestore.rules.test.ts`
  Deny direct client create/update/delete and add regression coverage.
- Test: `src/utils/auditLog.test.ts`
  Verify client audit logs do not include sensitive/freeform details.

## Task 1: Audit Log Contract

**Files:**
- Modify: `src/utils/auditLog.test.ts`
- Modify: `src/utils/auditLog.ts`
- Modify: `src/utils/auditLogView.ts`

- [ ] **Step 1: Write failing audit log tests**

Add tests for:

```ts
buildClientAuditLog({
  action: "client.update",
  actor: { uid: "staff-1", name: "Staff", role: "staff" },
  client: {
    id: "client-1",
    name: "Client",
    assignedStaffIds: ["staff-1", "worker-1"],
    isActive: true,
    createdAt: "2026-06-06T00:00:00.000Z",
    serviceLimits: { "활동지원": 40 },
  },
  timestamp: "2026-06-06T01:00:00.000Z",
});
```

Expected summary fields: `name`, `assignedStaffCount`, `isActive`, `serviceLimitKeys`. Do not include voucher/private freeform values.

- [ ] **Step 2: Run RED**

Run:

```powershell
npm.cmd test -- src/utils/auditLog.test.ts
```

Expected: fails because `buildClientAuditLog` is not defined.

- [ ] **Step 3: Implement audit log types**

Add actions:

```ts
export type ClientAuditAction = "client.create" | "client.update" | "client.delete";
```

Add `ClientAuditLog`, include it in `AuditAction` and `AuditLog`, then implement `buildClientAuditLog`.

- [ ] **Step 4: Verify GREEN**

Run:

```powershell
npm.cmd test -- src/utils/auditLog.test.ts src/utils/auditLogView.test.ts
```

Expected: all tests pass.

## Task 2: Server Route

**Files:**
- Create: `src/app/api/clients/route.ts`
- Modify: `src/services/settings.service.ts`

- [ ] **Step 1: Implement request shapes**

Use this payload for create/update:

```ts
{
  items: Array<{
    id?: string;
    data: Partial<Client>;
    deleteFields?: string[];
  }>
}
```

Use this payload for soft-delete:

```ts
{ ids: string[] }
```

- [ ] **Step 2: Validate permissions**

Admin can create, update, and soft-delete. Staff can update only assigned clients and only these fields:

```ts
[
  "serviceLimits",
  "활동지원Voucher",
  "활동지원CarryoverStartMonth",
  "활동지원InitialCarryover",
  "장기요양Grade",
  "장기요양MonthlyAmount",
  "돌봄코치AnnualLimit"
]
```

Staff cannot change `name`, `assignedStaffIds`, or `isActive`.

- [ ] **Step 3: Preserve delete semantics**

Map each `deleteFields` entry to Admin SDK `FieldValue.delete()` inside the transaction. Reject delete fields outside the allowed set for staff.

- [ ] **Step 4: Update service wrapper**

Change `saveClient(data, id?, options?)` to:

```ts
export async function saveClient(
  data: Partial<Client>,
  id?: string,
  options?: { deleteFields?: string[] },
): Promise<void>
```

Fetch `/api/clients` with bearer token and JSON body.

- [ ] **Step 5: Run build**

Run:

```powershell
npm.cmd run build
```

Expected: Next route compiles and `/api/clients` appears in route list.

## Task 3: ClientList Contract Cleanup

**Files:**
- Modify: `src/components/settings/ClientList.tsx`

- [ ] **Step 1: Remove `deleteField` import**

Delete:

```ts
import { deleteField } from "firebase/firestore";
```

- [ ] **Step 2: Build delete field list**

In `ServiceLimitModal.handleSave`, replace sentinel values with:

```ts
const deleteFields: string[] = [];
if (Object.keys(voucherParsed).length > 0) {
  updates["활동지원Voucher"] = voucherParsed;
} else {
  deleteFields.push("활동지원Voucher");
}
```

Repeat for optional fields currently using `deleteField()`.

- [ ] **Step 3: Call service with deleteFields**

Use:

```ts
await saveClient(updates as Partial<Client>, client.id, { deleteFields });
```

- [ ] **Step 4: Run focused verification**

Run:

```powershell
npm.cmd run lint
npm.cmd test
```

Expected: lint and unit tests pass.

## Task 4: Rules Lockdown

**Files:**
- Modify: `firestore.rules`
- Modify: `tests/firestore/firestore.rules.test.ts`

- [ ] **Step 1: Change clients write rules**

Replace client write rules with:

```rules
allow create, update, delete: if false;
```

Keep read rules unchanged.

- [ ] **Step 2: Update rules tests**

Change the staff service settings test from `assertSucceeds(updateDoc(...))` to `assertFails(updateDoc(...))`, and add admin direct create/delete failures.

- [ ] **Step 3: Run rules verification**

Run:

```powershell
$env:JAVA_HOME='C:\Program Files\Microsoft\jdk-21.0.11.10-hotspot'
$env:Path="$env:JAVA_HOME\bin;$env:Path"
npm.cmd run test:rules
```

Expected: all rules tests pass.

## Task 5: Final Verification

**Files:**
- Modify: `README.md`
- Modify: `HANDOFF.md`
- Modify: `CLAUDE.md`

- [ ] **Step 1: Update completion docs**

Record that all operational write collections are server API-backed.

- [ ] **Step 2: Run full gate**

Run:

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:rules
npm.cmd audit --audit-level=high
git diff --check
```

Expected: all pass, with only known moderate audit advisories remaining.
