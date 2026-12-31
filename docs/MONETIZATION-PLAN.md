# Rencana monetisasi dan login — Character Prompt Studio

Status: disetujui pemilik 2026-12-22, dicatat sebagai **D29** di [DECISIONS.md](DECISIONS.md). Tahap 0 (spike login) selesai 2026-12-22, tahap 1 selesai kecuali deploy, tahap 2 dan 3 selesai, tahap 4 selesai di macOS dev, tahap 5 selesai; hasilnya di [spike/results/deeplink.md](../spike/results/deeplink.md) dan [spike/results/auth.md](../spike/results/auth.md). Harga dan domain masih menunggu pemilik.

**2026-12-31:** trial dan pembelian diubah oleh **D51**: trial 30 hari sejak hasil pertama, dan paket Bulanan, Tahunan, serta Permanen. Urutan kerjanya: (1) server dan admin di `prompt-studio-web` — selesai; (2) app, rilis 0.15.0; (3) landing, Ketentuan, dan aktivasi trial 30 hari, di-merge pada hari app terbit. Bagian di bawah mencatat rencana dan hasil D29 apa adanya.

## Tujuan

Prompt Studio dijual sekali beli dengan update sampai sebelum `2.0.0`. App desktop meminta login Google, memberi trial 7 hari dengan fitur penuh, lalu masuk mode baca saja sampai pembelian diaktifkan. Pembayaran manual lewat WhatsApp, dan aktivasi dilakukan pemilik di halaman admin.

## Keputusan

Teks final ada di **D29** [DECISIONS.md](DECISIONS.md). Dokumen ini hanya membagi pekerjaannya.

## Arsitektur

```
prompt-studio-web (repo private, TanStack Start, Dokploy + Cloudflare Tunnel)
 ├─ /                    landing: penjelasan, harga, unduh, tombol WhatsApp (app menautkan ke sini untuk unduh manual, D30)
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
1. **Kerangka repo server — selesai, sudah di produksi.** Repo private `ratamaadhi/prompt-studio-web`: TanStack Start + Nitro, Better Auth (Google, Electron, admin; role admin hanya untuk email di `ADMIN_EMAILS`), Drizzle + libSQL (file lokal saat dev, database Turso `prompt-studio` di produksi, migrasi awal sudah diterapkan), halaman `/sign-in` dan `/auth/done` untuk app desktop, `/api/health`, dan Dockerfile yang menjalankan migrasi setiap start. Login Google dan role admin terbukti di dev (port 4000, karena 3000 dipakai app). Sejak 2026-12-23 berjalan di Dokploy pada `https://cps.tamaspace.web.id` (Cloudflare Tunnel ke Traefik), dengan database Turso produksi. Sisa: CI di repo private menunggu billing GitHub Actions.
   - Kunci utama dan kunci cadangan siaga dipindah ke tahap 2, bersama endpoint yang memakainya.
2. **Hak akses dan perangkat.** Endpoint token, pendaftaran perangkat, batas 3 perangkat, pelepasan oleh pengguna (3 kali per 30 hari), pelepasan otomatis setelah 60 hari tidak aktif. Uji logika batas dan perhitungan `exp`.
3. **Admin.** Allowlist email admin di env, pemeriksaan role di server, dan fitur admin v1 dari D29. Setiap aksi pembelian menulis `purchases`.
4. **Klien di app — selesai, dirilis di 0.8.0.** Layar login, penyimpanan dan verifikasi token, gate di UI dan MCP desktop, mode baca saja setelah trial habis, halaman Akun (status, perangkat, "Periksa status", "Beli via WhatsApp"), dan layar batas perangkat. Semua teks dalam English dan Bahasa Indonesia.
   - **Sakelar.** Sign-in dan gate hanya aktif bila `desktop/account/config.ts` punya URL server akun. Nilainya tetap `null` sampai rilis 0.8.0, lalu diisi `https://cps.tamaspace.web.id`; rilis sebelumnya tanpa login. Untuk dev: `PROMPT_STUDIO_ACCOUNT_URL=http://localhost:4000` (harus sama dengan `BETTER_AUTH_URL` server, atau login gagal dengan `state_mismatch`). Nomor WhatsApp datang dari server di respons `/api/entitlement` (diisi di `/admin/settings`) dan disimpan di `<data>/account/whatsapp`; tanpa nomor, tombol "Beli via WhatsApp" tidak tampil.
   - **Letak gate.** Backend worker desktop memasang pemeriksaan di `src/server/work-gate.server.ts`, jadi UI dan MCP lewat satu pintu. Mode web lokal tidak memasangnya. Yang dikunci: job baru (termasuk duplikat), regenerasi slot, perapian Reverse, dan Generate gambar. Riwayat, Galeri, menyalin, dan menyunting teks hasil lama tetap terbuka di jendela app.
   - **MCP desktop.** Selain gate di atas, `desktop/mcp-gate.ts` menolak setiap alat MCP yang menulis (tanpa `readOnlyHint`) saat belum masuk atau trial habis. Contohnya: ganti nama, hapus, sunting teks, unggah, impor, dan pengaturan runner. Yang tetap terbuka: alat baca, membatalkan pekerjaan, update app, serta membuka dan mengekspor media (`OPEN_WRITE_TOOLS`). Sakelarnya sama dengan backend worker: hanya aktif bila URL server akun ada.
   - **Main process.** `desktop/account/` berisi verifikasi token offline dengan kunci `primary` dan `standby`, ID perangkat acak, klien Better Auth tanpa `setupMain()`, pendaftaran `promptstudio://` (file `.desktop` sendiri untuk AppImage), dan controller yang me-refresh token saat start, setiap 6 jam, dan lewat "Periksa status".
   - **Terbukti.** Uji unit untuk token, gate, controller, dan teks. Kontrak dengan `prompt-studio-web` lokal yang memakai kunci primary produksi: token lolos verifikasi dengan kunci yang ditanam, lalu trial → trial habis (baca saja) → pembelian aktif → perangkat ke-4 ditolak → lepas satu → diterima. Di app dev macOS dengan login Google pemilik (2026-12-22): login lewat link `promptstudio://` dan lewat tempel kode, sesi bertahan setelah restart, halaman Akun, keluar lalu masuk lagi tanpa trial baru. Uji pertama menemukan bahwa `net.fetch` Chromium menolak header `cookie` buatan sendiri (`net::ERR_FAILED`); permintaan akun kini memakai `fetch` Node.
   - **Belum.** Callback otomatis di app terpaket (di mode dev macOS link membuka app lain yang terdaftar, jadi kode ditempel), dan login di Windows dan Linux. Lihat tahap 7. Sesi di Linux tanpa keyring hanya bertahan di memori (keterbatasan `safeStorage`), jadi pengguna itu login ulang setiap app dibuka. Bila hanya MCP yang berjalan tanpa jendela app, token tidak di-refresh sampai app dibuka.
5. **Updater — selesai.** `pickUpdate` melewati rilis yang versi intinya sama dengan atau di atas `updatesBelow`, jadi `2.0.0` dan `2.0.0-beta.1` sama-sama tidak dipasang di bawah batas `2.0.0`. Nilainya dibaca dari token yang sah untuk perangkat ini setiap kali updater memeriksa; tanpa token, atau bila nilainya bukan versi, batasnya `2.0.0`. Batas ini berlaku di semua build desktop, juga sebelum server akun diisi. Uji mencakup versi tepat di batas, prerelease 2.0, nilai dari token, dan controller yang tetap idle.
6. **Landing dan legal — selesai dan di produksi, legal menunggu tinjauan.** Landing page, Kebijakan Privasi, Syarat Penggunaan, dan halaman masuk dengan gaya yang sama (`prompt-studio-web` PR #3 dan #4). Situs menjadi tempat unduh manual dan catatan rilis, karena app tidak lagi menautkan ke repo (D30).
   - **Isian.** Harga, nomor WhatsApp, serta nama dan email pengelola diisi di `/admin/settings` (terisi sejak 2026-12-23). Kolom yang kosong menampilkan "Diumumkan segera" atau tanda kurung kosong. Teks legal masih draf dan perlu ditinjau sebelum rilis.
   - **Unduhan (D31) — selesai.**
     - **Setup.** Bucket R2 `prompt-studio-downloads` (Asia-Pacific). Token API hanya Object Read & Write untuk bucket itu. Environment GitHub `downloads` berisi secret `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` dan variabel `R2_BUCKET`.
     - **Workflow.** `.github/workflows/downloads.yml` dengan `scripts/publish-downloads.ts`. Uji pertama 2026-12-23 dijalankan manual untuk `v0.7.1`. Tanda tangan manifest dan hash kelima installer lolos, lalu installer dan `latest.json` terunggah.
     - **Domain.** Custom domain bucket `https://cps-dl.tamaspace.web.id`, dilayani langsung oleh Cloudflare tanpa lewat tunnel. `DOWNLOADS_URL` di env Dokploy memakai alamat itu. URL `r2.dev` hanya dipakai saat uji dan boleh dimatikan.
     - **Terbukti di produksi (2026-12-23).** `latest.json` terbaca dengan cache 60 detik. Kelima installer menjawab 200 dengan cache `immutable` dan mendukung unduhan sebagian. Situs menampilkan versi 0.7.1, dan kelima `/download/{platform}` mengalihkan ke domain itu.
7. **Rilis 0.8.0 — dirilis 2026-12-23 (pre-release).** `desktop/account/config.ts` berisi `https://cps.tamaspace.web.id`, dan catatan rilis serta README menjelaskan login, trial, dan data yang diterima server akun. Smoke test CI memakai token dari kunci `ci` (D33). Untuk dev, `PROMPT_STUDIO_ACCOUNT_URL` tetap menimpa URL bawaan.
   - **Uji sebelum tag.** Pemilik menguji app dev 0.8.0 di macOS dengan folder data terpisah, terhubung ke server produksi, memakai akun uji. Yang lolos: login (kode ditempel, karena link `promptstudio://` membuka app 0.7.1 yang terpasang), trial, mode baca saja setelah `trialEndsAt` dimundurkan di database, banner dan tombol WhatsApp dengan nomor dari server, aktivasi dari `/admin` menjadi Dibeli, lalu pembatalan yang kembali ke baca saja. Pembatalan baru terlihat di app pada refresh berikutnya: saat start, setiap 6 jam, atau lewat "Periksa status". Paling lama 30 hari bila offline. Ini disengaja (D29).
   - **CI.** Run tag lolos di keempat platform, termasuk smoke macOS arm64. Run-run sebelumnya beberapa kali gagal karena GitHub tidak memberi runner macOS arm64 ("not acquired by Runner of type hosted"). Draft rilis kini tetap dibuat bila hanya smoke itu yang tidak dapat runner (`.github/smoke-results.sh`). Smoke yang sempat berjalan lalu gagal tetap memblokir.
   - **Ditemukan saat uji.**
     - Server produksi menandatangani token dengan kunci privat lama yang bukan pasangan kunci `primary` di app. Semua login di app berakhir di layar masuk tanpa error di server. Env Dokploy diganti, dan sejak `prompt-studio-web` PR #10 container menolak start bila kuncinya tidak cocok dengan kunci app.
     - Setelah Publish, tautan unduh situs memberi 404 selama sekitar 5 menit, karena installer lama dihapus sebelum cache `latest.json` situs habis. Diperbaiki dengan jeda 7 menit sebelum penghapusan (D31 diperjelas).
   - **Belum diuji.** Callback `promptstudio://` di app terpasang, login di Windows dan Linux, batas 3 perangkat di komputer sungguhan, dan auto-update dari 0.7.1 ke 0.8.0.
   - **Sesudah rilis.** Pemilik mengaktifkan pembelian untuk akunnya sendiri dan untuk pengguna yang dikenal, setelah mereka login pertama kali.

## Menunggu pemilik

- Harga, nomor WhatsApp, serta nama dan email pengelola: diisi sendiri di `/admin/settings`, tanpa rilis atau deploy.
- Tinjauan teks Kebijakan Privasi dan Syarat Penggunaan.

## Risiko

| Risiko | Penanganan |
|---|---|
| Custom protocol tidak terdaftar di Linux AppImage | Terbukti di spike 0a: app menulis file `.desktop` sendiri di setiap start; salin kode manual sebagai cadangan |
| VPS atau Turso mati | Pengguna yang sudah login tetap jalan selama masa tenggang 30 hari; hanya login baru dan aktivasi yang terhambat |
| Kunci hak akses hilang atau bocor | Pulihkan dari password manager, atau beralih ke kunci cadangan siaga yang sudah ditanam di app |
| Gate dihapus dari build source | Diterima; gate ditujukan bagi pengguna biasa yang memakai installer |
