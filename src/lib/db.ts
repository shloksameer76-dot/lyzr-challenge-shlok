import type { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";

export type Q = <T = Record<string, any>>(sql: string, params?: unknown[]) => Promise<T[]>;
type Store = { q: Q; tx: <T>(fn: (q: Q) => Promise<T>) => Promise<T> };

const SCHEMA = `
create table if not exists submissions (
  id text primary key, insured text not null, subject text not null, broker text not null, contact text not null, email text not null,
  body text not null, received_at timestamptz not null, status text not null default 'new', owner_id text,
  effective_date text, first_response_at timestamptz, entry_ref text, sample text, next_event int not null default 1
);
create table if not exists documents (
  id text primary key, submission_id text not null references submissions(id), ref text not null, filename text not null,
  sha256 text not null, bytes bytea not null, lines jsonb not null, added_at timestamptz not null default now(), added_by text not null,
  unique (submission_id, ref)
);
create table if not exists runs (
  id text primary key, submission_id text not null references submissions(id), version int not null, status text not null,
  stage text, started_at timestamptz not null default now(), finished_at timestamptz, stale boolean not null default false,
  result jsonb not null, error text, unique (submission_id, version)
);
create table if not exists prompts (hash text primary key, stage text not null, body text not null, first_used timestamptz not null default now());
create table if not exists events (
  submission_id text not null references submissions(id), idx int not null, at text not null, actor text not null, role text not null,
  type text not null, summary text not null, payload text not null, prev_hash text not null, hash text not null,
  primary key (submission_id, idx)
);
create table if not exists policy_entries (
  ref text primary key, submission_id text not null, entered_at timestamptz not null default now(), entered_by text not null,
  fields jsonb not null, decision text, decided_by text, decided_at timestamptz
);
create table if not exists model_calls (at timestamptz not null default now(), ok boolean);
create index if not exists model_calls_at on model_calls (at);
create table if not exists questions (at timestamptz not null default now(), asked_by text not null, question text not null, answer text);
create table if not exists sign_in_attempts (at timestamptz not null default now(), key text not null);
alter table submissions add column if not exists desk int not null default 1;
alter table runs add column if not exists note text;
create or replace function events_are_append_only() returns trigger as $$ begin raise exception 'The record can be added to but not changed'; end $$ language plpgsql;
drop trigger if exists events_locked on events;
create trigger events_locked before update or delete or truncate on events for each statement execute function events_are_append_only();
`;

async function connect(): Promise<Store> {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool: Pool = new Pool({ connectionString: url, max: 5 });
    const run = (c: { query: Pool["query"] }): Q => async (sql, params) => (await c.query(sql, params as any[])).rows as any;
    const store: Store = {
      q: run(pool),
      tx: async (fn) => {
        const c = await pool.connect();
        try { await c.query("begin"); const r = await fn(run(c as any)); await c.query("commit"); return r; }
        catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
      },
    };
    // The lock stops two cold starts from creating the tables at the same moment.
    const c = await pool.connect();
    try { await c.query("begin"); await c.query("select pg_advisory_xact_lock(727001)"); await c.query(SCHEMA); await c.query("commit"); }
    catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
    return store;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Add a Postgres database to this project.");
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? ".data";
  const db: PGlite = dir === "memory" ? new PGlite() : new PGlite(dir);
  await db.exec(SCHEMA);
  return {
    q: async (sql, params) => (await db.query(sql, params as any[])).rows as any,
    tx: (fn) => db.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any)) as any,
  };
}

const g = globalThis as unknown as { __store?: Promise<Store> };
const store = () => (g.__store ??= connect().catch((e) => { g.__store = undefined; throw e; }));
export const q: Q = async (sql, params) => (await store()).q(sql, params);
export const tx = async <T,>(fn: (q: Q) => Promise<T>) => (await store()).tx(fn);
