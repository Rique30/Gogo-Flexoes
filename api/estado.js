// Reads and saves the signed-in user's app state.
import { sql, ensureTables, userFrom, bodyOf, noDatabase } from './_db.js';

// Rows saved before this fix hold the state as a JSON string; read both forms.
const asObject = data => (typeof data === 'string' ? JSON.parse(data) : data);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!sql) return noDatabase(res);
  try {
    await ensureTables();
    const user = await userFrom(req);
    if (!user) return res.status(401).json({ error: 'signed_out', message: 'Entre na sua conta.' });
    if (req.method === 'GET') {
      const rows = await sql`select data, updated_at from rank_ativo_user_state where user_id = ${user.id}`;
      return res.status(200).json(rows.length ? { data: asObject(rows[0].data), updatedAt: rows[0].updated_at } : { data: null });
    }
    if (req.method === 'PUT') {
      const body = bodyOf(req);
      if (!body.data || typeof body.data !== 'object' || !Array.isArray(body.data.history)) {
        return res.status(400).json({ error: 'bad_data', message: 'Dados inválidos.' });
      }
      // Refuse to overwrite changes made on another device since this one last synced.
      if (body.base) {
        const current = await sql`select data, updated_at from rank_ativo_user_state where user_id = ${user.id}`;
        if (current.length && new Date(current[0].updated_at).getTime() > new Date(body.base).getTime()) {
          return res.status(409).json({ error: 'conflict', data: asObject(current[0].data), updatedAt: current[0].updated_at });
        }
      }
      const rows = await sql`
        insert into rank_ativo_user_state (user_id, data, updated_at) values (${user.id}, ${sql.json(body.data)}, now())
        on conflict (user_id) do update set data = excluded.data, updated_at = now()
        returning updated_at`;
      return res.status(200).json({ ok: true, updatedAt: rows[0].updated_at });
    }
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'db_error', message: 'Não foi possível acessar o banco.' });
  }
}
