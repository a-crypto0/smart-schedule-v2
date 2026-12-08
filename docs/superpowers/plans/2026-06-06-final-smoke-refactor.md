# Final Smoke And Refactor Implementation Plan

> **기록(2026-07-16) — 고치지 않는다.** 실행하지 않는다 — 경로·명령은 당시 기준이다. 지금 상태는 `CLAUDE.md`다.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the remaining post-hardening priorities: smoke readiness, Vercel readiness, advisory triage, and a safe refactor/optimization pass.

**Implementation status:** Completed as far as local evidence permits on 2026-06-06. Local HTTP smoke passed with dummy public Firebase env. Real role-based and Vercel Preview smoke still require project env and role test accounts. Safe refactors were applied to calendar date buckets, client lookup derivations, and summary schedule grouping.

**Architecture:** Keep runtime behavior stable and avoid broad rewrites in the dirty worktree. Prefer small pure utilities, focused tests, and documented smoke limits where external credentials or deployment access are required.

**Tech Stack:** Next.js App Router, Firebase Auth/Firestore/Admin, Firestore Rules, Vitest, npm audit, Vercel Preview readiness checks.

---

## Task 1: Smoke Readiness

**Files:**
- Modify: `HANDOFF.md`
- Modify: `CLAUDE.md`

- [x] Confirm whether local browser tooling or Playwright is available.
- [x] Start the dev server when feasible and run HTTP smoke for `/login`, protected routes, and API readiness.
- [x] Record limits if Firebase credentials or role test accounts are unavailable.

## Task 2: Vercel And Advisory Readiness

**Files:**
- Modify: `README.md`
- Modify: `HANDOFF.md`
- Modify: `CLAUDE.md`

- [x] Check `.env.example`, `firebase.json`, `firestore.indexes.json`, `next.config.js`, and deployment config availability.
- [x] Run high-level audit and document moderate advisory root cause.
- [x] Record safe next action without forced breaking downgrades.

## Task 3: Safe Refactor And Optimization

**Files:**
- Modify: `src/components/calendar/UnifiedCalendar.tsx`
- Modify: `src/components/settings/ClientList.tsx`
- Modify: `src/components/calendar/SummaryPanel.tsx`
- Test: `src/utils/*.test.ts`

- [x] Identify small refactor seams that can be verified with unit tests.
- [x] Extract pure logic instead of changing UI behavior.
- [x] Run lint, unit tests, build, rules tests, high audit, and diff check.

## Task 4: Final Completion Update

**Files:**
- Modify: `README.md`
- Modify: `HANDOFF.md`
- Modify: `CLAUDE.md`

- [x] Update completion percentage and remaining risks.
- [x] Keep browser/Vercel smoke status honest and evidence-based.
