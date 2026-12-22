# Rencana monetisasi dan login — Character Prompt Studio

Status: disetujui pemilik 2026-12-22, dicatat sebagai **D29** di [DECISIONS.md](DECISIONS.md). Tahap 0 (spike login) selesai 2026-12-22, tahap 1 selesai kecuali deploy; hasilnya di [spike/results/deeplink.md](../spike/results/deeplink.md) dan [spike/results/auth.md](../spike/results/auth.md). Harga dan domain masih menunggu pemilik.

## Tujuan

Prompt Studio dijual sekali beli dengan update sampai sebelum `2.0.0`. App desktop meminta login Google, memberi trial 7 hari dengan fitur penuh, lalu masuk mode baca saja sampai pembelian diaktifkan. Pembayaran manual lewat WhatsApp, dan aktivasi dilakukan pemilik di halaman admin.

## Keputusan

Teks final ada di **D29** [DECISIONS.md](DECISIONS.md). Dokumen ini hanya membagi pekerjaannya.

## Arsitektur

```
prompt-studio-web (repo private, TanStack Start, Dokploy + Cloudflare Tunnel)
 ├─ /                    landing: penjelasan, harga, unduh (GitHub Releases), tombol WhatsApp
 ├─ /privacy, /terms     Kebijakan Privasi dan Syarat Penggunaan
 ├─ /api/auth/*          Better Auth: Google OAuth, plugin Electron, plugin admin
 ├─ /api/entitlement     terbitkan token Ed25519, daftarkan/lepas perangkat
 ├─ /admin               cari pengguna, aktifkan/batalkan pembelian, perpanjang trial, cabut perangkat
 └─ Turso (Drizzle, sqlite): tabel Better Auth + devices + purchases + device_releases

character-prompt-studio (repo publik, app desktop)
 └─ desktop/
     ├─ auth/            klien Better Auth Electron, protocol promptstudio://, salin kode manual
     ├─ entitlement/     simpan token di folder data, verifikasi Ed25519 offline, refresh 30 hari
     ├─ gate             status: belum login | trial | trial habis (baca saja) | purchased
     ├─ mcp              alat yang menulis mengikuti gate
     └─ updater/         tolak versi ≥ updatesBelow
```

Logika murni (verifikasi token, hitung status gate, bandingkan `updatesBelow`) dipisah dari API Electron supaya bisa diuji tanpa Electron, sama seperti updater D18.

## Data di server

| Tabel | Isi |
|---|---|
| Better Auth (`user`, `session`, `account`, `verification`) | email, nama Google, sesi; `user.role` untuk admin |
| `trials` atau kolom di `user` | `trialStartedAt`, `trialEndsAt` (bisa diperpanjang admin) |
| `devices` | `id` (UUID dari app), `userId`, hostname, OS, `lastSeenAt`, `releasedAt` |
| `device_releases` | pelepasan oleh pengguna, untuk batas 3 kali per 30 hari |
| `purchases` | jumlah, metode, referensi WhatsApp, tanggal, admin, `cancelledAt`; `plan` diturunkan dari baris aktif |

Tidak ada media, prompt, atau job di server.

## Token hak akses

```json
{ "userId": "…", "deviceId": "…", "plan": "trial", "trialEndsAt": "…", "updatesBelow": "2.0.0", "exp": "…", "kid": "primary" }
```

- Ditandatangani Ed25519. `kid` memilih kunci dari daftar kunci publik tepercaya di app (`primary`, `standby`).
- `exp` = 30 hari sejak diterbitkan, untuk semua plan. Lewat `trialEndsAt` dengan plan `trial`, app masuk mode baca saja; token yang masih berlaku tidak mengubah itu.
- App me-refresh diam-diam saat online. Tanpa token sah, app menampilkan layar login.
- Sebelum login pertama, updater memakai batas bawaan `2.0.0`, sama dengan isi token.

## Tahap

0. **Spike login.**
   - **0a. Callback protocol — selesai.** Callback sampai ke app di macOS, Windows NSIS, dan Linux AppImage, baik saat app terbuka maupun cold start. AppImage butuh file `.desktop` buatan app sendiri dengan path `Exec` tanpa tanda kutip; `setAsDefaultProtocolClient` saja gagal. Detail dan temuan untuk implementasi: [spike/results/deeplink.md](../spike/results/deeplink.md).
   - **0b. Better Auth end-to-end — selesai.** Login Google lewat Better Auth dan plugin Electron berhasil di app macOS yang dipaketkan, lewat kedua jalur (langsung ke Google dan lewat halaman `/sign-in`), sesi bertahan setelah restart, dan sign out berfungsi. App **tidak** memakai `setupMain()` (bentrok dengan single-instance lock dan helper di `desktop/main.ts`); callback ditangani sendiri lalu memanggil `authenticate`. Fragment `#token=` terbukti utuh di Windows dan Linux AppImage lewat CI. Detail: [spike/results/auth.md](../spike/results/auth.md).
1. **Kerangka repo server — selesai kecuali deploy.** Repo private `ratamaadhi/prompt-studio-web`: TanStack Start + Nitro, Better Auth (Google, Electron, admin; role admin hanya untuk email di `ADMIN_EMAILS`), Drizzle + libSQL (file lokal saat dev, database Turso `prompt-studio` di produksi, migrasi awal sudah diterapkan), halaman `/sign-in` dan `/auth/done` untuk app desktop, `/api/health`, dan Dockerfile yang menjalankan migrasi setiap start. Login Google dan role admin terbukti di dev (port 4000, karena 3000 dipakai app). Sisa: deploy ke Dokploy menunggu domain, dan CI di repo private menunggu billing GitHub Actions.
   - Kunci utama dan kunci cadangan siaga dipindah ke tahap 2, bersama endpoint yang memakainya.
2. **Hak akses dan perangkat.** Endpoint token, pendaftaran perangkat, batas 3 perangkat, pelepasan oleh pengguna (3 kali per 30 hari), pelepasan otomatis setelah 60 hari tidak aktif. Uji logika batas dan perhitungan `exp`.
3. **Admin.** Allowlist email admin di env, pemeriksaan role di server, dan fitur admin v1 dari D29. Setiap aksi pembelian menulis `purchases`.
4. **Klien di app.** Layar login, penyimpanan dan verifikasi token, gate di UI dan MCP desktop, mode baca saja setelah trial habis, halaman Akun (status, perangkat, "Periksa status", "Beli via WhatsApp"), dan layar batas perangkat. Semua teks dalam English dan Bahasa Indonesia.
5. **Updater.** Terapkan `updatesBelow` di `desktop/updater/`, dengan uji untuk versi tepat di batas.
6. **Landing dan legal.** Landing page, Kebijakan Privasi, dan Syarat Penggunaan. Menunggu harga dan domain.
7. **Rilis 0.8.0.** Catatan rilis menjelaskan login dan trial untuk pengguna lama. Aktifkan manual pengguna yang dikenal pemilik.

## Menunggu pemilik

- Harga dalam Rupiah.
- Domain (subdomain untuk landing dan API, ditanam di app sebagai `baseURL`).
- Nomor WhatsApp untuk tombol `wa.me`.

## Risiko

| Risiko | Penanganan |
|---|---|
| Custom protocol tidak terdaftar di Linux AppImage | Terbukti di spike 0a: app menulis file `.desktop` sendiri di setiap start; salin kode manual sebagai cadangan |
| VPS atau Turso mati | Pengguna yang sudah login tetap jalan selama masa tenggang 30 hari; hanya login baru dan aktivasi yang terhambat |
| Kunci hak akses hilang atau bocor | Pulihkan dari password manager, atau beralih ke kunci cadangan siaga yang sudah ditanam di app |
| Gate dihapus dari build source | Diterima; gate ditujukan bagi pengguna biasa yang memakai installer |
