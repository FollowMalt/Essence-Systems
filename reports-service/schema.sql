-- Essence reports database (Cloudflare D1, which is SQLite).
-- The service creates these tables by itself on first use (see SCHEMA in src/index.js).

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  app TEXT NOT NULL,
  version TEXT,
  kind TEXT NOT NULL DEFAULT 'bug',
  message TEXT NOT NULL,
  contact TEXT,
  platform TEXT,
  extra TEXT,
  ip_hash TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_app_time ON reports (app, created_at);
CREATE INDEX IF NOT EXISTS reports_ip_time ON reports (ip_hash, created_at);

CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app TEXT NOT NULL,
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  title_locked INTEGER NOT NULL DEFAULT 0,
  ai_title TEXT,
  ai_summary TEXT,
  ai_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  merged_into INTEGER,
  count INTEGER NOT NULL DEFAULT 0,
  kinds TEXT NOT NULL DEFAULT '{}',
  profile TEXT NOT NULL DEFAULT '{}',
  versions TEXT NOT NULL DEFAULT '[]',
  details TEXT NOT NULL DEFAULT '[]',
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS issues_app_status ON issues (app, status, last_seen);

CREATE TABLE IF NOT EXISTS pieces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id TEXT NOT NULL,
  issue_id INTEGER NOT NULL,
  app TEXT NOT NULL,
  area TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pieces_issue ON pieces (issue_id, created_at);
CREATE INDEX IF NOT EXISTS pieces_report ON pieces (report_id);

CREATE TABLE IF NOT EXISTS login_failures (
  ip_hash TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_failures_ip ON login_failures (ip_hash, at);
