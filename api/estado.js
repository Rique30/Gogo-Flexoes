// Saves the whole app state in the Neon database, one row per PIN.
// The PIN is never stored: the row id is a SHA-256 hash of it.
import { neon } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DATABASE_URL_UNPOOLED;
const sql = url ? neon(url) : null;
let ready = null;

const ensureTable = () => (ready ??= sql`
  create table if not exists rank_ativo_state (
    id text primary key,
    data jsonb not null,
    updated_at timestamptz not null default now()
  )`);

const idFor = pin => createHash('sha256').update(`rank-ativo:${pin}`).digest('hex');

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!sql) {
    res.status(503).json({ error: 'no_database', message: 'Banco não configurado no Vercel (falta DATABASE_URL).' });
    return;
  }
  const pin = String(req.headers['x-pin'] || '').trim();
  if (pin.length < 4 || pin.length > 64) {
    res.status(400).json({ error: 'bad_pin', message: 'O PIN precisa ter de 4 a 64 caracteres.' });
    return;
  }
  const id = idFor(pin);
  try {
    await ensureTable();
    if (req.method === 'GET') {
      const rows = await sql`select data, updated_at from rank_ativo_state where id = ${id}`;
      res.status(200).json(rows.length ? { data: rows[0].data, updatedAt: rows[0].updated_at } : { data: null });
      return;
    }
    if (req.method === 'PUT') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      if (!body.data || typeof body.data !== 'object' || !Array.isArray(body.data.history)) {
        res.status(400).json({ error: 'bad_data', message: 'Dados inválidos.' });
        return;
      }
      const rows = await sql`
        insert into rank_ativo_state (id, data, updated_at) values (${id}, ${JSON.stringify(body.data)}::jsonb, now())
        on conflict (id) do update set data = excluded.data, updated_at = now()
        returning updated_at`;
      res.status(200).json({ ok: true, updatedAt: rows[0].updated_at });
      return;
    }
    res.setHeader('Allow', 'GET, PUT');
    res.status(405).json({ error: 'method_not_allowed' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'db_error', message: 'Não foi possível acessar o banco.' });
  }
}
