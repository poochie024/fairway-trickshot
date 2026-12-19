-- Auth tables for guest-first passkeys and one-time transfer codes.
-- Safe to apply on the live D1 database `fairway-scorebook` after worker/schema.sql
-- has already created accounts, rounds, and events.
-- Every statement is CREATE TABLE/INDEX IF NOT EXISTS. Nothing is dropped or altered.
--
--   npx wrangler d1 execute fairway-scorebook --remote --file=worker/migrations/002_accounts_auth.sql

CREATE TABLE IF NOT EXISTS account_security (
  account_id TEXT PRIMARY KEY,
  claimed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions (account_id, expires_at);

CREATE TABLE IF NOT EXISTS auth_challenges (
  challenge TEXT PRIMARY KEY,
  account_id TEXT,
  kind TEXT NOT NULL,
  origin TEXT NOT NULL,
  rp_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS passkeys (
  credential_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  alg INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_passkeys_account ON passkeys (account_id);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  lookup_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  replaced_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_recovery_lookup ON recovery_codes (lookup_hash);
CREATE INDEX IF NOT EXISTS idx_recovery_account ON recovery_codes (account_id, created_at);

CREATE TABLE IF NOT EXISTS auth_limits (
  id TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  reset_at TEXT NOT NULL
);
