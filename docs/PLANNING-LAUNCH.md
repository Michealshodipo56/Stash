# Aidex planning-only launch: staging and production

This is a fresh start with no legacy/demo accounts, history, payment credentials
or financial data. The former runtime snapshot must not be tracked or deployed.
Aidex in this mode plans how much to save; it does not move or track real
funds, collect bank or identity details, accept payment callbacks, provide
group funding, or perform automated account recovery.

## Prepare a protected pre-production deployment

1. Use **a private Vercel Preview** and a new empty **aidex_planning_staging**
   database. Do not use the public prototype database, preview fallback database,
   or production users. In an authorized administrative session, apply
   **drizzle/0001_isolated_fallback.sql**, then **drizzle/0002_planning_invites.sql**.
   **0001** creates the account, session, goal and auth-budget tables; **0002**
   adds email-bound invitations. The schema name is **aidex_preview** even
   in production; the distinct database name is enforced server-side.
2. Set these values only on the candidate preview and rebuild:
   - **NEXT_PUBLIC_AIDEX_PLANNING_ONLY=enabled** (build flag).
   - **AIDEX_PLANNING_MODE=staging** (runtime; requires Vercel Preview).
   - **AIDEX_PLANNING_ORIGIN** = the exact protected HTTPS staging origin,
     no path, port or trailing slash.
   - **AIDEX_PLANNING_DATABASE_URL** = pooled connection string for the dedicated
     staging DB role. Keep this server-side. The app role must not own schema or
     have access to the legacy/production database.
3. Only the restricted app DB role needs schema usage and permission to
   select/insert accounts, select/insert/delete sessions, select/insert/update
   goals, select/insert/update auth_budget, and select/update the invitation
   consumption state. The admin invitation-writer uses another restricted
   connection with lookup of account email and read/insert/update on invites.
4. Run **node scripts/create-planning-invite.mjs** in a private terminal with
   **AIDEX_PLANNING_INVITE_MODE=staging** and the separate
   **AIDEX_PLANNING_INVITE_DATABASE_URL**. Use synthetic email accounts only.
   For genuine invitations, the authorized operator must independently verify
   the email address and send the code exclusively to that mailbox through
   a previously trusted private channel. This script does not send emails.
   It deliberately displays the one-time code only in an interactive terminal;
   do not redirect terminal output, add it to a URL or collect it in chat/logs.
5. Verify landing clearly says planning only; **/api/health** returns
   accountsReady=true/paymentsReady=false; unsigned requests cannot read plans;
   signup without an invite fails; a wrong mailbox, expired code or reuse fails;
   two test users cannot see each other’s goals; sessions survive reload and
   logout invalidates old cookies; deposits, payouts, bank/KYC and the old
   funding routes stay off. For browser testing use a new session on the
   protected staging origin; don't use operator credentials in an app test.

## Cutover checklist

- The production deployment must be verified on a controlled candidate before
  promoting any route. **AIDEX_PLANNING_MODE=production** only runs on Vercel
  Production and only against **aidex_planning** with its separate restricted
  role, using the production canonical HTTPS origin. Never reuse staging logins,
  codes or database credentials. No self-service registration is enabled.
- Apply both migrations to the new empty production DB. Configure build/runtime
  vars only after reviewing the target. Preserve the previous deployment as a
  rollback reference, but do not restore insecure handlers publicly.
- Audit old public deployments and repository history for legacy snapshots,
  then remove public access if they can reveal sensitive stored or demo
  material. This branch is not a history rewrite.
- Review secure password recovery, data retention, account operations and
  payment integration before expanding support. Until then, access is
  invite-only and no payment providers are configured.

## Optional Neon staging smoke before Vercel cutover

Run **NEXT_PUBLIC_AIDEX_PLANNING_ONLY=enabled npm run build**. In a private
environment configure **AIDEX_REAL_STAGING_APP_URL** (the restricted staging
role), **AIDEX_REAL_STAGING_ADMIN_URL** (a staging-only fixture/cleanup role, not a database administrator),
and **AIDEX_REAL_STAGING_CONFIRM=separate-synthetic-fixtures**, then run
**node test/planning-neon-staging-smoke.mjs**. This actually runs Next on
loopback HTTP only, using the staging Neon database and simulated canonical
Host/Origin headers, and must never be pointed at production. It creates two
unique synthetic accounts, invitation rows, sessions and a planning goal, then
cleans up the exact rows. Per-scope smoke counters are removed; the shared
signup throttle is allowed to age normally. Credentials are not printed.
This complements, but does not replace, a real protected HTTPS Vercel smoke.

Fixture role minimum: USAGE on schema aidex_preview; SELECT(id,email) and DELETE
on accounts; SELECT(owner_id) and DELETE on goals; SELECT(scope) and DELETE on
auth_budget; SELECT(email), INSERT(email,token_hash,expires_at), and DELETE on
invites. Account cleanup cascades into sessions; do not grant separate session
access to the fixture role. Keep the fixture role restricted to this isolated
staging database and do not grant CREATE, replication, ownership or access to
production. The app-role permissions are in pre-production step 3.
