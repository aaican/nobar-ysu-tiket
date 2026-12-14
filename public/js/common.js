/* Utilitas bersama untuk halaman publik */
function normalizeWhatsapp(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{7,12}$/.test(d) ? d : null;
}

function formatWhatsapp(wa) {
  // 6281234567890 -> 0812-3456-7890
  const local = '0' + String(wa).replace(/^62/, '');
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const Buyer = {
  key: 'nobar_buyer',
  get() { try { return JSON.parse(sessionStorage.getItem(this.key)); } catch { return null; } },
  set(v) { sessionStorage.setItem(this.key, JSON.stringify(v)); },
  clear() { sessionStorage.removeItem(this.key); },
};

function toast(msg, ms = 3500) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

/*
 * Menggambar denah kursi sesuai denah studio.
 * opts.onClick(seatId, btn) - jika ada, kursi bisa diklik.
 * opts.stateOf(seatId) -> 'taken' | 'selected' | 'paid' | 'pending' | ''
 */
function renderSeatMap(container, opts = {}) {
  const cols = EVENT.gridColumns;
  const theater = document.createElement('div');
  theater.className = 'theater';
  theater.innerHTML = '<div class="screen-bar">SCREEN</div><div class="stage">STAGE</div>';
  const grid = document.createElement('div');
  grid.className = 'seat-grid';
  // kolom: label | spacer | 18 kursi | spacer | label
  grid.style.gridTemplateColumns = `minmax(26px,.9fr) .6fr repeat(${cols}, minmax(28px,1fr)) .6fr minmax(26px,.9fr)`;
  grid.style.gridAutoRows = 'minmax(28px, auto)';

  const cell = (cls, html = '') => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };

  // Baris IN/OUT
  grid.appendChild(cell('row-label', ''));
  grid.appendChild(cell('', ''));
  const io = cell('inout', 'IN/OUT');
  io.style.gridColumn = 'span 1';
  grid.appendChild(io);
  for (let i = 1; i < cols; i++) grid.appendChild(cell(''));
  grid.appendChild(cell(''));
  grid.appendChild(cell('row-label', ''));

  const buttons = {};
  for (const r of EVENT.rows) {
    grid.appendChild(cell('row-label', r.row));
    grid.appendChild(cell(''));
    for (let n = 1; n <= cols; n++) {
      if (n < r.from || n > r.to) { grid.appendChild(cell('')); continue; }
      const id = r.row + n;
      const b = document.createElement(opts.onClick ? 'button' : 'div');
      b.className = 'seat';
      b.dataset.seat = id;
      b.title = 'Kursi ' + id;
      b.innerHTML = `<span>${n}</span>`;
      if (opts.onClick) { b.type = 'button'; b.addEventListener('click', () => opts.onClick(id, b)); }
      buttons[id] = b;
      grid.appendChild(b);
    }
    grid.appendChild(cell(''));
    grid.appendChild(cell('row-label', r.row));
  }
  // Baris terakhir: area kursi roda di pojok kanan
  grid.appendChild(cell('row-label', ''));
  grid.appendChild(cell(''));
  for (let n = 1; n <= cols; n++) {
    if (n === cols) { const w = cell('wheelchair', '&#9855;'); w.title = 'Area kursi roda'; grid.appendChild(w); }
    else grid.appendChild(cell(''));
  }
  grid.appendChild(cell(''));
  grid.appendChild(cell('row-label', ''));

  theater.appendChild(grid);
  container.innerHTML = '';
  container.appendChild(theater);

  function refresh() {
    for (const [id, b] of Object.entries(buttons)) {
      const st = opts.stateOf ? opts.stateOf(id) : '';
      b.className = 'seat' + (st ? ' ' + st : '');
      if (b.tagName === 'BUTTON') {
        b.disabled = st === 'taken';
        b.setAttribute('aria-pressed', st === 'selected');
        b.setAttribute('aria-label', `Kursi ${id}${st === 'taken' ? ' (sudah dipesan)' : st === 'selected' ? ' (dipilih)' : ''}`);
      }
    }
  }
  refresh();
  return { refresh, buttons };
}