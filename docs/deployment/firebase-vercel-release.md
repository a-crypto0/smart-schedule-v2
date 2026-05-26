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
| Unit regression suite | Passed locally | 2026-05-25: `6` files / `19` tests passed |
| Firestore Rules Emulator suite | Passed locally | 2026-05-25: `1` file / `11` tests passed with Java 21 |
| ESLint | Passed locally | 2026-05-25: non-interactive `eslint` completed with status `0` |
| Next.js production build | Passed locally | 2026-05-25: `next build` completed with status `0` |
| Diff whitespace check | Passed locally | 2026-05-25: `git diff --check` completed with no findings |

`npm audit --audit-level=high` on 2026-05-25 reported `25` vulnerabilities (`21` moderate, `4` high), including advisories for `next`, Firebase transitive dependencies, and `xlsx` (no published fix). Dependency upgrade/replacement review is a release gate before production promotion.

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
| Staging project ID | Multiple Firebase projects are accessible; staging target not identified | Pending explicit selection |
| Measurement date | Not run | Pending |
| Reads/day equivalent | Not measured | Pending |
| Writes/day equivalent | Not measured | Pending |
| Deletes/day equivalent | Not measured | Pending |
| Free-tier approval | Not evaluated | Pending |

## Staging Deployment

1. Configure Preview environment variables in Vercel using the contract above.
2. Select the staging Firebase project explicitly.
3. Deploy Firestore rules and indexes:

```powershell
npx firebase-tools use --add
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

4. Deploy or obtain a Vercel Preview URL for this branch.
5. Confirm all new composite indexes reach `Ready` before smoke testing.

| Deployment Evidence | Value | Status |
| --- | --- | --- |
| Firebase staging project | Candidate projects visible via CLI; no safe target specified | Pending explicit selection |
| Rules/index deployment output | Not run | Pending |
| Vercel Preview URL | Not supplied | Pending |
| Index state | Not inspected | Pending |

## Role Smoke Test

| Role | Must Succeed | Must Be Blocked | Result |
| --- | --- | --- | --- |
| admin | Manage schedules/patterns for every client; manage accounts | None in normal admin flow | Pending |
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
3. Deploy `firestore:rules,firestore:indexes` to the explicitly selected production Firebase project.
4. Wait for index readiness.
5. Promote the verified Vercel Preview artifact or deploy the production branch.
6. Repeat the role smoke tests and inspect Firestore Usage and Vercel Function logs.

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
