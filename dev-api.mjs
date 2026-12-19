// Local-only API used by dev-server.mjs: same routes and answers as api/, but the
// data lives in .local-data.json on this computer. Nothing goes to a real database.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { sha, hashPassword, checkPassword } from './api/_db.js';

const file = new URL('./.local-data.json', import.meta.url);
const load = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { users: [], sessions: {}, keys: {}, state: {} });
const save = db => writeFileSync(file, JSON.stringify(db, null, 2));
const now = () => new Date().toISOString();
const todayInBrazil = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

function userFrom(db, req) {
  const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(req.headers.authorization || '');
  if (!match) return null;
  const tokenHash = sha(match[1]);
  const user = db.users.find(u => u.id === db.sessions[tokenHash]);
  return user ? { ...user, tokenHash } : null;
}
function newSession(db, userId) {
  const token = randomBytes(32).toString('hex');
  db.sessions[sha(token)] = userId;
  return token;
}
const bodyOf = req => (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {});

async function auth(req, res) {
  const db = load();
  if (req.method === 'GET') {
    const user = userFrom(db, req);
    if (!user) return res.status(401).json({ error: 'signed_out' });
    return res.status(200).json({ name: user.display_name });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const { action, name, password } = bodyOf(req);
  if (action === 'logout') {
    const user = userFrom(db, req);
    if (user) { delete db.sessions[user.tokenHash]; save(db); }
    return res.status(200).json({ ok: true });
  }
  if (action === 'import-key') {
    const user = userFrom(db, req);
    if (!user) return res.status(401).json({ error: 'signed_out' });
    const key = randomBytes(24).toString('hex');
    for (const [k, id] of Object.entries(db.keys)) if (id === user.id) delete db.keys[k];
    db.keys[sha(key)] = user.id;
    save(db);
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
    if (db.users.some(u => u.username === username)) return res.status(409).json({ error: 'name_taken', message: 'Esse nome já tem conta. Use Entrar.' });
    const { salt, hash } = await hashPassword(pass);
    const user = { id: db.users.reduce((m, u) => Math.max(m, u.id), 0) + 1, username, display_name: display, pass_hash: hash, salt };
    db.users.push(user);
    const token = newSession(db, user.id);
    save(db);
    return res.status(201).json({ token, name: display, created: true });
  }
  if (action === 'login') {
    const user = db.users.find(u => u.username === username);
    if (!user || !(await checkPassword(pass, user.salt, user.pass_hash))) {
      return res.status(401).json({ error: 'wrong_login', message: 'Nome ou senha incorretos.' });
    }
    const token = newSession(db, user.id);
    save(db);
    return res.status(200).json({ token, name: user.display_name });
  }
  return res.status(400).json({ error: 'bad_action' });
}

function estado(req, res) {
  const db = load();
  const user = userFrom(db, req);
  if (!user) return res.status(401).json({ error: 'signed_out', message: 'Entre na sua conta.' });
  const current = db.state[user.id];
  if (req.method === 'GET') return res.status(200).json(current ? { data: current.data, updatedAt: current.updated_at } : { data: null });
  if (req.method === 'PUT') {
    const body = bodyOf(req);
    if (!body.data || typeof body.data !== 'object' || !Array.isArray(body.data.history)) {
      return res.status(400).json({ error: 'bad_data', message: 'Dados inválidos.' });
    }
    if (body.base && current && new Date(current.updated_at).getTime() > new Date(body.base).getTime()) {
      return res.status(409).json({ error: 'conflict', data: current.data, updatedAt: current.updated_at });
    }
    db.state[user.id] = { data: body.data, updated_at: now() };
    save(db);
    return res.status(200).json({ ok: true, updatedAt: db.state[user.id].updated_at });
  }
  return res.status(405).json({ error: 'method_not_allowed' });
}

function calorias(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed', message: 'Use POST.' });
  const db = load();
  const key = String(req.headers['x-key'] || '').trim();
  const userId = key ? db.keys[sha(key)] : undefined;
  if (!userId) return res.status(401).json({ error: 'bad_key', message: 'Código de envio inválido. Gere um novo no app.' });
  const body = bodyOf(req);
  const kcal = Math.round(Number(String(body.kcal ?? '').replace(',', '.')));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : todayInBrazil();
  if (!(kcal >= 0 && kcal <= 20000)) return res.status(400).json({ error: 'bad_kcal', message: 'Calorias inválidas.' });
  const row = db.state[userId];
  if (!row) return res.status(409).json({ error: 'no_state', message: 'Abra o app uma vez antes de enviar.' });
  const data = row.data;
  data.history = (data.history || []).filter(e => !(e.kind === 'calories' && e.source === 'apple' && e.date === date));
  if (kcal > 0) data.history.unshift({ kind: 'calories', amount: kcal, date, xp: 0, source: 'apple' });
  data.history.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  row.updated_at = now();
  save(db);
  return res.status(200).json({ ok: true, kcal, date, message: `${kcal} kcal de ${date} salvas no Sombras do Destino.` });
}

export const localApi = { auth, estado, calorias };
