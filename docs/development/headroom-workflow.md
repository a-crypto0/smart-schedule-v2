# Headroom Workflow for smart-schedule-v2

> **기록(2026-07-16) — 고치지 않는다.** 지금 개발·검증 절차는 `CLAUDE.md` '실행과 검증'이다.

This project should use Headroom as a development assistant layer, not as an app
runtime dependency.

## When to Use Headroom

Use Headroom for work that creates large context or repetitive debugging output:

- Firestore rules and emulator failures
- Vercel deployment log review
- Firebase Auth or Admin SDK debugging
- schedule mutation API changes
- permission and role-based calendar review
- branch-wide code review before merging to `master`

For small edits, simple copy changes, or one-file fixes, normal Codex work is
usually enough.

## Installed CLI on This PC

As of 2026-06-05, `python`, `pip`, and `headroom` are not on PATH in normal
PowerShell sessions. Codex's bundled Python runtime is available and Headroom
CLI is installed there:

```powershell
$Python = "C:\Users\민경배\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
$Headroom = "C:\Users\민경배\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\Scripts\headroom.exe"
```

Installed package state:

- `headroom-ai==0.2.15`
- `headroom-ai[proxy]` dependencies sufficient for `wrap codex --help`

`headroom-ai[all]` was attempted, but the current Windows environment does not
have Visual C++ Build Tools / MSVC `link.exe`, so native packages such as
`hnswlib` and newer source builds cannot be compiled here.

## Recommended Start

Install Headroom outside this repository:

```powershell
pip install "headroom-ai[all]"
```

If `[all]` fails on Windows because `link.exe` is missing, either install
Visual C++ Build Tools or use the already installed bundled CLI above for
Codex wrapping.

Then start future Codex work from the repository root:

```powershell
cd C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes
& $Headroom wrap codex --memory
```

If `python` or `pip` is not on PATH, install Python 3.10+ first or use the
Python launcher available on the machine.

## Project Commands to Preserve

Use these commands as the normal verification gate:

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:rules
npm.cmd audit --audit-level=high
git diff --check
```

For Firestore rules tests, Java/Firebase emulator startup can be slow. If a run
fails with a port or startup race, check for a leftover Java emulator process
before changing the rules.

## Learning Loop

After a meaningful debugging session, run Headroom learning in dry-run mode:

```powershell
& $Headroom learn --project C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes
```

Only apply the learned section after reviewing it:

```powershell
& $Headroom learn --project C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes --apply
```

Review any generated changes before committing. Do not let generated learnings
overwrite hand-written project rules without checking the diff.

## Safety Notes

- Never commit Firebase service account JSON, private keys, or Vercel tokens.
- Do not add `headroom-ai` to this app unless the app itself starts using LLM
  compression at runtime.
- Keep deployment secrets in Vercel or Firebase, not in repository files.
- Treat `firestore.rules` and `/api/schedules` as the trusted server boundary.
