-- Apply only to a new empty aidex_fallback database with synthetic data.
BEGIN;
CREATE SCHEMA aidex_preview;
CREATE TABLE aidex_preview.accounts (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text UNIQUE,
  phone text UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);
CREATE TABLE aidex_preview.sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES aidex_preview.accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON aidex_preview.sessions (expires_at);
CREATE TABLE aidex_preview.auth_budget (
  scope text PRIMARY KEY,
  hits integer NOT NULL,
  resets_at timestamptz NOT NULL
);
CREATE TABLE aidex_preview.goals (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES aidex_preview.accounts(id),
  title text NOT NULL,
  target_amount numeric(14,2) NOT NULL CHECK (target_amount > 0),
  deadline date NOT NULL,
  frequency text NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
  installment_amount numeric(14,2) NOT NULL,
  emoji text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON aidex_preview.goals (owner_id, created_at DESC, id);
COMMIT;
