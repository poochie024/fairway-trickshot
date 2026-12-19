-- Fairway scorebook. One row per account, one row per round, one row per analytics batch.
-- Shot lists live inside rounds.shots_json. Do not insert a row per shot.

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  waitlist_at TEXT,
  tournament_at TEXT,
  tournament_status TEXT,
  progress_json TEXT,
  progress_rev INTEGER NOT NULL DEFAULT 0,
  sessions INTEGER NOT NULL DEFAULT 0,
  active_days INTEGER NOT NULL DEFAULT 0,
  first_day TEXT,
  last_day TEXT,
  last_session TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rounds (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  seed INTEGER NOT NULL,
  status TEXT NOT NULL,
  claim_json TEXT,
  score_json TEXT,
  shots_json TEXT,
  qualifies INTEGER NOT NULL DEFAULT 0,
  sort_key INTEGER,
  reason TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_rounds_account ON rounds (account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_rounds_board ON rounds (course_id, mode, status, qualifies, sort_key);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_account ON events (account_id, created_at);
CREATE INDEX IF NOT EXISTS idx_rounds_created ON rounds (created_at);
CREATE INDEX IF NOT EXISTS idx_events_created ON events (created_at);
CREATE INDEX IF NOT EXISTS idx_accounts_updated ON accounts (updated_at);

-- Accounts that have a passkey or a recovery code. A row here means the
-- account is claimed: /v1/sync must present that account's session cookie.
-- Guest rows in `accounts` are left alone. This table is not a column add,
-- so applying it cannot rewrite existing account data.
CREATE TABLE IF NOT EXISTS account_security (
  account_id TEXT PRIMARY KEY,
  claimed_at TEXT NOT NULL
);

-- Opaque session tokens. Only the SHA-256 hex of the cookie value is stored.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions (account_id, expires_at);

-- WebAuthn challenges. Single-use, deleted on verify. expires_at is ISO-8601.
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

-- One-time device transfer codes. lookup_hash finds the row (SHA-256 of the
-- code). code_hash is SHA-256(salt || code) and is what we compare.
-- Generating a new code sets replaced_at on the previous unused one.
-- Redeeming sets used_at. A used or replaced code cannot be redeemed again.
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
