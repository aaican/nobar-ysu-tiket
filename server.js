/*
 * NOBAR AMAL "The Sun Gazer" - server pemesanan tiket
 * Tanpa dependensi: cukup jalankan `node server.js` (Node 18+).
 * Data pemesanan disimpan di data/bookings.json
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EVENT = require('./public/js/config.js');

const PORT = Number(process.env.PORT) || 3000;
// Kredensial admin TIDAK disimpan di kode. Ambil dari variabel lingkungan ADMIN_USER / ADMIN_PASS,
// atau dari file admin.config.json (tidak ikut di-commit, lihat admin.config.example.json).
function loadAdminConfig() {
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(__dirname, 'admin.config.json'), 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('admin.config.json tidak valid:', e.message);
  }
  return { user: process.env.ADMIN_USER || file.username || '', pass: process.env.ADMIN_PASS || file.password || '' };
}
const { user: ADMIN_USER, pass: ADMIN_PASS } = loadAdminConfig();
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'bookings.json');
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const VALID_SEATS = new Set(EVENT.allSeats());
const sessions = new Map(); // token -> expiresAt

// ---------- Penyimpanan ----------
function loadBookings() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}
let bookings = loadBookings();

function saveBookings() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(bookings, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function takenSeats() {
  const set = new Set();
  for (const b of bookings) if (b.status !== 'cancelled') b.seats.forEach((s) => set.add(s));
  return set;
}

// ---------- Utilitas ----------
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 20 * 1024) {
        reject(Object.assign(new Error('Payload terlalu besar'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(Object.assign(new Error('JSON tidak valid'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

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
  let code;
  do {
    code = 'YSU-' + Array.from(crypto.randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
  } while (bookings.some((b) => b.code === code));
  return code;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function isAdmin(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const exp = sessions.get(m[1]);
  if (!exp) return false;
  if (exp < Date.now()) {
    sessions.delete(m[1]);
    return false;
  }
  return true;
}

function publicBooking(b) {
  return {
    code: b.code, name: b.name, whatsapp: b.whatsapp, seats: b.seats,
    total: b.total, status: b.status, createdAt: b.createdAt,
  };
}

// ---------- API ----------
async function handleApi(req, res, url) {
  const p = url.pathname;

  if (req.method === 'GET' && p === '/api/seats') {
    return send(res, 200, { taken: [...takenSeats()] });
  }

  if (req.method === 'POST' && p === '/api/bookings') {
    const body = await readJson(req);
    const name = cleanName(body.name);
    const whatsapp = normalizeWhatsapp(body.whatsapp);
    if (!name) return send(res, 400, { error: 'Nama wajib diisi (2-80 karakter).' });
    if (!whatsapp) return send(res, 400, { error: 'Nomor WhatsApp tidak valid. Contoh: 0812xxxxxxx' });
    const seats = Array.isArray(body.seats) ? [...new Set(body.seats.map(String))] : [];
    if (!seats.length) return send(res, 400, { error: 'Pilih minimal 1 kursi.' });
    if (seats.length > EVENT.maxSeatsPerBooking)
      return send(res, 400, { error: `Maksimal ${EVENT.maxSeatsPerBooking} kursi per pemesanan.` });
    const invalid = seats.filter((s) => !VALID_SEATS.has(s));
    if (invalid.length) return send(res, 400, { error: 'Kursi tidak valid: ' + invalid.join(', ') });

    // Pemeriksaan & penyimpanan berlangsung sinkron, sehingga dua pembeli tidak bisa mendapat kursi yang sama.
    const taken = takenSeats();
    const conflict = seats.filter((s) => taken.has(s));
    if (conflict.length)
      return send(res, 409, { error: 'Kursi sudah dipesan orang lain: ' + conflict.join(', '), conflict });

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
    bookings.push(booking);
    saveBookings();
    return send(res, 201, publicBooking(booking));
  }

  let m;
  if (req.method === 'GET' && (m = /^\/api\/bookings\/([A-Z0-9-]{6,20})$/.exec(p))) {
    const b = bookings.find((x) => x.code === m[1]);
    return b ? send(res, 200, publicBooking(b)) : send(res, 404, { error: 'Kode pemesanan tidak ditemukan.' });
  }

  // ---- Admin ----
  if (req.method === 'POST' && p === '/api/admin/login') {
    if (!ADMIN_USER || !ADMIN_PASS) return send(res, 503, { error: 'Akun admin belum dikonfigurasi di server.' });
    const body = await readJson(req);
    const okUser = safeEqual(body.username || '', ADMIN_USER);
    const okPass = safeEqual(body.password || '', ADMIN_PASS);
    if (!(okUser && okPass)) {
      await new Promise((r) => setTimeout(r, 600));
      return send(res, 401, { error: 'Username atau password salah.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
    return send(res, 200, { token });
  }

  if (p.startsWith('/api/admin/')) {
    if (!isAdmin(req)) return send(res, 401, { error: 'Sesi admin tidak valid. Silakan login kembali.' });

    if (req.method === 'POST' && p === '/api/admin/logout') {
      sessions.delete(req.headers.authorization.slice(7));
      return send(res, 200, { ok: true });
    }

    if (req.method === 'GET' && p === '/api/admin/bookings') {
      return send(res, 200, {
        bookings: [...bookings].reverse().map(publicBooking),
        totalSeats: VALID_SEATS.size,
      });
    }

    if (req.method === 'PATCH' && (m = /^\/api\/admin\/bookings\/([A-Z0-9-]{6,20})$/.exec(p))) {
      const body = await readJson(req);
      const b = bookings.find((x) => x.code === m[1]);
      if (!b) return send(res, 404, { error: 'Pemesanan tidak ditemukan.' });
      if (!['pending', 'paid', 'cancelled'].includes(body.status))
        return send(res, 400, { error: 'Status tidak valid.' });
      if (b.status === 'cancelled' && body.status !== 'cancelled') {
        const taken = takenSeats();
        const conflict = b.seats.filter((s) => taken.has(s));
        if (conflict.length)
          return send(res, 409, { error: 'Tidak bisa diaktifkan lagi, kursi sudah dipesan: ' + conflict.join(', ') });
      }
      b.status = body.status;
      b.updatedAt = new Date().toISOString();
      saveBookings();
      return send(res, 200, publicBooking(b));
    }
  }

  return send(res, 404, { error: 'Tidak ditemukan.' });
}

function sortSeats(seats) {
  const order = EVENT.rows.map((r) => r.row);
  return [...seats].sort((a, b) => {
    const ra = order.indexOf(a[0]), rb = order.indexOf(b[0]);
    return ra !== rb ? rb - ra : Number(a.slice(1)) - Number(b.slice(1));
  });
}

// ---------- File statis ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Halaman tidak ditemukan');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method Not Allowed');
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Terjadi kesalahan server.' });
  }
});

server.listen(PORT, () => {
  console.log(`NOBAR YSU berjalan di http://localhost:${PORT}`);
  if (!ADMIN_USER || !ADMIN_PASS) console.warn('PERINGATAN: akun admin belum diatur (admin.config.json atau ADMIN_USER/ADMIN_PASS).');
});