const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      BEGIN;
      CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS excluded_playlist_videos (
        playlist_id TEXT NOT NULL, video_id TEXT NOT NULL, fetched_at TEXT NOT NULL,
        PRIMARY KEY(playlist_id,video_id)
      );
      CREATE TABLE IF NOT EXISTS daily_pair_sets (
        date TEXT NOT NULL, hard INTEGER NOT NULL CHECK(hard IN (0,1)),
        video_ids TEXT NOT NULL, PRIMARY KEY(date,hard)
      );
      CREATE TABLE IF NOT EXISTS default_channels (input TEXT PRIMARY KEY, channel_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS channel_aliases (input TEXT PRIMARY KEY, channel_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, google_sub TEXT UNIQUE, email TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      CREATE TABLE IF NOT EXISTS user_hidden_videos (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        video_id TEXT NOT NULL, hidden_at TEXT NOT NULL, PRIMARY KEY(user_id,video_id)
      );
      CREATE TABLE IF NOT EXISTS video_reports (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        video_id TEXT NOT NULL, created_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','dismissed','actioned')),
        PRIMARY KEY(user_id,video_id)
      );
      CREATE INDEX IF NOT EXISTS video_reports_user_date ON video_reports(user_id,created_at);
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      CREATE TABLE IF NOT EXISTS user_channels (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        key TEXT NOT NULL, name TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0,1)),
        blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1)),
        removed INTEGER NOT NULL DEFAULT 0 CHECK(removed IN (0,1)),
        PRIMARY KEY(user_id,key)
      );
      -- Personal references survive expiry/removal of the YouTube cache.
      CREATE TABLE IF NOT EXISTS bookmarks (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        video_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
        saved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        PRIMARY KEY(user_id,video_id)
      );
      CREATE TABLE IF NOT EXISTS daily_pairs (
        date TEXT PRIMARY KEY, video_ids TEXT NOT NULL,
        featured_comment_ids TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS picks (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        date TEXT NOT NULL, video_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        PRIMARY KEY(user_id,date)
      );
      CREATE TABLE IF NOT EXISTS gimyo_comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        video_id TEXT NOT NULL, text TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
        hidden_by TEXT CHECK(hidden_by IN ('auto','admin')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      CREATE TABLE IF NOT EXISTS comment_recs (
        comment_id INTEGER NOT NULL REFERENCES gimyo_comments(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        PRIMARY KEY(comment_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS reports (
        id INTEGER PRIMARY KEY,
        comment_id INTEGER NOT NULL REFERENCES gimyo_comments(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','actioned','dismissed')),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        UNIQUE(comment_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, uploads_playlist_id TEXT,
        fetched_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS videos (
        id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, channel_name TEXT NOT NULL,
        title TEXT NOT NULL, duration_sec INTEGER NOT NULL, published_at TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]', made_for_kids INTEGER CHECK(made_for_kids IN (0,1)),
        embeddable INTEGER CHECK(embeddable IN (0,1)), fetched_at TEXT NOT NULL,
        fixture INTEGER NOT NULL DEFAULT 0 CHECK(fixture IN (0,1))
      );
      CREATE TABLE IF NOT EXISTS yt_comments (
        id TEXT PRIMARY KEY, video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
        text TEXT NOT NULL, like_count INTEGER NOT NULL DEFAULT 0,
        time_links TEXT NOT NULL DEFAULT '[]', fetched_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS comment_fetches (
        video_id TEXT PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
        fetched_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hidden_videos (
        video_id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', channel_name TEXT NOT NULL DEFAULT '',
        hidden_at TEXT NOT NULL, hidden_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        hidden INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS yt_comments_video_id ON yt_comments(video_id);
      CREATE INDEX IF NOT EXISTS excluded_playlist_video_date ON excluded_playlist_videos(video_id,fetched_at);
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY, actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        actor_email TEXT NOT NULL, action TEXT NOT NULL, target_id TEXT, detail TEXT NOT NULL DEFAULT '',
        at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
    `);
    if (!db.prepare('PRAGMA table_info(gimyo_comments)').all().some(column => column.name === 'hidden_by')) {
      db.exec("ALTER TABLE gimyo_comments ADD COLUMN hidden_by TEXT CHECK(hidden_by IN ('auto','admin'))");
    }
    const videoColumns=new Set(db.prepare('PRAGMA table_info(videos)').all().map(c=>c.name));
    for(const [name,type] of Object.entries({view_count:'INTEGER',standard_tags:'TEXT DEFAULT NULL',hard_only:'INTEGER NOT NULL DEFAULT 1',pipeline_hidden:'INTEGER NOT NULL DEFAULT 0',rules_version:"TEXT NOT NULL DEFAULT ''"})) {
      if(!videoColumns.has(name))db.exec(`ALTER TABLE videos ADD COLUMN ${name} ${type}`);
    }
    db.exec('COMMIT');
    return db;
  } catch (error) { db.close(); throw error; }
}
function kstDate(date = new Date()) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
module.exports = { openDb, kstDate };
