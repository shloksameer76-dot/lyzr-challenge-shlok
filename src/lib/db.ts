import type { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { createHash } from "node:crypto";

export type Q = <T = Record<string, any>>(sql: string, params?: unknown[]) => Promise<T[]>;
type Store = { q: Q; tx: <T>(fn: (q: Q) => Promise<T>) => Promise<T>; /** Brings the tables up to this version of the code. */ setUp: (schema: string, version: string) => Promise<void> };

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
-- A read says it is alive every few seconds. If it goes quiet, the next page to look carries it on.
alter table runs add column if not exists beat timestamptz;
alter table runs add column if not exists holder text;
alter table runs add column if not exists resumed int not null default 0;
-- Each visitor to a public link has desks of their own. Start over adds one. A desk counts once everything on it is in place.
create sequence if not exists desk_numbers;
create table if not exists desks (n int primary key, visitor text not null, origin text not null, ready boolean not null default false, made_at timestamptz not null default now());
create index if not exists desks_visitor on desks (visitor);
create index if not exists submissions_desk on submissions (desk);
create sequence if not exists submission_numbers;
select setval('submission_numbers', greatest((select last_value from submission_numbers), (select coalesce(max(substring(id from 4)::int), 2040) from submissions)));
-- What counts towards a visitor's limits.
create table if not exists uses (at timestamptz not null default now(), kind text not null, visitor text not null, origin text not null);
create index if not exists uses_at on uses (at);
alter table questions add column if not exists visitor text;
-- Questions asked on one page belong together, so the page can be opened again.
alter table questions add column if not exists chat text;
alter table questions add column if not exists desk int;
alter table questions add column if not exists about text;
alter table questions add column if not exists shown jsonb;
create index if not exists questions_chat on questions (chat);
-- A reply that was never read can be set aside for another. It is kept, and the record says so.
alter table documents add column if not exists aside timestamptz;
create or replace function events_are_append_only() returns trigger as $$ begin raise exception 'The record can be added to but not changed'; end $$ language plpgsql;
drop trigger if exists events_locked on events;
create trigger events_locked before update or delete or truncate on events for each statement execute function events_are_append_only();
`;

/** The tables are set up once for each version of the schema, so a cold start does not lock tables that others are reading. */
const VERSION = createHash("sha256").update(SCHEMA).digest("hex").slice(0, 16);

async function connect(): Promise<Store> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { Pool } = await import("pg");
    const pool: Pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 15_000 });
    // A free database goes to sleep and drops idle connections. The next query opens a new one.
    pool.on("error", (e) => console.error("A database connection was dropped:", e.message));
    const run = (c: { query: Pool["query"] }): Q => async (sql, params) => (await c.query(sql, params as any[])).rows as any;
    const store: Store = {
      q: run(pool),
      tx: async (fn) => {
        const c = await pool.connect();
        try { await c.query("begin"); const r = await fn(run(c as any)); await c.query("commit"); return r; }
        catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
      },
      // The lock stops two cold starts from creating the tables at the same moment.
      setUp: async (schema, version) => {
        const c = await pool.connect();
        try {
          await c.query("begin"); await c.query("select pg_advisory_xact_lock(727001)");
          await c.query("create table if not exists schema_versions (version text primary key, at timestamptz not null default now())");
          if (!(await c.query("select 1 from schema_versions where version = $1", [version])).rowCount) { await c.query(schema); await c.query("insert into schema_versions (version) values ($1)", [version]); }
          await c.query("commit");
        } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
      },
    };
    return store;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Add a Postgres database to this project.");
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR ?? ".data";
  const db: PGlite = dir === "memory" ? new PGlite() : new PGlite(dir);
  return {
    q: async (sql, params) => (await db.query(sql, params as any[])).rows as any,
    tx: (fn) => db.transaction((t) => fn(async (sql, params) => (await t.query(sql, params as any[])).rows as any)) as any,
    setUp: async (schema) => { await db.exec(schema); },
  };
}

/**
 * One connection for each server. On a laptop the code can change under a running server, which keeps its connection,
 * so the tables are brought up to date whenever the code asks for another version than the one that is ready.
 */
const g = globalThis as unknown as { __db?: { open?: Promise<Store>; ready?: Promise<Store>; version?: string } };
const store = () => {
  const s = (g.__db ??= {});
  if (s.ready && s.version === VERSION) return s.ready;
  s.version = VERSION;
  const open = (s.open ??= connect().catch((e) => { s.open = undefined; throw e; }));
  return (s.ready = open.then(async (x) => { await x.setUp(SCHEMA, VERSION); return x; }).catch((e) => { s.ready = undefined; throw e; }));
};
export const q: Q = async (sql, params) => (await store()).q(sql, params);
export const tx = async <T,>(fn: (q: Q) => Promise<T>) => (await store()).tx(fn);
