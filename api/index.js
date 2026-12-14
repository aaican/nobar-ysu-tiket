/*
 * Vercel Function: menangani semua permintaan /api/*.
 * vercel.json mengarahkan /api/<rute> ke /api/index?path=<rute>.
 */
const { handle } = require('../lib/app');

function readStream(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 20 * 1024) reject(Object.assign(new Error('Payload terlalu besar'), { status: 413 }));
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  let raw;
  try {
    raw = req.body; // helper Vercel sudah mem-parse JSON (getter bisa melempar jika JSON rusak)
  } catch {
    throw Object.assign(new Error('JSON tidak valid'), { status: 400 });
  }
  if (raw === undefined) raw = await readStream(req);
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8');
  if (typeof raw === 'string') {
    if (!raw.trim()) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw Object.assign(new Error('JSON tidak valid'), { status: 400 });
    }
  }
  return raw || {};
}

module.exports = async (req, res) => {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    const url = new URL(req.url, 'http://localhost');
    const sub = url.searchParams.get('path');
    const pathname = sub !== null ? '/api/' + sub.replace(/^\/+/, '') : url.pathname;
    const body = await readBody(req);
    const out = await handle({ method: req.method, pathname, headers: req.headers, body });
    send(out.status, out.body);
  } catch (e) {
    console.error(e);
    send(e.status || 500, { error: e.status ? e.message : 'Terjadi kesalahan server.' });
  }
};