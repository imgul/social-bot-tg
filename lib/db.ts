/** Dual-dialect data layer:
 *  - local dev: node:sqlite (file in ./data)
 *  - Vercel/production: Postgres via DATABASE_URL (e.g. Supabase pooler)
 *
 * SQL is written once with `?` placeholders and converted to $n for Postgres.
 * Booleans are stored as 0/1 integers, JSON as TEXT — identical in both engines.
 */

import fs from "fs";
import path from "path";

export type Row = Record<string, any>;

let sqliteDb: any = null;
let pgPool: any = null;
let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

const isPostgres = () => !!process.env.DATABASE_URL;

// ---------------------------------------------------------------- drivers

async function getSqlite() {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync } = await import("node:sqlite");
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  sqliteDb = new DatabaseSync(path.join(dir, "app.db"));
  sqliteDb.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  return sqliteDb;
}

async function getPg() {
  if (pgPool) return pgPool;
  const { Pool } = await import("pg");
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 5,
  });
  return pgPool;
}

/** Convert `?` placeholders to Postgres $1..$n (queries never contain literal `?`). */
function toPgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

function normalizeParams(params: any[]): any[] {
  return params.map((p) => (p === undefined ? null : typeof p === "boolean" ? (p ? 1 : 0) : p));
}

// ---------------------------------------------------------------- queries

/** Run a query returning all rows. */
export async function q(sql: string, params: any[] = []): Promise<Row[]> {
  await ensureSchema();
  const p = normalizeParams(params);
  if (isPostgres()) {
    const pool = await getPg();
    const res = await pool.query(toPgPlaceholders(sql), p);
    return res.rows as Row[];
  }
  const db = await getSqlite();
  return db.prepare(sql).all(...p) as Row[];
}

/** First row or undefined. */
export async function q1(sql: string, params: any[] = []): Promise<Row | undefined> {
  const rows = await q(sql, params);
  return rows[0];
}

/** Execute a statement; returns rows when the SQL has RETURNING, else []. */
export async function exec(sql: string, params: any[] = []): Promise<Row[]> {
  return q(sql, params);
}

/** Run multiple statements (DDL) — Postgres: split on semicolons via pool.query multi-statement. */
async function execDdl(sql: string): Promise<void> {
  if (isPostgres()) {
    const pool = await getPg();
    await pool.query(sql);
  } else {
    const db = await getSqlite();
    db.exec(sql);
  }
}

// ---------------------------------------------------------------- schema

const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL UNIQUE,
  username TEXT,
  title TEXT NOT NULL DEFAULT '',
  description TEXT,
  default_language TEXT NOT NULL DEFAULT 'auto',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  telegram_message_id INTEGER NOT NULL,
  telegram_url TEXT,
  raw_text TEXT NOT NULL DEFAULT '',
  html_text TEXT,
  media TEXT,
  source_language TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  filter_verdict TEXT,
  category TEXT,
  category_confidence REAL,
  tags TEXT,
  translated_text TEXT,
  target_language TEXT,
  rewritten_text TEXT,
  title TEXT,
  summary TEXT,
  generated TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(channel_id, telegram_message_id)
);
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at);
CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  prompt TEXT,
  config TEXT NOT NULL DEFAULT '{}',
  UNIQUE(workflow_id, position)
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#5b8def',
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS social_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  social_account_id INTEGER REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payload TEXT,
  external_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status);
CREATE TABLE IF NOT EXISTS flows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  enabled INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  active_priority INTEGER NOT NULL DEFAULT 0,
  activated_at TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  trigger_channels TEXT NOT NULL DEFAULT '[]',
  definition TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[],"viewport":{}}',
  active_definition TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS flow_executions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  flow_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  trigger_data TEXT NOT NULL DEFAULT '{}',
  context TEXT NOT NULL DEFAULT '{}',
  definition_snapshot TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
  result TEXT,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_flow_exec_status ON flow_executions(status);
CREATE INDEX IF NOT EXISTS idx_flow_exec_flow ON flow_executions(flow_id);
CREATE TABLE IF NOT EXISTS flow_node_executions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  execution_id INTEGER NOT NULL REFERENCES flow_executions(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  node_type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  input TEXT,
  output TEXT,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  duration_ms INTEGER,
  UNIQUE(execution_id, node_id)
);
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  channel_ids TEXT NOT NULL DEFAULT '[]',
  category_ids TEXT NOT NULL DEFAULT '[]',
  stages TEXT NOT NULL DEFAULT '[]',
  platforms TEXT NOT NULL DEFAULT '[]',
  stage_config TEXT NOT NULL DEFAULT '{}',
  instructions TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT 'null',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const PG_SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  chat_id TEXT NOT NULL UNIQUE,
  username TEXT,
  title TEXT NOT NULL DEFAULT '',
  description TEXT,
  default_language TEXT NOT NULL DEFAULT 'auto',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  telegram_message_id INTEGER NOT NULL,
  telegram_url TEXT,
  raw_text TEXT NOT NULL DEFAULT '',
  html_text TEXT,
  media TEXT,
  source_language TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  filter_verdict TEXT,
  category TEXT,
  category_confidence REAL,
  tags TEXT,
  translated_text TEXT,
  target_language TEXT,
  rewritten_text TEXT,
  title TEXT,
  summary TEXT,
  generated TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  UNIQUE(channel_id, telegram_message_id)
);
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
CREATE INDEX IF NOT EXISTS idx_posts_category ON posts(category);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at);
CREATE TABLE IF NOT EXISTS workflows (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE TABLE IF NOT EXISTS stages (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  prompt TEXT,
  config TEXT NOT NULL DEFAULT '{}',
  UNIQUE(workflow_id, position)
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#5b8def',
  enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS social_accounts (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  platform TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  social_account_id INTEGER REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payload TEXT,
  external_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status);
CREATE TABLE IF NOT EXISTS flows (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  enabled INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  active_priority INTEGER NOT NULL DEFAULT 0,
  activated_at TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  trigger_channels TEXT NOT NULL DEFAULT '[]',
  definition TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[],"viewport":{}}',
  active_definition TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE TABLE IF NOT EXISTS flow_executions (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  flow_id INTEGER NOT NULL REFERENCES flows(id) ON DELETE CASCADE,
  flow_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  trigger_data TEXT NOT NULL DEFAULT '{}',
  context TEXT NOT NULL DEFAULT '{}',
  definition_snapshot TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
  result TEXT,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE INDEX IF NOT EXISTS idx_flow_exec_status ON flow_executions(status);
CREATE INDEX IF NOT EXISTS idx_flow_exec_flow ON flow_executions(flow_id);
CREATE TABLE IF NOT EXISTS flow_node_executions (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  execution_id INTEGER NOT NULL REFERENCES flow_executions(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  node_type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  input TEXT,
  output TEXT,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  duration_ms INTEGER,
  UNIQUE(execution_id, node_id)
);
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  channel_ids TEXT NOT NULL DEFAULT '[]',
  category_ids TEXT NOT NULL DEFAULT '[]',
  stages TEXT NOT NULL DEFAULT '[]',
  platforms TEXT NOT NULL DEFAULT '[]',
  stage_config TEXT NOT NULL DEFAULT '{}',
  instructions TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT 'null',
  updated_at TEXT NOT NULL DEFAULT (to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);
`;

export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  // A single in-flight promise: concurrent requests (e.g. Promise.all routes)
  // must not run DDL + seeding twice — seeding twice trips UNIQUE(workflows.key).
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await execDdl(isPostgres() ? PG_SCHEMA : SQLITE_SCHEMA);
      // Mark ready BEFORE seeding/migrating: they run queries through q() →
      // ensureSchema(), which must return immediately instead of awaiting
      // this very promise (self-deadlock).
      schemaReady = true;
      // migration: per-node stage customization (added after first release)
      try {
        await exec("ALTER TABLE automations ADD COLUMN stage_config TEXT NOT NULL DEFAULT '{}'", []);
      } catch {
        /* column already exists */
      }
      // Graph Studio additions are additive and run after schemaReady because
      // exec() itself passes through q() → ensureSchema().
      for (const migration of [
        "ALTER TABLE flows ADD COLUMN priority INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE flows ADD COLUMN active_priority INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE flows ADD COLUMN activated_at TEXT",
        "ALTER TABLE flows ADD COLUMN active_definition TEXT",
        "ALTER TABLE flow_executions ADD COLUMN definition_snapshot TEXT NOT NULL DEFAULT '{\"nodes\":[],\"edges\":[]}'",
      ]) {
        try { await exec(migration); } catch { /* already present */ }
      }
      try {
        await seedIfEmpty();
      } catch (e) {
        schemaReady = false; // failed seed retries on the next request
        schemaPromise = null;
        throw e;
      }
    })();
  }
  await schemaPromise;
}

// ---------------------------------------------------------------- helpers

export function parseJson<T>(v: any, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v === "object") return v as T;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await q1("SELECT value FROM settings WHERE key = ?", [key]);
  if (!row) return fallback;
  return parseJson<T>(row.value, fallback);
}

export async function setSetting(key: string, value: any): Promise<void> {
  const json = JSON.stringify(value ?? null);
  if (isPostgres()) {
    await exec(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      [key, json]
    );
  } else {
    await exec(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [key, json]
    );
  }
}

// ---------------------------------------------------------------- seeding

import { SEED_CATEGORIES, SEED_SETTINGS, SEED_STAGES } from "./seed-data";

async function seedIfEmpty(): Promise<void> {
  const wf = await q1("SELECT id FROM workflows WHERE key = ?", ["default"]);
  if (!wf) {
    const ins = await q(
      "INSERT INTO workflows (key, name, description, enabled) VALUES (?, ?, ?, 1) RETURNING id",
      ["default", "Default pipeline", "Filter → Categorize → Translate → Rewrite → Generate → Publish"]
    );
    const wfId = ins[0].id;
    for (let i = 0; i < SEED_STAGES.length; i++) {
      const s = SEED_STAGES[i];
      await exec(
        "INSERT INTO stages (workflow_id, key, name, enabled, position, prompt, config) VALUES (?, ?, ?, 1, ?, ?, ?)",
        [wfId, s.key, s.name, i, s.prompt ?? null, JSON.stringify(s.config ?? {})]
      );
    }
  }

  const catCount = await q1("SELECT COUNT(*) AS c FROM categories");
  if (Number(catCount?.c) === 0) {
    for (const c of SEED_CATEGORIES) {
      await exec("INSERT INTO categories (name, description, color, enabled) VALUES (?, ?, ?, 1)", [
        c.name, c.description, c.color,
      ]);
    }
  }

  for (const [k, v] of Object.entries(SEED_SETTINGS)) {
    const exists = await q1("SELECT key FROM settings WHERE key = ?", [k]);
    if (!exists) await setSetting(k, v);
  }
}

