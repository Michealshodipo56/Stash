# Aidex: isolated nonpayment fallback

This review branch adds durable password accounts, server-validated and revocable
sessions, self-profile read, and private individual goal planning. It does **not**
restore the Oracle/local-file records, reconnect existing accounts, verify email
or phone ownership, or enable any BMONI, bank/KYC, money or member workflows.
Do not provide real credentials, identifiers, or bank information to this preview.
Never configure these variables on the production deployment.

## Start a private preview

1. Protect the Vercel preview with restricted deployment access. In a separate
   disposable Neon database named **aidex_fallback**, run
   **drizzle/0001_isolated_fallback.sql** with an administrative direct
   connection. Do not run it against a production database. Use a restricted
   app DB role with only schema USAGE and SELECT/INSERT/UPDATE/DELETE needed by
   the tables; it must not have access to live databases or data. Use a pooled
   connection for the app, preferably a restricted database-specific role.
2. Set preview-only env vars at build and runtime: **NEXT_PUBLIC_AIDEX_DURABLE_PREVIEW=enabled**,
   **AIDEX_FALLBACK_MODE=isolated-preview**, **AIDEX_FALLBACK_DATABASE_URL** for
   the disposable database, and **AIDEX_FALLBACK_ORIGIN** for the one exact
   HTTPS origin (no path or trailing slash). For synthetic self sign-up, set
   **AIDEX_FALLBACK_SIGNUP=enabled** in this protected preview; turn it off
   once the test accounts are made. No BMONI or production secrets.
3. Confirm **/api/health** reports accountsReady true and paymentsReady false.
   Create two synthetic users through signup, reload dashboards, create a
   planning goal and verify it is accessible only to its authenticated owner.
   Check logout revokes the cookie, and direct payment/KYC routes fail closed.
4. Use the test data only. Capacity and persistence on hosted Neon, deployment
   protection, auth ownership/recovery and production migration are separate
   gates. The original JSON may contain demo records, insecure legacy sessions,
   sensitive KYC fields, and identity collisions under normalization. Inventory
   and reconcile it offline; never merge accounts, hashes or bank details by
   assumption. Do not switch traffic, enable money movement, or share credentials.

## Local test

Build with **NEXT_PUBLIC_AIDEX_DURABLE_PREVIEW=enabled npm run build**, then run
**node --test test/hosted-preview.test.mjs test/durable-preview.e2e.mjs** with
**@electric-sql/pglite** installed in a disposable fixture workspace. If not
resolved by default, set **AIDEX_PGLITE_MODULE** to its absolute module entry.
The test uses a local Next server plus disposable PostgreSQL (PGlite), with
the Neon HTTP transport replaced by a fixture. No real Neon or BMONI
credentials or data are read. Payment processing is not tested or simulated.

For longer-running staging, clean up expired sessions and expired auth budget
rows with maintenance queries, and keep the preview access-restricted.
