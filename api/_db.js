// Shared database helpers for the API routes (files starting with _ are not routes).
import postgres from 'postgres';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
// Works with the Supabase or Neon connection string that Vercel adds to the project.
const raw = process.env.POSTGRES_URL || process.env.DATABASE_URL || process.env.POSTGRES_URL_NON_POOLING;
function connect(text) {
  const url = new URL(text);
  url.search = ''; // drop sslmode and provider-specific flags; SSL is set below
  return postgres(url.toString(), { ssl: 'require', prepare: false, max: 1, idle_timeout: 5, max_lifetime: 60, connect_timeout: 8 });
}
// Vercel freezes the function between requests. A connection kept from before the
// freeze can be dead without the driver noticing, and a query on it then waits
// forever (the login stayed on "Entrando…"). Each query gets a time limit; when it
// runs out, the connection is dropped and the query runs once more on a new one.
const QUERY_LIMIT_MS = 8000;
let client = raw ? connect(raw) : null;
function reset() {
  const old = client;
  client = connect(raw);
  old.end({ timeout: 0 }).catch(() => {});
}
async function run(strings, values, retry) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Database query timed out'), { code: 'db_timeout' })), QUERY_LIMIT_MS);
  });
  try {
    return await Promise.race([client(strings, ...values), limit]);
  } catch (error) {
    if (error.code !== 'db_timeout' && !['CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED', 'ECONNRESET'].includes(error.code)) throw error;
    reset();
    if (!retry) throw error;
    return run(strings, values, false);
  } finally {
    clearTimeout(timer);
  }
}
const query = (strings, ...values) => run(strings, values, true);
query.json = value => client.json(value);
export const sql = client ? query : null;

let ready = null;
export const ensureTables = () => (ready ??= (async () => {
  await sql`create table if not exists rank_ativo_users (
    id serial primary key,
    username text unique not null,
    display_name text not null,
    pass_hash text not null,
    salt text not null,
    created_at timestamptz not null default now()
  )`;
  await sql`create table if not exists rank_ativo_sessions (
    token_hash text primary key,
    user_id integer not null references rank_ativo_users(id) on delete cascade,
    created_at timestamptz not null default now()
  )`;
  await sql`create table if not exists rank_ativo_import_keys (
    key_hash text primary key,
    user_id integer not null unique references rank_ativo_users(id) on delete cascade,
    created_at timestamptz not null default now()
  )`;
  await sql`create table if not exists rank_ativo_user_state (
    user_id integer primary key references rank_ativo_users(id) on delete cascade,
    data jsonb not null,
    updated_at timestamptz not null default now()
  )`;
})().catch(error => { ready = null; throw error; }));

export const sha = text => createHash('sha256').update(text).digest('hex');

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const key = await scrypt(password, salt, 64);
  return { salt, hash: key.toString('hex') };
}
export async function checkPassword(password, salt, hash) {
  const { hash: attempt } = await hashPassword(password, salt);
  return timingSafeEqual(Buffer.from(attempt, 'hex'), Buffer.from(hash, 'hex'));
}

export async function newSession(userId) {
  const token = randomBytes(32).toString('hex');
  await sql`insert into rank_ativo_sessions (token_hash, user_id) values (${sha(token)}, ${userId})`;
  return token;
}

export async function userFrom(req) {
  const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization || '');
  if (!match) return null;
  const rows = await sql`
    select u.id, u.display_name from rank_ativo_sessions s
    join rank_ativo_users u on u.id = s.user_id
    where s.token_hash = ${sha(match[1])}`;
  return rows[0] ? { id: rows[0].id, name: rows[0].display_name, tokenHash: sha(match[1]) } : null;
}

export function bodyOf(req) {
  return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
}

export function noDatabase(res) {
  res.status(503).json({ error: 'no_database', message: 'Banco não configurado no Vercel (falta DATABASE_URL).' });
}
