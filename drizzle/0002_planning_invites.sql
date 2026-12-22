-- Apply only to a new aidex_planning or aidex_planning_staging database
-- after 0001_isolated_fallback.sql. Not for the legacy/public app database.
CREATE TABLE aidex_preview.invites (
  email text PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  CHECK (email = lower(btrim(email)))
);
