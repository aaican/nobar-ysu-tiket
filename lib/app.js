/*
 * Logika API yang dipakai bersama oleh server lokal (server.js) dan Vercel Function (api/index.js).
 * handle({ method, pathname, headers, body }) -> { status, body }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EVENT = require('../public/js/config.js');
const { getStore } = require('./store');

const VALID_SEATS = new Set(EVENT.allSeats());
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const STATUSES = ['pending', 'paid', 'cancelled'];

// ---------- Admin ----------
// Kredensial tidak disimpan di kode: ADMIN_USER / ADMIN_PASS (variabel lingkungan)
// atau admin.config.json (hanya untuk lokal, tidak di-commit).
let fileConfig;
function adminConfig() {
  if (fileConfig === undefined) {
    fileConfig = {};
    try {
      fileConfig = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'admin.config.json'), 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('admin.config.json tidak valid:', e.message);
    }
  }
  const user = process.env.ADMIN_USER || fileConfig.username || '';
  const pass = process.env.ADMIN_PASS || fileConfig.password || '';
  // Token ditandatangani dengan ADMIN_SECRET; jika tidak diatur, diturunkan dari kredensial admin.
  const secret =
    process.env.ADMIN_SECRET ||
    fileConfig.secret ||
    crypto.createHash('sha256').update('nobar-ysu|' + user + '|' + pass).digest('hex');
  return { user, pass, secret };
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signToken(cfg) {
  const payload = Buffer.from(JSON.stringify({ u: cfg.user, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', cfg.secret).update(payload).digest('base64url');
  return payload + '.' + sig;
}

function isAdmin(headers) {
  const m = /^Bearer (.+)$/.exec((headers && headers.authorization) || '');
  if (!m) return false;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig) return false;
  const cfg = adminConfig();
  if (!cfg.user || !cfg.pass) return false;
  const expected = crypto.createHmac('sha256', cfg.secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.u === cfg.user && data.exp > Date.now();
  } catch {
    return false;
  }
}

// ---------- Utilitas ----------
function normalizeWhatsapp(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{7,12}$/.test(d) ? d : null;
}

function cleanName(raw) {
  const n = String(raw || '').replace(/\s+/g, ' ').trim();
  return n.length >= 2 && n.length <= 80 ? n : null;
}

function newCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'YSU-' + Array.from(crypto.randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
}

function sortSeats(seats) {
  const order = EVENT.rows.map((r) => r.row);
  return [...seats].sort((a, b) => {
    const ra = order.indexOf(a[0]), rb = order.indexOf(b[0]);
    return ra !== rb ? rb - ra : Number(a.slice(1)) - Number(b.slice(1));
  });
}

function publicBooking(b) {
  return {
    code: b.code, name: b.name, whatsapp: b.whatsapp, seats: b.seats,
    total: b.total, status: b.status, createdAt: b.createdAt,
  };
}

const reply = (status, body) => ({ status, body });
const NO_DB = reply(503, {
  error: 'Database belum terhubung. Panitia perlu menghubungkan Upstash Redis di Vercel (menu Storage).',
});

// ---------- Rute ----------
async function handle({ method, pathname, headers, body }) {
  const p = pathname.replace(/\/+$/, '') || '/';
  body = body && typeof body === 'object' ? body : {};
  let m;

  if (method === 'GET' && p === '/api/health') {
    const store = getStore();
    return reply(200, { ok: true, storage: store ? store.kind : 'belum-diatur', adminConfigured: !!adminConfig().pass });
  }

  // ---- Admin: login/logout tidak butuh database ----
  if (method === 'POST' && p === '/api/admin/login') {
    const cfg = adminConfig();
    if (!cfg.user || !cfg.pass) return reply(503, { error: 'Akun admin belum dikonfigurasi di server.' });
    const okUser = safeEqual(body.username || '', cfg.user);
    const okPass = safeEqual(body.password || '', cfg.pass);
    if (!(okUser && okPass)) {
      await new Promise((r) => setTimeout(r, 600));
      return reply(401, { error: 'Username atau password salah.' });
    }
    return reply(200, { token: signToken(cfg) });
  }

  if (p.startsWith('/api/admin/') && !isAdmin(headers)) {
    return reply(401, { error: 'Sesi admin tidak valid. Silakan login kembali.' });
  }

  if (method === 'POST' && p === '/api/admin/logout') return reply(200, { ok: true });

  const store = getStore();
  if (!store && p.startsWith('/api/')) return NO_DB;

  if (method === 'GET' && p === '/api/seats') {
    return reply(200, { taken: await store.taken() });
  }

  if (method === 'POST' && p === '/api/bookings') {
    const name = cleanName(body.name);
    const whatsapp = normalizeWhatsapp(body.whatsapp);
    if (!name) return reply(400, { error: 'Nama wajib diisi (2-80 karakter).' });
    if (!whatsapp) return reply(400, { error: 'Nomor WhatsApp tidak valid. Contoh: 0812xxxxxxx' });
    const seats = Array.isArray(body.seats) ? [...new Set(body.seats.map(String))] : [];
    if (!seats.length) return reply(400, { error: 'Pilih minimal 1 kursi.' });
    if (seats.length > EVENT.maxSeatsPerBooking)
      return reply(400, { error: `Maksimal ${EVENT.maxSeatsPerBooking} kursi per pemesanan.` });
    const invalid = seats.filter((s) => !VALID_SEATS.has(s));
    if (invalid.length) return reply(400, { error: 'Kursi tidak valid: ' + invalid.join(', ') });

    for (let attempt = 0; attempt < 5; attempt++) {
      const booking = {
        code: newCode(),
        name,
        whatsapp,
        seats: sortSeats(seats),
        price: EVENT.price,
        total: EVENT.price * seats.length,
        status: 'pending', // pending | paid | cancelled
        createdAt: new Date().toISOString(),
      };
      const r = await store.create(booking);
      if (r.dup) continue;
      if (r.conflict)
        return reply(409, { error: 'Kursi sudah dipesan orang lain: ' + r.conflict.join(', '), conflict: r.conflict });
      return reply(201, publicBooking(booking));
    }
    return reply(500, { error: 'Gagal membuat kode pemesanan, coba lagi.' });
  }

  if (method === 'GET' && (m = /^\/api\/bookings\/([A-Z0-9-]{6,20})$/.exec(p))) {
    const b = await store.get(m[1]);
    return b ? reply(200, publicBooking(b)) : reply(404, { error: 'Kode pemesanan tidak ditemukan.' });
  }

  if (method === 'GET' && p === '/api/admin/bookings') {
    const list = (await store.list()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return reply(200, { bookings: list.map(publicBooking), totalSeats: VALID_SEATS.size });
  }

  if (method === 'PATCH' && (m = /^\/api\/admin\/bookings\/([A-Z0-9-]{6,20})$/.exec(p))) {
    if (!STATUSES.includes(body.status)) return reply(400, { error: 'Status tidak valid.' });
    const b = await store.get(m[1]);
    if (!b) return reply(404, { error: 'Pemesanan tidak ditemukan.' });
    const wasActive = b.status !== 'cancelled';
    const willBeActive = body.status !== 'cancelled';
    const mode = wasActive && !willBeActive ? 'free' : !wasActive && willBeActive ? 'claim' : 'none';
    const updated = { ...b, status: body.status, updatedAt: new Date().toISOString() };
    const r = await store.update(updated, mode);
    if (r.notFound) return reply(404, { error: 'Pemesanan tidak ditemukan.' });
    if (r.conflict)
      return reply(409, { error: 'Tidak bisa diaktifkan lagi, kursi sudah dipesan: ' + r.conflict.join(', ') });
    return reply(200, publicBooking(updated));
  }

  return reply(404, { error: 'Tidak ditemukan.' });
}

module.exports = { handle };