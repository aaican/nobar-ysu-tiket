/*
 * Penyimpanan pemesanan.
 * - Di Vercel: Upstash Redis lewat REST API (variabel KV_REST_API_URL + KV_REST_API_TOKEN
 *   atau UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN). Kursi dikunci secara atomik dengan skrip Lua.
 * - Lokal (npm start): file data/bookings.json.
 */
const fs = require('fs');
const path = require('path');

const PREFIX = process.env.REDIS_PREFIX || 'nobar';
const K_TAKEN = PREFIX + ':taken'; // SET berisi id kursi yang sudah dipesan
const K_BOOKINGS = PREFIX + ':bookings'; // HASH kode -> JSON pemesanan

// Membuat pemesanan: gagal jika kode sudah ada atau salah satu kursi sudah terisi.
// KEYS[1]=taken KEYS[2]=bookings, ARGV[1]=kode ARGV[2]=json ARGV[3..]=kursi
const CREATE_LUA = `
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 1 then return {'#DUP'} end
local bad = {}
for i = 3, #ARGV do
  if redis.call('SISMEMBER', KEYS[1], ARGV[i]) == 1 then table.insert(bad, ARGV[i]) end
end
if #bad > 0 then return bad end
for i = 3, #ARGV do redis.call('SADD', KEYS[1], ARGV[i]) end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
return {}
`;

// Mengubah status. mode: claim (kursi diambil lagi), free (kursi dilepas), none.
// ARGV[1]=kode ARGV[2]=json ARGV[3]=mode ARGV[4..]=kursi
const UPDATE_LUA = `
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 0 then return {'#NOTFOUND'} end
if ARGV[3] == 'claim' then
  local bad = {}
  for i = 4, #ARGV do
    if redis.call('SISMEMBER', KEYS[1], ARGV[i]) == 1 then table.insert(bad, ARGV[i]) end
  end
  if #bad > 0 then return bad end
  for i = 4, #ARGV do redis.call('SADD', KEYS[1], ARGV[i]) end
elseif ARGV[3] == 'free' then
  for i = 4, #ARGV do redis.call('SREM', KEYS[1], ARGV[i]) end
end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
return {}
`;

function interpret(result) {
  const r = result || [];
  if (r[0] === '#DUP') return { dup: true };
  if (r[0] === '#NOTFOUND') return { notFound: true };
  if (r.length) return { conflict: r };
  return { ok: true };
}

function redisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

function redisStore(cfg) {
  async function cmd(args) {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error('Redis: ' + (data.error || 'HTTP ' + res.status));
    return data.result;
  }
  return {
    kind: 'redis',
    async taken() {
      return (await cmd(['SMEMBERS', K_TAKEN])) || [];
    },
    async list() {
      return ((await cmd(['HVALS', K_BOOKINGS])) || []).map((v) => JSON.parse(v));
    },
    async get(code) {
      const v = await cmd(['HGET', K_BOOKINGS, code]);
      return v ? JSON.parse(v) : null;
    },
    async create(b) {
      return interpret(await cmd(['EVAL', CREATE_LUA, '2', K_TAKEN, K_BOOKINGS, b.code, JSON.stringify(b), ...b.seats]));
    },
    async update(b, mode) {
      return interpret(
        await cmd(['EVAL', UPDATE_LUA, '2', K_TAKEN, K_BOOKINGS, b.code, JSON.stringify(b), mode, ...b.seats])
      );
    },
  };
}

function fileStore(file) {
  let cache = null;
  const load = () => {
    if (!cache) {
      try {
        cache = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        cache = [];
      }
    }
    return cache;
  };
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(cache, null, 2));
    fs.renameSync(file + '.tmp', file);
  };
  const takenSet = () => {
    const s = new Set();
    for (const b of load()) if (b.status !== 'cancelled') b.seats.forEach((x) => s.add(x));
    return s;
  };
  // Tidak ada `await` di dalam fungsi-fungsi ini, jadi pemeriksaan + penyimpanan tidak bisa disela pemesanan lain.
  return {
    kind: 'file',
    async taken() {
      return [...takenSet()];
    },
    async list() {
      return load().map((b) => ({ ...b }));
    },
    async get(code) {
      const b = load().find((x) => x.code === code);
      return b ? { ...b } : null;
    },
    async create(b) {
      const all = load();
      if (all.some((x) => x.code === b.code)) return { dup: true };
      const t = takenSet();
      const bad = b.seats.filter((s) => t.has(s));
      if (bad.length) return { conflict: bad };
      all.push(b);
      save();
      return { ok: true };
    },
    async update(b, mode) {
      const all = load();
      const i = all.findIndex((x) => x.code === b.code);
      if (i < 0) return { notFound: true };
      if (mode === 'claim') {
        const t = takenSet();
        const bad = b.seats.filter((s) => t.has(s));
        if (bad.length) return { conflict: bad };
      }
      all[i] = b;
      save();
      return { ok: true };
    },
  };
}

let store;
function getStore() {
  if (store !== undefined) return store;
  const cfg = redisConfig();
  if (cfg) store = redisStore(cfg);
  else if (process.env.VERCEL) store = null; // di Vercel file tidak bisa dipakai sebagai database
  else store = fileStore(process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'bookings.json'));
  return store;
}

module.exports = { getStore };