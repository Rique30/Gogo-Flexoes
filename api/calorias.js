// Receives the day's active calories from the iPhone Shortcut (Apple Health).
// POST { kcal, date: 'YYYY-MM-DD' } with header x-key: <personal key>.
// One Apple entry per day: sending again the same day replaces the value.
import { sql, ensureTables, sha, bodyOf, noDatabase } from './_db.js';

const asObject = data => (typeof data === 'string' ? JSON.parse(data) : data);
const todayInBrazil = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!sql) return noDatabase(res);
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed', message: 'Use POST.' });
  }
  try {
    await ensureTables();
    const key = String(req.headers['x-key'] || '').trim();
    const owner = key ? await sql`select user_id from rank_ativo_import_keys where key_hash = ${sha(key)}` : [];
    if (!owner.length) return res.status(401).json({ error: 'bad_key', message: 'Código de envio inválido. Gere um novo no app.' });
    const body = bodyOf(req);
    const kcal = Math.round(Number(String(body.kcal ?? '').replace(',', '.')));
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : todayInBrazil();
    if (!(kcal >= 0 && kcal <= 20000)) return res.status(400).json({ error: 'bad_kcal', message: 'Calorias inválidas.' });
    const userId = owner[0].user_id;
    const rows = await sql`select data from rank_ativo_user_state where user_id = ${userId}`;
    if (!rows.length) return res.status(409).json({ error: 'no_state', message: 'Abra o app uma vez antes de enviar.' });
    const data = asObject(rows[0].data);
    data.history = (data.history || []).filter(e => !(e.kind === 'calories' && e.source === 'apple' && e.date === date));
    if (kcal > 0) data.history.unshift({ kind: 'calories', amount: kcal, date, xp: 0, source: 'apple' });
    data.history.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    await sql`update rank_ativo_user_state set data = ${sql.json(data)}, updated_at = now() where user_id = ${userId}`;
    return res.status(200).json({ ok: true, kcal, date, message: `${kcal} kcal de ${date} salvas no Sombras do Destino.` });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'db_error', message: 'Não foi possível acessar o banco.' });
  }
}
