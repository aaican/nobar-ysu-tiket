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

Pemesanan disimpan di `data/bookings.json` (dibuat otomatis). Server memeriksa ketersediaan kursi
sebelum menyimpan, sehingga satu kursi tidak bisa dipesan dua kali. Membatalkan pemesanan di dashboard
membuat kursinya tersedia kembali.

Ubah detail acara (harga, tanggal, rekening, denah) di `public/js/config.js`.

## Catatan deploy

Aplikasi ini butuh server Node yang berjalan terus dan disk yang persisten (misalnya VPS).
Hosting serverless tanpa disk persisten akan kehilangan `data/bookings.json`; untuk itu ganti penyimpanan ke database.