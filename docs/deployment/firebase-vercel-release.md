# Firebase / Vercel Release Runbook

## Purpose

This runbook covers release validation for Schedule Manager after the role-access and Firestore subscription remediation work. Do not promote to production until every pending staging gate below has recorded evidence.

## Environment Contract

Configure the public Firebase web settings for each Vercel environment:

```dotenv
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
```

Configure one server-only Firebase Admin credential option for both Preview and Production:

```dotenv
# Option A
FIREBASE_SERVICE_ACCOUNT_KEY=

# Option B
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
```

Set the initial provisioning guard separately:

```dotenv
SETUP_BOOTSTRAP_SECRET=
SETUP_BOOTSTRAP_SECRET_ROTATED=
```

Never place a service account JSON value, private key, or setup secret in Git.
`SETUP_BOOTSTRAP_SECRET` is a one-time operator secret entered on `/setup`; keep it server-side in Vercel and rotate or remove it after initial provisioning. If the secret has been rotated or removed after the first admin account is provisioned, set `SETUP_BOOTSTRAP_SECRET_ROTATED=true` so strict readiness can distinguish the secure post-setup state from a missing pre-setup secret.

Grant the Admin service account (the `client_email` of `FIREBASE_SERVICE_ACCOUNT_KEY`, or `FIREBASE_CLIENT_EMAIL`) the IAM role **Monitoring Viewer** (`roles/monitoring.viewer`) once per Firebase project. The "오늘 Firestore 읽기" card on 관리 › 시스템 › 데이터 (`GET /api/admin/read-usage`, `src/server/monitoring/firestoreUsage.ts`) reads today's read and write counts from Cloud Monitoring with this role. Without it the card shows only how to add the role; nothing else is affected. The card is hidden on the emulator. Track it in `docs/운영-점검표.md`.

Decide the browser cache policy per deployment. The default keeps the Firestore data a user has viewed (such as client names, shift times and notes) in IndexedDB after logout, chosen on purpose to stay under the 50,000 reads/day Spark limit. Deployments used on shared PCs set both values below. Both are `NEXT_PUBLIC_` values, so Next.js inlines them at build time: rebuild and redeploy after changing them.

```dotenv
# Unset = default (persistent IndexedDB, kept after logout).
# Shared-PC deployments:
NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0
NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1
```

| Variable | Unset (default) | Shared-PC value and effect |
| --- | --- | --- |
| `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE` | Persistent. The Firestore SDK cache (`persistentLocalCache`, multi-tab, `CACHE_SIZE_UNLIMITED`) and the calendar client-month cache (IndexedDB `smart-schedule-data`; entries older than 24 h are not used and are deleted on the next read or write, 300 entries max) live in IndexedDB. Any value other than `0` keeps this. | `0`: neither cache writes Firestore data to IndexedDB; both stay in memory only. Every reload re-reads its listeners and the client-month results, so daily reads rise. |
| `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT` | Logout keeps the Firestore IndexedDB cache. The client-month cache always drops the logging-out user's entries, in memory and in IndexedDB (A4-006); other users' entries stay. | `1` (only exactly `1`): when the persistent cache is on, the in-app logout terminates Firestore, calls `clearIndexedDbPersistence`, and clears the client-month IndexedDB store. With `PERSISTENT_CACHE=0` there is nothing in IndexedDB for it to clear. |

Limits to know before relying on these (`src/lib/firestore.ts`, `src/services/client-month-cache.ts`, `src/lib/auth-context.tsx` — logout runs the cleanups registered with `registerLogoutCleanup`; the client-month clear is registered by `src/features/app-shell/AppProviders.tsx`, which the root layout loads on every page):

- `PERSISTENT_CACHE=0` is the setting that keeps these two caches out of IndexedDB. `CLEAR_CACHE_ON_LOGOUT=1` with the persistent cache on clears only on an explicit in-app logout: closing the browser, a deactivated account being signed out, or another open tab (the Firestore clear then fails and is skipped silently) leaves the data. The Firebase reference for `clearIndexedDbPersistence` likewise recommends not enabling persistence at all when cached data must not leak between user sessions.
- Switching an existing deployment to `PERSISTENT_CACHE=0` does not remove IndexedDB data left by earlier default sessions, because with `0` the app never opens IndexedDB. Clear the site data once in the browser on those PCs.
- Neither variable covers a third browser cache: the per-tab carryover summary in sessionStorage (`historical-{uid}-{roles}-{year}-{month}`, written by `useCalendarData` through `src/utils/scheduleHistoryCache.ts` while the 현황 panel or another carryover consumer is open). It holds client IDs and monthly hours and bonus hours per service for the user's whole role scope (every client for an admin), without names. The in-app logout clears every `historical-…` key in the tab regardless of the two variables (`clearHistoricalScheduleCacheOnLogout`, registered in `src/features/app-shell/AppProviders.tsx` — 설계 D8-06). A tab that is closed without logging out still keeps it until the browser discards the session (browsers can also save sessionStorage to disk for session restore), so on shared PCs log out before leaving (종합분석 C-055 · A4-006).
- The emulator build (`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1`) never uses the persistent cache.

Schedule create/update operations now execute through `/api/schedules`. The server recalculates payable hours and validates active target clients, assignments, overlaps, hard limits, and stored care-coach annual-limit types in a Firestore transaction. It writes private `scheduleMutationLocks` documents to serialize overlapping date or annual-limit mutations; do not grant browser access to that collection.
The API also rejects empty, slash-containing, and Firestore-reserved (`__...__`) document IDs before opening document references.
Worker schedule reads are constrained by both `workerId` and assigned `clientId` scope; deploy the accompanying composite indexes before enabling the remediated client in staging.
Assigned staff may update only client service-setting fields and their generated `updatedAt` metadata; client activation and assignment changes remain admin-only at the rules boundary.

## Keyless Admin credentials (Vercel OIDC + workload identity federation)

Use this when the Google Cloud organization blocks service account key creation (`iam.disableServiceAccountKeyCreation`, on by default for organizations created since 2024). The server code is `src/server/firebase/workloadIdentity.ts`; a key (`FIREBASE_SERVICE_ACCOUNT_KEY` or the split key) still wins when both are set.

How it works: on every request Vercel puts a short-lived OIDC token in the `x-vercel-oidc-token` header. The server trades it at Google STS for a federated token and then impersonates the Firebase Admin service account. Auth and Cloud Monitoring use `WorkloadIdentityCredential` (token kept until 5 minutes before expiry); Firestore gets the same settings as a google-auth-library `external_account` credential, because firebase-admin only builds Firestore from a key or ADC.

One-time setup (Google Cloud console, project owner):

1. IAM & Admin › Workload Identity Federation › Create pool — ID `vercel`.
2. Add provider: OpenID Connect, ID `vercel`, issuer `https://oidc.vercel.com/<team-slug>`, allowed audience `https://vercel.com/<team-slug>`, mapping `google.subject = assertion.sub`.
3. Grant access › "service account impersonation" › the `firebase-adminsdk-…` service account › principal `subject` = `owner:<team-slug>:project:<vercel-project-name>:environment:production`. Repeat with `environment:preview` for preview deployments. The Vercel project name must match exactly.
4. Enable the IAM Service Account Credentials API. Close the "application configuration" download dialog — the app does not read that file.
5. Vercel › project › Settings › Security: OIDC federation on, team issuer mode.

Vercel environment variables (none of them are secrets):

```dotenv
FIREBASE_PROJECT_ID=<project-id>
GCP_PROJECT_NUMBER=<project-number>
GCP_WORKLOAD_IDENTITY_POOL_ID=vercel
GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID=vercel
GCP_SERVICE_ACCOUNT_EMAIL=firebase-adminsdk-…@<project-id>.iam.gserviceaccount.com
```

`smoke:vercel-readiness:strict` accepts this set in place of a key. The token exists only inside Vercel functions (or locally after `vercel env pull`, which writes `VERCEL_OIDC_TOKEN` for 12 hours). A wrong issuer, audience or subject shows up as `server-credentials-missing` with the STS response in the Vercel function log.

Operator scripts (`backup:export`, `migrate:*`, `check:roles`, `measure:*`) do not run inside Vercel. Without a key they use the operator's own Google login: run `gcloud auth application-default login`, then `gcloud auth application-default set-quota-project <project-id>`, and set `FIREBASE_ADMIN_CREDENTIAL=gcloud` with `FIREBASE_PROJECT_ID` (`scripts/lib/scriptCredential.js` — it is opt-in so a leftover gcloud login is never used by accident).

## Local Verification

Commands:

```powershell
npm.cmd test
npm.cmd run test:rules
npm.cmd run lint
npm.cmd run build
npm.cmd audit --audit-level=high
npm.cmd run smoke:http
npm.cmd run test:e2e:local
git diff --check
```

`test:rules` requires Java 21+ because it launches the Firestore Emulator.

| Check | Status | Evidence |
| --- | --- | --- |
| Unit regression suite | Passed locally | 2026-06-19: `31` files / `144` tests passed |
| Firestore Rules Emulator suite | Passed locally | 2026-06-19: `1` file / `23` tests passed |
| ESLint | Passed locally | 2026-06-19: non-interactive `eslint` completed with status `0` |
| Next.js production build | Passed locally | 2026-06-19: `next@15.5.19` build completed with status `0` |
| Diff whitespace check | Passed locally | 2026-06-19: `git diff --check` completed with no findings |
| High/critical dependency audit | Passed locally | 2026-06-19: `npm audit --audit-level=high` reported `0` high and `0` critical findings |

The high-severity gate was resolved by updating `next` to the `15.5.x` line, updating the Firebase web SDK and rules test SDK to their compatible current lines, patching vulnerable protobuf dependencies, and replacing unpatched `xlsx` with `read-excel-file`. As of 2026-06-19, the remaining `5` moderate advisories are upstream/transitive dependencies inside current official packages:

- `@opentelemetry/core <2.8.0` through `@google-cloud/pubsub` and `firebase-tools`: GHSA-8988-4f7v-96qf. npm only offers a breaking `firebase-tools` downgrade, so this remains an upstream-tracked tooling advisory.
- `postcss <8.5.10` through `next`: GHSA-qx2v-qp2m-jg93. npm only offers a breaking Next downgrade, so this remains an upstream-tracked framework advisory.

Do not use `npm audit fix --force` for these advisories unless the resulting Next/Firebase toolchain is separately validated.

## Firestore Free-Tier Gate

The official Cloud Firestore free quota for one eligible database is 50,000 document reads/day, 20,000 document writes/day, 20,000 document deletes/day, 1 GiB stored data, and 10 GiB/month outbound transfer. This release uses the following more conservative approval thresholds:

| Metric | Approval Threshold |
| --- | ---: |
| Reads/day | <= 35,000 |
| Writes/day | <= 14,000 |
| Deletes/day | <= 14,000 |

Schedule API mutation approval uses a per-save threshold from `measure:schedule-api`. It counts (with `count()`, plus one `limit(1)` lookup per sampled save) the same axes the save path reads in `readScopedSchedules`: the same worker and the same client in the `[D-2, D+2]` window, one query per `in` chunk, the dual-role worker's house-coach shifts, and for 돌봄코치 the client's annual 돌봄코치 shifts. It also counts the fixed reads every save makes, such as the editor's `users` document, the maintenance flag, the rate-limit bucket, locks and the holiday index (10 at worst). It picks the busiest workers and clients of the month (`--sample`, default 20 each). In each five-day block of the month it reads the first real schedule of that worker or client (worker, client and date only). It then counts both windows **for that one save**. The P95 is taken over these per-save totals, not by adding a worker-axis P95 to a client-axis P95 from different people. Those two tails rarely meet in one save: 기관 서비스 (주간활동·데이케어) workers hold many clients at once and have a thick worker axis, while 24-hour clients have a thick client axis. Constants and their reasons live in `scripts/schedule-api-load-core.js`.

| Metric | Approval Threshold |
| --- | ---: |
| P95 reads of one save, 돌봄코치 annual query excluded (busiest sample) | <= 100. A server-side regression ceiling: the thickest healthy save, a 기관 서비스 worker with about 10 concurrent clients, is about 66. A window that widens to a month or to the whole organization goes far past 100. 100 is also 0.2% of the 50,000 reads/day quota. |
| Worst single save, 돌봄코치 annual query included | <= 500 (1% of the 50,000 reads/day free quota). Upper bound: the thickest sampled save plus the largest annual 돌봄코치 count |

This gate does not check the "about 30 reads per save" figure in `measure:read-budget`. That figure covers server plus browser checks and is already judged too low (종합분석 B4-003), while this script measures the server only. The daily total is judged by `measure:read-budget`, not by this script. The earlier model added the whole organization's month of schedules to every save (≈6,000 at current size), so its single-mutation check (<= 1,000) always failed and its "representative daily" check (<= 35,000) always passed (종합분석 A7-001).

Measure in a staging Firebase project with representative data:

1. 100 workers log in, open one calendar month, and confirm one of their shifts.
2. 30 staff accounts open their assigned-client dashboard and calendar.
3. One admin loads settings, changes one account active state, and opens a monthly calendar.
4. One staff member previews and saves ten non-conflicting pattern schedules.

| Measurement | Value | Status |
| --- | ---: | --- |
| Staging/project target ID | `smart-schedule-v2` selected by operator on 2026-05-26 | Selected |
| Measurement date | Not run | Pending |
| Reads/day equivalent | Not measured | Pending |
| Writes/day equivalent | Not measured | Pending |
| Deletes/day equivalent | Not measured | Pending |
| Free-tier approval | Not evaluated | Pending |

### Data Gate Evidence (2026-06-19)

| Check | Evidence | Status |
| --- | --- | --- |
| Production Admin env presence | Vercel Production has `FIREBASE_SERVICE_ACCOUNT_KEY` configured as a sensitive variable | Present |
| Local production env pull | `vercel env pull --environment=production` masks the sensitive service account value as empty | Blocked |
| `migrate:roles -- --dry-run` | Not executable from this workstation without an explicit service account value or split Admin credentials | Blocked |
| `check:roles` | Not executable from this workstation without an explicit service account value or split Admin credentials | Blocked |
| `measure:schedule-api -- --year=2026 --month=6` | Not executable from this workstation without an explicit service account value or split Admin credentials | Blocked |

The application deployment can use the sensitive Vercel runtime variable, but local read-only Firestore validation scripts cannot consume it because Vercel intentionally does not reveal sensitive values through env pull.

## Staging Deployment

1. Configure Preview environment variables in Vercel using the contract above, including the browser cache policy.
2. Select the Firebase target explicitly: `smart-schedule-v2`.
3. Deploy in this order — **indexes → app → rules**:
   1. Deploy the indexes and wait until every composite index shows `Ready` (Firebase Console › Firestore › Indexes, or `npx firebase-tools firestore:indexes --project smart-schedule-v2` plus the console state). Building can take minutes.

      ```powershell
      npx firebase-tools deploy --only firestore:indexes --project smart-schedule-v2
      ```

   2. Deploy the Vercel Preview application and verify that `/api/schedules` has working Firebase Admin credentials.
   3. Deploy the rules **only when Preview uses its own Firebase project.** Today Preview and Production share `smart-schedule-v2` (step 2 above, the single Admin credential in "Environment Contract", and the targets in "Production Evidence"). Rules deployed here would go live in front of the **older production app**, which is still serving users, and that is the hazard described in the section below. With the shared project, skip this step and deploy rules in "Production Promotion And Rollback" step 7, after the production app is promoted and `/api/schedules` is verified. With a separate staging project:

      ```powershell
      npx firebase-tools deploy --only firestore:rules --project <staging-project>
      ```

4. Smoke test after these steps. With the shared project the Preview app runs against the **current production rules**, not the new ones. New reads that those rules deny fall back as described below, so a `permission-denied` listener message in the Preview console is not a failure here. Apply the "no `permission-denied`" check in "Role Smoke Test" after Production step 7.

### Why indexes and rules sit on opposite sides of the app

The two have opposite ordering constraints, so never deploy `firestore:rules,firestore:indexes` together. "The app" below is whichever app runs against the Firebase project you deploy to. While Preview shares `smart-schedule-v2` with Production, that is the live production app, even during staging. So rules for the shared project go out only in Production step 7, after promotion. Indexes are additive, so deploying them during staging is safe.

- **Indexes go before the app.** A composite index is additive: the old app never queries it, so creating it early is harmless. The new app fails every query that needs an index still in `Building` (past incidents: `houseCoachShifts (coachId, date)`, `scheduleScenarios (ownerId, year, month, updatedAt)`). The CLI asks before deleting indexes that are missing from `firestore.indexes.json`; answer **No** while the live app may still use them, and remove them in a later release.
- **Rules go after the app.** In this repo rules releases mostly *tighten* access: direct browser schedule writes were blocked once the app wrote through `/api/schedules` (2026-05), and the house coach lost direct `clients`/`schedules` reads once search went through `/api/clients/search` (2026-08). Tightened rules in front of an older app break every open tab of that app. Rules that *open* access for new code (`directories/workers`, `scheduleVersions`) ship in the same file, and the new code is written to tolerate `permission-denied` until the rules are deployed — derived documents fall back to their source collections (`docs/development/operations-scenarios.md` scenario 4) and the calendar treats a denied `scheduleVersions` listener as "no signal". If a release ever adds a read that has no such fallback, deploy that opening-only rules change on its own before the app, and only when it tightens nothing the live app uses.

| Deployment Evidence | Value | Status |
| --- | --- | --- |
| Firebase target project | `smart-schedule-v2` confirmed via Firebase CLI | Selected |
| Index deployment output | 2026-05-26: `firebase deploy --only firestore:indexes --project smart-schedule-v2` succeeded | Passed |
| Vercel Preview deployment | `4nN584uD8`, commit `56874e8`, status `Ready` | Passed |
| Preview Admin credential check | API route present; Preview intentionally lacks the Production-only Admin secret | Recorded |
| Index definitions after deploy | 13 composite index definitions visible through Firebase CLI | Passed |

### Preview Evidence (2026-06-19)

| Check | Evidence | Status |
| --- | --- | --- |
| Vercel Preview deployment | `Cnn6aukAE87BqbtjuSnRsn9Wxqib`, URL `smart-schedule-v2-lmophmv1p-a-crypto0s-projects.vercel.app`, build completed | Passed |
| Direct public smoke | `npm run smoke:remote` returned `401` on `/login` because the Preview deployment is protected | Blocked |
| Protected preview access | Temporary Vercel share access returned HTTP `200` for `/login`, `/dashboard`, `/calendar`, and `/settings` | Passed |
| Preview runtime logs | No `error` or `fatal` runtime logs found in the last 2 hours | Passed |
| Preview role smoke | `SMOKE_*` role test account environment variables are not configured in Vercel or the local shell | Blocked |

## Role Smoke Test

Automated no-write API smoke is available after a Preview URL and role test accounts exist:

```powershell
$env:VERCEL_PREVIEW_URL = "https://<preview>.vercel.app"
$env:SMOKE_FIREBASE_API_KEY = "<firebase-web-api-key>"
$env:SMOKE_ADMIN_LOGIN_ID = "<admin-login-id>"
$env:SMOKE_ADMIN_PASSWORD = "<admin-password>"
$env:SMOKE_STAFF_LOGIN_ID = "<staff-login-id>"
$env:SMOKE_STAFF_PASSWORD = "<staff-password>"
$env:SMOKE_COACH_LOGIN_ID = "<coach-login-id>"
$env:SMOKE_COACH_PASSWORD = "<coach-password>"
$env:SMOKE_WORKER_LOGIN_ID = "<worker-login-id>"
$env:SMOKE_WORKER_PASSWORD = "<worker-password>"
npm.cmd run smoke:remote:roles
```

The automated smoke signs in through Firebase Auth REST and sends intentionally invalid no-write payloads to server APIs. Expected statuses prove each role reaches or is blocked by the correct server-side gate without creating production data.

| Role | Must Succeed | Must Be Blocked | Result |
| --- | --- | --- | --- |
| admin | Manage schedules/patterns for every client; manage accounts | None in normal admin flow | Server API path passed; direct client schedule create was denied by deployed rules |
| staff | Manage assigned-client schedules, todos and patterns | Modify an unassigned client or center-wide todo | Pending |
| coach | Read permitted calendar information | All writes and pattern listener errors | Pending |
| worker | Read own schedules and assigned-client todos | Other workers' schedules, house-coach data and all writes | Pending |

Also verify:

- Browser console contains no `permission-denied` listener errors. With the shared Firebase project, check this only after Production step 7 has deployed the new rules (see "Staging Deployment" step 4).
- Vercel Function logs contain no Firebase Admin credential failures for `/api/setup` or `/api/admin/*`.
- Firebase Console shows no index `Building` or `Error` state after the test.

## Production Promotion And Rollback

Production promotion sequence:

1. Confirm all local and staging gates above have recorded passing evidence.
2. Configure the same server-only Firebase Admin credential contract for Vercel Production.
3. Confirm whether this deployment is used on shared PCs, such as center PCs that several staff log in to (공유 PC가 있는 배포인지 확인하고 두 변수를 설정). If yes, set `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0` and `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1` for Production before the build, clear the site data once on PCs that already ran the default build, and record the decision with the release evidence. Tell staff on those PCs to close the browser after logging out, because the sessionStorage carryover summary is not covered by either variable (see the limits above). If no, record that the default persistent cache was kept on purpose.
4. Deploy `firestore:indexes` to the explicitly selected Firebase project and wait until every composite index is `Ready` (see "Why indexes and rules sit on opposite sides of the app" above).
5. Promote the verified API-backed Vercel artifact or deploy the production branch.
6. Verify `/api/schedules` is live with valid Admin credentials before changing rules.
7. Deploy `firestore:rules` to the same project.
8. Repeat the role smoke tests and inspect Firestore Usage and Vercel Function logs.

### Production Evidence (2026-05-26)

| Check | Evidence | Status |
| --- | --- | --- |
| Initial application promotion sequence | `master` fast-forwarded to commit `56874e8`; `https://smart-schedule-v2.vercel.app/api/schedules` changed from `404` to `405` | Passed |
| Server credential path | Authenticated empty `POST /api/schedules` returned `400 Invalid schedule batch size`, proving Firebase Admin initialization and editor verification completed without writing | Passed |
| Server Firestore validation path | Authenticated no-write request for a missing client returned `409 inactive-client` | Passed |
| Post-smoke API hardening | Production reserved-ID no-write request returned `400 invalid-schedule-input` after the follow-up deployment | Passed |
| Firestore indexes | `firestore:indexes` deployed to `smart-schedule-v2` before rules; definitions were listed successfully afterward | Passed |
| Firestore rules | `firestore:rules` released only after the API and Admin credential checks passed | Passed |
| Rules enforcement smoke | Authenticated direct REST create attempt on `schedules` returned `403 PERMISSION_DENIED`; no document was created | Passed |

The remaining complete role matrix and quota load measurement require representative worker/staff/coach sessions and measured operational traffic; the automated emulator suite covers their allow/deny rule boundaries for this release.

### Production Evidence (2026-06-19)

| Check | Evidence | Status |
| --- | --- | --- |
| GitHub push | `master` pushed from `0d52603` to `e5664e61ab0801d918c9213beb2e02c988014838` | Passed |
| Vercel production deployment | `dpl_BsFRt744w9n5fjqVjxuUWFsvmxzs`, alias `smart-schedule-v2.vercel.app`, state `READY` | Passed |
| Remote HTML smoke | `npm run smoke:remote` against `https://smart-schedule-v2.vercel.app` returned `200` for `/login`, `/dashboard`, `/calendar`, and `/settings` | Passed |
| Remote Playwright smoke | `npm run test:e2e:remote`: `12` passed, `3` skipped because role login env is absent | Passed with skips |
| Remote accessibility smoke | `npm run test:a11y`: `12` passed, critical WCAG 2A/2AA violations `0` | Passed |
| Runtime logs | No `error` or `fatal` production runtime logs found in the last 2 hours | Passed |
| Production env presence | Public Firebase env and sensitive `FIREBASE_SERVICE_ACCOUNT_KEY` are configured in Vercel Production | Present |
| Strict readiness | `SETUP_BOOTSTRAP_SECRET` and `SETUP_BOOTSTRAP_SECRET_ROTATED` are not configured in the pulled/visible environment | Blocked |
| Role API smoke | `SMOKE_FIREBASE_API_KEY` and role test account variables are not configured in Vercel or the local shell | Blocked |

Current evidence supports a production read-only UI release check, but not the full 98%+ gate. The full gate still requires explicit role smoke credentials and a locally usable Firebase Admin credential for read-only data validation.

Rollback sequence:

1. Promote or redeploy the previous known-good Vercel deployment.
2. Re-deploy the previous Git revision's `firestore.rules`. Leave the indexes in place: an extra composite index does not break older code, and deleting one the restored app still queries does. Answer **No** if the CLI offers to delete indexes.
3. Repeat admin/staff/coach/worker read and write smoke checks.
4. Record the rollback reason and Firestore usage after restoration.

## References

- Firebase Firestore pricing and free quota: <https://firebase.google.com/docs/firestore/pricing>
- Firebase CLI deploy and `firebase.json`: <https://firebase.google.com/docs/cli>
- Vercel environments: <https://vercel.com/docs/deployments/custom-environments>
- Vercel environment variables: <https://vercel.com/docs/projects/environment-variables>

## Additional release gates added after hardening

Use these checks before a Preview/Production promotion when credentials are available:

```powershell
npm.cmd run release:verify:preview -- --year=2026 --month=6
npm.cmd run release:verify:production -- --year=2026 --month=6
```

### Release verification gate

`scripts/release-verify.js` runs these 12 steps in order and stops at the first failure (the list itself is `scripts/release-verify-core.js`; `tests/scripts/releaseVerify.test.ts` fails if a step calls an npm script missing from `package.json` or passes `--yes`). Production verification must remain read-only.

| # | Step | Firestore reads (production data) |
| ---: | --- | --- |
| 1-6 | `lint`, `npm test`, `build`, `test:rules` (emulator), `npm audit --audit-level=high`, `git diff --check` | 0 |
| 7 | `smoke:vercel-readiness:strict` | 0 (env and files only) |
| 8 | `check:roles` | one per `users` document (hundreds) |
| 9 | `measure:schedule-api -- --year --month` | `count()` plus one `limit(1)` lookup per sampled save; an upper bound is printed before it starts: 2 + workers + 2 x clients + 3 per sampled save + dual-role coach windows. About 1,400 for 150 workers, 130 clients, 4 dual-role coaches, `--sample=20` (280 saves) |
| 10 | `smoke:remote:<target>` | tens: 4 role sign-ins x 3 no-write API probes that stop at the server gate |
| 11 | `test:e2e:remote` | 0 without `SMOKE_ADMIN_*`; with it, 3 cold admin sessions (mobile, tablet, desktop), each the admin per-session value of `measure:read-budget` |
| 12 | `test:a11y` | 0 (signed-out pages) |

The whole gate costs roughly 1,500-3,500 reads (3-7% of the 50,000 reads/day Spark quota; the upper end is with `SMOKE_ADMIN_*` set), and it shares that quota with the people using the app. **Run it right after Pacific midnight (태평양 자정 직후 실행 권장)** — 16:00 KST during US daylight time, 17:00 KST otherwise — so it uses the start of a fresh day instead of the end of a day that may already be close to the limit.

Legacy migration dry-runs are **not** part of the gate (종합분석 A1-004 · A1-005). The old list called `migrate:type-a-bonus-cap`, which was deleted in 2026-09, so the gate always stopped at step 10. The remaining dry-runs passed `--yes`, skipping the read guard: `migrate:midnight-split` alone reads every 활동지원·자부담 schedule and every holiday (tens of thousands of reads). Without `--yes` the guard prints the estimate and exits 1, so it cannot be a passing gate step either. Roles backfill gaps are already caught by step 8. When a release does need a migration:

1. Run it without `--yes` first: `npm run migrate:<name> -- --dry-run`. It prints the estimated reads (`count()`, one read per 1,000 documents) and stops. `migrate:roles` uses the same guard (it counts `users` and needs `--yes`, since 3-6 · B5-021). A real run of any `migrate:*` writes the before-values to `backups/migrations/*.jsonl` (owner-only) and one audit log entry; move that file to secure storage afterwards.
2. If the total fits the day, run it right after Pacific midnight with `-- --dry-run --yes`, then the real run with `-- --yes`. Remember that `--dry-run` reads the same amount as the real run.
3. Take `npm run backup:export -- --yes` before the real run (`docs/deployment/firestore-backup.md`).

Individual checks remain available for targeted reruns:

```powershell
npm.cmd run check:roles
npm.cmd run measure:schedule-api -- --year=2026 --month=6
npm.cmd run smoke:vercel-readiness:strict
$env:SMOKE_TARGET="preview"; npm.cmd run smoke:remote:preview
$env:SMOKE_TARGET="production"; npm.cmd run smoke:remote:production
npm.cmd run test:e2e:remote
npm.cmd run test:a11y
```

- `check:roles` fails if any `users` document is missing a valid `role`, a non-empty valid `roles` array, a boolean `isActive`, or a name.
- `measure:schedule-api` counts the save path's read axes (see "Firestore Free-Tier Gate") without writing data and reports both human-readable metrics and a `JSON_SUMMARY` object, which the gate keeps as `schedule-api-measurement.txt`.
- Remote smoke output includes the target label and URL so Preview and Production evidence can be copied into this runbook without ambiguity.
- `test:e2e:remote` checks `/login`, `/dashboard`, `/calendar`, and `/settings` across mobile, tablet, and desktop viewports for console errors and horizontal overflow.
- `test:a11y` runs axe-core against the same critical routes and fails on critical WCAG 2A/2AA violations.
