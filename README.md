# NOBAR AMAL "The Sun Gazer" - Pemesanan Tiket

Aplikasi pemesanan tiket nonton bareng amal di **CGV fX Sudirman**, Sabtu 26 Desember 2026 pukul 09.30.
Harga Rp 100.000 per kursi (termasuk tiket + donasi Palestina).

## Menjalankan (lokal)

Butuh Node.js 18+. Tidak ada dependensi yang perlu di-install.

```
npm start
```

Lalu buka http://localhost:3000

## Alur

1. `index.html` - halaman info film (gaya Netflix). Klik **Pesan Tiket**, isi nama & nomor WhatsApp.
2. `kursi.html` - denah studio (baris J-B kursi 3-17, baris A kursi 1-18). Klik nomor kursi untuk memilih.
   Kursi yang sudah dipesan tidak bisa diklik; denah diperbarui otomatis tiap 5 detik.
3. `sukses.html` - notifikasi pemesanan berhasil + instruksi pembayaran + tombol **Dashboard Admin**.
4. `admin.html` - dashboard admin (login wajib): laporan pemesanan, statistik, tandai lunas / batalkan,
   unduh CSV, dan denah kursi terisi.

## Admin

Kredensial admin tidak disimpan di repository. Salin `admin.config.example.json` menjadi
`admin.config.json` lalu isi username dan password, atau atur variabel lingkungan `ADMIN_USER` dan `ADMIN_PASS`.
File `admin.config.json` sudah masuk `.gitignore`.

## Data

- **Lokal** (`npm start`): pemesanan disimpan di `data/bookings.json` (dibuat otomatis).
- **Vercel**: pemesanan disimpan di **Upstash Redis**. Setiap kursi dikunci secara atomik,
  sehingga satu kursi tidak bisa dipesan dua kali walaupun dipesan bersamaan.

Membatalkan pemesanan di dashboard membuat kursinya tersedia kembali.
Ubah detail acara (harga, tanggal, rekening, denah) di `public/js/config.js`.

## Deploy ke Vercel

Struktur yang dipakai Vercel:

- `public/` - halaman web (statis)
- `api/index.js` - Vercel Function untuk semua `/api/*` (diarahkan oleh `vercel.json`)
- `lib/` - logika API dan penyimpanan (dipakai bersama dengan `server.js` lokal)

Langkah di dashboard Vercel:

1. **Storage -> Create Database -> Upstash (Redis)**, lalu hubungkan ke project ini.
   Vercel otomatis menambahkan `KV_REST_API_URL` dan `KV_REST_API_TOKEN`
   (atau `UPSTASH_REDIS_REST_URL` dan `UPSTASH_REDIS_REST_TOKEN`; keduanya didukung).
2. **Settings -> Environment Variables**, tambahkan:
   - `ADMIN_USER` - username admin
   - `ADMIN_PASS` - password admin
   - `ADMIN_SECRET` - teks acak panjang untuk menandatangani token login admin
3. **Redeploy** (atau push commit baru) agar variabel di atas terbaca.

Cek koneksi: buka `https://<domain-anda>/api/health`. Harus tampil `"storage":"redis"` dan `"adminConfigured":true`.