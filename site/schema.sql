CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('student','parent')),
  minor INTEGER NOT NULL DEFAULT 0,
  guardian_ok INTEGER NOT NULL DEFAULT 0,
  leaderboard INTEGER NOT NULL DEFAULT 0,
  recovery_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS devices (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS focus_receipts (
  id TEXT NOT NULL, user_id TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL,
  planned_min INTEGER NOT NULL, verified_min INTEGER NOT NULL, inactive_min INTEGER NOT NULL,
  source TEXT NOT NULL, PRIMARY KEY (id, user_id)
);
CREATE INDEX IF NOT EXISTS receipts_user_time ON focus_receipts(user_id, ended_at DESC);
CREATE TABLE IF NOT EXISTS parent_invites (code_hash TEXT PRIMARY KEY, child_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS parent_links (parent_id TEXT NOT NULL, child_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (parent_id, child_id));
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY, room TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL,
  created_at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS chat_room_time ON chat_messages(room, created_at DESC);
CREATE TABLE IF NOT EXISTS chat_reports (user_id TEXT NOT NULL, message_id TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(user_id, message_id));
CREATE TABLE IF NOT EXISTS chat_blocks (user_id TEXT NOT NULL, blocked_id TEXT NOT NULL, PRIMARY KEY(user_id, blocked_id));
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);
