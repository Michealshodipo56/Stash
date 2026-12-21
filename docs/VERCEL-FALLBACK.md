# Aidex on Vercel: safe preview only

Deploy the repository root with the Next.js preset and Node 22 or later. No
database or BMONI credentials are needed for this preview. The public landing
page and `GET /api/health` should load. The health response reports liveness,
not readiness for accounts, savings or payments. All existing account, AI and
savings handlers return 503 before reading or writing data on a hosted build.
The previous local prototype remains available with `npm run dev` only; do
not expose that dev server to the internet.

The existing handlers call `lib/store.ts`, which keeps state in memory and a
local JSON file. Merely configuring `DATABASE_URL` does not migrate that store.
Before promotion, move sessions, users and savings records to durable storage;
confirm ownership and membership on every read and mutation; and verify
session revocation, duplicate protection, and sandbox-only settlement on a
fresh deployment. Recover any real records from their authorized source, not
from demo seed data. Do not connect real BMONI credentials or promote this
preview as a recovery of the old backend.
