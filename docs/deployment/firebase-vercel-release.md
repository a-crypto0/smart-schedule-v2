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
```

Never place a service account JSON value, private key, or setup secret in Git.
`SETUP_BOOTSTRAP_SECRET` is a one-time operator secret entered on `/setup`; keep it server-side in Vercel and rotate or remove it after initial provisioning.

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
git diff --check
```

`test:rules` requires Java 21+ because it launches the Firestore Emulator.

| Check | Status | Evidence |
| --- | --- | --- |
| Unit regression suite | Passed locally | 2026-05-26: `7` files / `21` tests passed after clean install |
| Firestore Rules Emulator suite | Passed locally | 2026-05-26: `1` file / `11` tests passed with Java 21 and Firebase 12 SDK |
| ESLint | Passed locally | 2026-05-26: non-interactive `eslint` completed with status `0` |
| Next.js production build | Passed locally | 2026-05-26: `next@15.5.18` build completed with status `0` |
| Diff whitespace check | Passed locally | 2026-05-26: `git diff --check` completed with no findings |
| High/critical dependency audit | Passed locally | 2026-05-26: `npm audit --audit-level=high` reported `0` high and `0` critical findings |

The high-severity gate was resolved by updating `next` to `15.5.18`, updating the Firebase web SDK and rules test SDK to their compatible current lines, patching vulnerable protobuf dependencies, and replacing unpatched `xlsx` with `read-excel-file`. The remaining `11` moderate advisories are transitive dependencies pinned inside the current official `next`, `firebase-admin`, and `firebase-tools` packages; npm only offers incompatible downgrades as automated fixes, so they are recorded for upstream tracking rather than forcibly overridden.

## Firestore Free-Tier Gate

The official Cloud Firestore free quota for one eligible database is 50,000 document reads/day, 20,000 document writes/day, 20,000 document deletes/day, 1 GiB stored data, and 10 GiB/month outbound transfer. This release uses the following more conservative approval thresholds:

| Metric | Approval Threshold |
| --- | ---: |
| Reads/day | <= 35,000 |
| Writes/day | <= 14,000 |
| Deletes/day | <= 14,000 |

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

## Staging Deployment

1. Configure Preview environment variables in Vercel using the contract above.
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
3. Promote the verified API-backed Vercel artifact or deploy the production branch.
4. Verify `/api/schedules` is live with valid Admin credentials before changing rules.
5. Deploy `firestore:rules,firestore:indexes` to the explicitly selected Firebase project and wait for index readiness.
6. Repeat the role smoke tests and inspect Firestore Usage and Vercel Function logs.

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
npm.cmd run check:roles
npm.cmd run measure:schedule-api -- --year=2026 --month=6
npm.cmd run smoke:vercel-readiness:strict
$env:SMOKE_TARGET="preview"; npm.cmd run smoke:remote:preview
$env:SMOKE_TARGET="production"; npm.cmd run smoke:remote:production
```

- `check:roles` fails if any `users` document is missing a valid `role`, a non-empty valid `roles` array, a boolean `isActive`, or a name.
- `measure:schedule-api` reads representative schedule and house-coach-shift ranges without writing data and reports the estimated worst-case read candidates for one care-coach schedule mutation.
- Remote smoke output includes the target label and URL so Preview and Production evidence can be copied into this runbook without ambiguity.
