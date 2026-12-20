-- Maalem database schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT UNIQUE,
  phone       TEXT UNIQUE,
  google_sub  TEXT UNIQUE,
  pw_hash     TEXT,
  pw_salt     TEXT,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS otp_codes (
  phone       TEXT PRIMARY KEY,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key       TEXT PRIMARY KEY,
  count     INTEGER NOT NULL,
  reset_at  INTEGER NOT NULL
);

-- A worker profile. A user with a profile is a "worker".
CREATE TABLE IF NOT EXISTS profiles (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  trade       TEXT NOT NULL,
  city        TEXT NOT NULL,
  bio         TEXT NOT NULL DEFAULT '',
  whatsapp    TEXT NOT NULL,
  years       INTEGER NOT NULL DEFAULT 0,
  avatar_key  TEXT,
  verified    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_trade_city ON profiles(trade, city);

CREATE TABLE IF NOT EXISTS portfolio (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_key   TEXT NOT NULL,
  caption     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portfolio_user ON portfolio(user_id, created_at);

CREATE TABLE IF NOT EXISTS jobs (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trade        TEXT NOT NULL,
  city         TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  budget       INTEGER,
  urgent       INTEGER NOT NULL DEFAULT 0,
  image_key    TEXT,
  status       TEXT NOT NULL DEFAULT 'open',
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_list ON jobs(status, trade, city, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_user ON jobs(user_id, created_at);

CREATE TABLE IF NOT EXISTS offers (
  id          TEXT PRIMARY KEY,
  job_id      TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  price       INTEGER NOT NULL,
  message     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  UNIQUE (job_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_offers_user ON offers(user_id, created_at);

CREATE TABLE IF NOT EXISTS reviews (
  id          TEXT PRIMARY KEY,
  worker_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  UNIQUE (worker_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reviews_worker ON reviews(worker_id, created_at);

CREATE TABLE IF NOT EXISTS reports (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  target_type  TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  reason       TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

-- Photos are stored here unless an R2 bucket is bound as BUCKET (see README).
CREATE TABLE IF NOT EXISTS images (
  key         TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

-- Maalem Pro. The API also creates these tables on first use, so existing databases need no manual step.
CREATE TABLE IF NOT EXISTS subscriptions (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  pro_until  INTEGER NOT NULL DEFAULT 0,
  pay_code   TEXT UNIQUE,
  trial_used INTEGER NOT NULL DEFAULT 0
);
-- One free month per phone number, kept after an account is deleted.
CREATE TABLE IF NOT EXISTS trial_claims (phone_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payment_claims (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, code TEXT NOT NULL, method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, handled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_claims_status ON payment_claims(status, created_at);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, code TEXT NOT NULL, months INTEGER NOT NULL,
  amount INTEGER NOT NULL, admin_id TEXT NOT NULL, created_at INTEGER NOT NULL
);
