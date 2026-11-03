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

Decide the browser cache policy per deployment. The default keeps the Firestore data a user has viewed (such as client names, shift times and notes) in IndexedDB after logout, chosen on purpose to stay under the 50,000 reads/day Spark limit. Deployments used on shared PCs set both values below. Both are `NEXT_PUBLIC_` values, so Next.js inlines them at build time: rebuild and redeploy after changing them.

```dotenv
# Unset = default (persistent IndexedDB, kept after logout).
# Shared-PC deployments:
NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0
NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1
```

| Variable | Unset (default) | Shared-PC value and effect |
| --- | --- | --- |
| `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE` | Persistent. The Firestore SDK cache (`persistentLocalCache`, multi-tab, `CACHE_SIZE_UNLIMITED`) and the calendar client-month cache (IndexedDB `smart-schedule-data`; entries older than 24 h are ignored on read but not deleted, 300 entries max) live in IndexedDB. Any value other than `0` keeps this. | `0`: neither cache writes Firestore data to IndexedDB; both stay in memory only. Every reload re-reads its listeners and the client-month results, so daily reads rise. |
| `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT` | Logout keeps both IndexedDB caches; only the in-memory client-month cache is cleared. | `1` (only exactly `1`): when the persistent cache is on, the in-app logout terminates Firestore, calls `clearIndexedDbPersistence`, and clears the client-month IndexedDB store. With `PERSISTENT_CACHE=0` there is nothing in IndexedDB for it to clear. |

Limits to know before relying on these (`src/lib/firebase.ts`, `src/services/client-month-cache.ts`, `src/lib/auth-context.tsx`):

- `PERSISTENT_CACHE=0` is the setting that keeps these two caches out of IndexedDB. `CLEAR_CACHE_ON_LOGOUT=1` with the persistent cache on clears only on an explicit in-app logout: closing the browser, a deactivated account being signed out, or another open tab (the Firestore clear then fails and is skipped silently) leaves the data. The Firebase reference for `clearIndexedDbPersistence` likewise recommends not enabling persistence at all when cached data must not leak between user sessions.
- Switching an existing deployment to `PERSISTENT_CACHE=0` does not remove IndexedDB data left by earlier default sessions, because with `0` the app never opens IndexedDB. Clear the site data once in the browser on those PCs.
- Neither variable covers a third browser cache: the per-tab carryover summary in sessionStorage (`historical-{uid}-{roles}-{year}-{month}`, written by `useCalendarData` through `src/utils/scheduleHistoryCache.ts` while the 현황 panel or another carryover consumer is open). It holds client IDs and monthly hours and bonus hours per service for the user's whole role scope (every client for an admin), without names. The in-app logout navigates within the same tab and does not clear it, and its 15-minute TTL is checked only when the same key is read again, so it stays until the tab or browser is closed (browsers can also save sessionStorage to disk for session restore). On shared PCs, close the browser after logging out (종합분석 C-055 · A4-006).
- The emulator build (`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1`) never uses the persistent cache.

Schedule create/update operations now execute through `/api/schedules`. The server recalculates payable hours and validates active target clients, assignments, overlaps, hard limits, and stored care-coach annual-limit types in a Firestore transaction. It writes private `scheduleMutationLocks` documents to serialize overlapping date or annual-limit mutations; do not grant browser access to that collection.
The API also rejects empty, slash-containing, and Firestore-reserved (`__...__`) document IDs before opening document references.
Worker schedule reads are constrained by both `workerId` and assigned `clientId` scope; deploy the accompanying composite indexes before enabling the remediated client in staging.
Assigned staff may update only client service-setting fields and their generated `updatedAt` metadata; client activation and assignment changes remain admin-only at the rules boundary.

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

Schedule API mutation approval uses a stricter per-action threshold:

| Metric | Approval Threshold |
| --- | ---: |
| Single care-coach schedule mutation read candidates | <= 1,000 |
| Representative daily read candidates from `measure:schedule-api` | <= 35,000 |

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
3. Deploy the remediated Vercel Preview application and verify that `/api/schedules` has working Firebase Admin credentials.
4. Only after the API-backed application is available against this Firebase target, deploy Firestore rules and indexes:

```powershell
npx firebase-tools deploy --only firestore:rules,firestore:indexes --project smart-schedule-v2
```

5. Confirm all new composite indexes reach `Ready` before smoke testing.

Do not deploy the remediated rules in front of an older application deployment: the rules intentionally reject direct browser schedule creates/updates, while the remediated app writes through `/api/schedules`.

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

- Browser console contains no `permission-denied` listener errors.
- Vercel Function logs contain no Firebase Admin credential failures for `/api/setup` or `/api/admin/*`.
- Firebase Console shows no index `Building` or `Error` state after the test.

## Production Promotion And Rollback

Production promotion sequence:

1. Confirm all local and staging gates above have recorded passing evidence.
2. Configure the same server-only Firebase Admin credential contract for Vercel Production.
3. Confirm whether this deployment is used on shared PCs, such as center PCs that several staff log in to (공유 PC가 있는 배포인지 확인하고 두 변수를 설정). If yes, set `NEXT_PUBLIC_FIRESTORE_PERSISTENT_CACHE=0` and `NEXT_PUBLIC_CLEAR_CACHE_ON_LOGOUT=1` for Production before the build, clear the site data once on PCs that already ran the default build, and record the decision with the release evidence. Tell staff on those PCs to close the browser after logging out, because the sessionStorage carryover summary is not covered by either variable (see the limits above). If no, record that the default persistent cache was kept on purpose.
4. Promote the verified API-backed Vercel artifact or deploy the production branch.
5. Verify `/api/schedules` is live with valid Admin credentials before changing rules.
6. Deploy `firestore:rules,firestore:indexes` to the explicitly selected Firebase project and wait for index readiness.
7. Repeat the role smoke tests and inspect Firestore Usage and Vercel Function logs.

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
2. Re-deploy the previous Git revision's `firestore.rules` and `firestore.indexes.json`.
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

The release verification scripts run the local gate, strict Vercel/Firebase readiness, roles dry-run, roles data quality, schedule API read measurement, remote role smoke, remote Playwright smoke, and remote accessibility checks. Production verification must remain read-only; do not set `SMOKE_WRITE_MODE` for Production unless it is explicitly `read-only`.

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
- `measure:schedule-api` reads representative schedule and house-coach-shift ranges without writing data and reports both human-readable metrics and a `JSON_SUMMARY` object.
- Remote smoke output includes the target label and URL so Preview and Production evidence can be copied into this runbook without ambiguity.
- `test:e2e:remote` checks `/login`, `/dashboard`, `/calendar`, and `/settings` across mobile, tablet, and desktop viewports for console errors and horizontal overflow.
- `test:a11y` runs axe-core against the same critical routes and fails on critical WCAG 2A/2AA violations.
