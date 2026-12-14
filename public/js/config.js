/* Konfigurasi acara - dipakai bersama oleh server (Node) dan browser. */
(function (root) {
  const CONFIG = {
    title: 'The Sun Gazer',
    subtitle: 'Cinta Dari Langit',
    eventName: 'NOBAR AMAL "The Sun Gazer"',
    director: 'Jastis Arimba',
    organizer: 'Yayasan Satu Umat · Silah Ukhuwah Majelis 70',
    venue: 'CGV fX Sudirman',
    venueAddress: 'fX Sudirman, Jl. Jend. Sudirman, Senayan, Jakarta',
    dateLabel: 'Sabtu, 26 Desember 2026',
    timeLabel: '09.30 WIB',
    dateISO: '2026-12-26T09:30:00+07:00',
    price: 100000,
    includes: ['Tiket Nonton', 'Donasi Palestina'],
    maxSeatsPerBooking: 10,
    bank: {
      name: 'Bank Muamalat Indonesia',
      code: '147',
      account: '303 911 7070',
      holder: 'Yayasan Satu Umat',
    },
    contact: {
      phone: '0811 1011 7070',
      whatsapp: '6281110117070',
      instagram: 'satu_umat',
      facebook: 'satuumat70',
    },
    synopsis:
      'Kisah tentang cinta, iman, dan pencarian makna hidup. "The Sun Gazer – Cinta Dari Langit" ' +
      'mengajak penonton menatap matahari terbit sebagai simbol harapan. Nonton bareng amal ini ' +
      'sekaligus menjadi wujud kepedulian kita: setiap tiket yang terjual turut didonasikan untuk Palestina.',
    // Denah kursi (sesuai denah studio): baris J-B kursi 3-17, baris A kursi 1-18
    rows: [
      { row: 'J', from: 3, to: 17 },
      { row: 'H', from: 3, to: 17 },
      { row: 'G', from: 3, to: 17 },
      { row: 'F', from: 3, to: 17 },
      { row: 'E', from: 3, to: 17 },
      { row: 'D', from: 3, to: 17 },
      { row: 'C', from: 3, to: 17 },
      { row: 'B', from: 3, to: 17 },
      { row: 'A', from: 1, to: 18 },
    ],
    gridColumns: 18,
  };

  CONFIG.allSeats = function () {
    const out = [];
    for (const r of CONFIG.rows) for (let n = r.from; n <= r.to; n++) out.push(r.row + n);
    return out;
  };

  CONFIG.formatRupiah = function (n) {
    return 'Rp ' + Number(n).toLocaleString('id-ID');
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
  else root.EVENT = CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);