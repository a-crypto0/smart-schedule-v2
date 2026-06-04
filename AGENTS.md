# AGENTS.md

## Project Context

This is `a-crypto0/smart-schedule-v2`, a Next.js schedule management app using
Firebase Auth, Firestore, Vercel, and Firestore Security Rules.

Use this repository as an operations-sensitive project. Calendar writes,
permission checks, Firestore rules, and deployment steps must be verified before
claiming completion.

## Headroom

Headroom is recommended for development workflow only. Do not add `headroom-ai`
to app dependencies unless the app itself gains runtime LLM compression.

Read the project workflow first:

- `docs/development/headroom-workflow.md`

## Verification Gate

Run the relevant subset for small changes and the full gate before release,
branch publication, or merge:

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:rules
npm.cmd audit --audit-level=high
git diff --check
```

## Safety

- Never commit Firebase service account JSON, private keys, Vercel tokens, or
  local `.env` values.
- Treat `firestore.rules` and `src/app/api/schedules/route.ts` as trusted
  boundaries.
- If Firestore rules tests fail because the emulator port is already in use,
  inspect the leftover Java process before changing rules.
- Keep user-facing Korean text intact. Be careful with terminal output encoding
  because some existing Korean documents may render incorrectly in PowerShell.
