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
