// Accounts: create an account, sign in, sign out and check who is signed in.
import { randomBytes } from 'node:crypto';
import { sql, ensureTables, hashPassword, checkPassword, newSession, userFrom, bodyOf, noDatabase, sha } from './_db.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!sql) return noDatabase(res);
  try {
    await ensureTables();
    if (req.method === 'GET') {
      const user = await userFrom(req);
      if (!user) return res.status(401).json({ error: 'signed_out' });
      return res.status(200).json({ name: user.name });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'method_not_allowed' });
    }
    const { action, name, password } = bodyOf(req);
    if (action === 'logout') {
      const user = await userFrom(req);
      if (user) await sql`delete from rank_ativo_sessions where token_hash = ${user.tokenHash}`;
      return res.status(200).json({ ok: true });
    }
    if (action === 'import-key') {
      // Personal key for the iPhone Shortcut that sends Apple Health calories.
      const user = await userFrom(req);
      if (!user) return res.status(401).json({ error: 'signed_out' });
      const key = randomBytes(24).toString('hex');
      await sql`delete from rank_ativo_import_keys where user_id = ${user.id}`;
      await sql`insert into rank_ativo_import_keys (key_hash, user_id) values (${sha(key)}, ${user.id})`;
      return res.status(200).json({ key });
    }
    const display = String(name || '').trim();
    const username = display.toLowerCase();
    const pass = String(password || '');
    if (!/^[\p{L}\p{N}._ -]{3,30}$/u.test(display)) {
      return res.status(400).json({ error: 'bad_name', message: 'O nome precisa ter de 3 a 30 letras, números, espaço, ponto, traço ou _.' });
    }
    if (pass.length < 6 || pass.length > 200) {
      return res.status(400).json({ error: 'bad_password', message: 'A senha precisa ter pelo menos 6 caracteres.' });
    }
    if (action === 'register') {
      const taken = await sql`select 1 from rank_ativo_users where username = ${username}`;
      if (taken.length) return res.status(409).json({ error: 'name_taken', message: 'Esse nome já tem conta. Use Entrar.' });
      const { salt, hash } = await hashPassword(pass);
      const rows = await sql`
        insert into rank_ativo_users (username, display_name, pass_hash, salt)
        values (${username}, ${display}, ${hash}, ${salt}) returning id, display_name`;
      const token = await newSession(rows[0].id);
      return res.status(201).json({ token, name: rows[0].display_name, created: true });
    }
    if (action === 'login') {
      const rows = await sql`select id, display_name, pass_hash, salt from rank_ativo_users where username = ${username}`;
      const ok = rows[0] && await checkPassword(pass, rows[0].salt, rows[0].pass_hash);
      if (!ok) {
        await wait(600);
        return res.status(401).json({ error: 'wrong_login', message: 'Nome ou senha incorretos.' });
      }
      const token = await newSession(rows[0].id);
      return res.status(200).json({ token, name: rows[0].display_name });
    }
    return res.status(400).json({ error: 'bad_action' });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'db_error', message: 'Não foi possível acessar o banco.' });
  }
}
