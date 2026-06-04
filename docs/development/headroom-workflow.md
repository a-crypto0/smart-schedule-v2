# Headroom Workflow for smart-schedule-v2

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

## Recommended Start

Install Headroom outside this repository:

```powershell
pip install "headroom-ai[all]"
```

Then start future Codex work from the repository root:

```powershell
cd C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes
headroom wrap codex --memory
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
headroom learn --project C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes
```

Only apply the learned section after reviewing it:

```powershell
headroom learn --project C:\Users\Public\Documents\ESTsoft\CreatorTemp\ST-firestore-scale-fixes --apply
```

Review any generated changes before committing. Do not let generated learnings
overwrite hand-written project rules without checking the diff.

## Safety Notes

- Never commit Firebase service account JSON, private keys, or Vercel tokens.
- Do not add `headroom-ai` to this app unless the app itself starts using LLM
  compression at runtime.
- Keep deployment secrets in Vercel or Firebase, not in repository files.
- Treat `firestore.rules` and `/api/schedules` as the trusted server boundary.
