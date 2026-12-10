# Rencana desktop app — Character Prompt Studio

Status: disetujui pemilik 2026-12-10, dicatat sebagai D17 di [DECISIONS.md](DECISIONS.md). Bundle ID `dev.tama.characterpromptstudio`.

## Tujuan

App yang sama (TanStack Start + `src/core`) dibungkus Electron dan dibagikan lewat installer untuk macOS, Windows, dan Linux. Mode web (`pnpm dev`) tetap jalan seperti sekarang.

## Usulan D17

> **D17 — Kulit desktop Electron; dibagikan lewat installer (menggantikan bagian desktop D2 dan bagian ffmpeg D9)**
> App didistribusikan sebagai "Character Prompt Studio" untuk macOS, Windows, dan Linux. Electron dipilih karena seluruh backend sudah Node (spawn CLI, `node:sqlite`, `sharp`) dan Electron membawa Node sendiri; `src/core` tidak berubah kecuali penyesuaian lintas OS. Server TanStack Start dijalankan di proses utama Electron dan dilayani lewat skema `app://` tanpa membuka port. ffmpeg/ffprobe (build LGPL) dibundel per platform, menggantikan "ffmpeg sistem" di D9. Agent CLI tetap milik user: app membaca `PATH` dari login shell, dan user bisa mengisi path CLI manual. Build per OS lewat CI; installer macOS ditandatangani + dinotarisasi, installer Windows ditandatangani. Ditolak: Tauri (perlu Rust + sidecar Node, tiga webview berbeda), NW.js/Neutralino/Electrobun (tooling lebih lemah atau backend harus pindah ke Bun), launcher browser (tidak terasa seperti app).

## Fakta yang sudah dicek

- Electron 45.x membawa Node 24.23 → cocok dengan `engines: node >=24` dan `node:sqlite`.
- Hasil build server (`dist/server/server.js`) mengekspor fetch handler (`Request → Response`), bukan server HTTP. Itu bisa dipasang langsung ke `protocol.handle('app', …)` Electron; aset statis diambil dari `dist/client`.
- Penyimpanan sudah bisa diarahkan lewat `PROMPT_STUDIO_DATA_DIR` ([store.server.ts:17](../src/server/store.server.ts)).
- Repo GitHub sudah ada (`ratamaadhi/character-prompt-studio`) → bisa dipakai untuk CI dan GitHub Releases.

## Arsitektur

```
Electron main (Node 24)
 ├─ protocol.handle('app')  → aset dist/client  atau  fetch handler dist/server/server.js
 │                                                    └─ src/server → src/core → spawn CLI / ffmpeg / sharp / sqlite
 ├─ PATH dari login shell (macOS/Linux) saat start
 ├─ env: PROMPT_STUDIO_DATA_DIR, PROMPT_STUDIO_FFMPEG_DIR
 └─ BrowserWindow (contextIsolation, sandbox, tanpa nodeIntegration) → app://local/
```

Keputusan teknis di dalamnya:

1. **Skema `app://` alih-alih port localhost.** Tidak ada port yang terbuka, jadi situs lain di browser user tidak bisa memanggil server function yang menjalankan CLI. Ini lebih aman daripada mode web sekarang. Cadangan bila streaming/upload bermasalah di skema kustom: server HTTP di `127.0.0.1` port acak + token per sesi.
2. **Server di proses utama dulu.** Kerja berat (`sharp`, ffmpeg, CLI) sudah async atau berjalan di proses anak. Bila UI terasa macet, pindahkan ke `utilityProcess`.
3. **Kode desktop di folder `desktop/`** (main, preload, konfigurasi builder). `src/core` tidak mengimpor apa pun dari Electron.
4. **Folder data tetap `~/.prompt-studio`** supaya riwayat dari mode web ikut terbawa. (Alternatif: folder `userData` bawaan OS.)
5. **Packaging dengan electron-builder**: `.dmg` (macOS arm64 + x64), `.exe` NSIS (Windows x64), `.AppImage` + `.deb` (Linux x64). Auto-update dari GitHub Releases, lihat D18 dan [AUTO-UPDATE-PLAN.md](AUTO-UPDATE-PLAN.md). `sharp` dan ffmpeg dikeluarkan dari asar (`asarUnpack`).

## Tahapan

### Tahap 0 — Keputusan dan spike (±½ hari)
- Catat D17.
- Spike: Electron memuat `dist/server/server.js` lewat `app://`, satu alur Composer jalan dengan Claude Code + upload video. Pastikan `sharp` dan `node:sqlite` termuat di Electron.
- Selesai bila: satu prompt berhasil dibuat dari dalam jendela Electron di macOS.
- **Hasil (2026-12-10, selesai):** Electron 45.6.1 memuat app lewat `app://local`. Deteksi keempat CLI + ffmpeg, tes vision Claude Code, upload foto (`sharp`) dan video (`ffprobe`), serta satu job Motion penuh (grid ffmpeg → Claude Code → jawaban terstruktur) berjalan. Temuan:
  - Node memberi `app://` origin `null`, jadi handler menerjemahkan URL ke `http://app.local` untuk server dan mengembalikan header `Location` ke `app://local`.
  - Chromium tidak mengirim `Origin`/`Referer`/`Sec-Fetch-Site` untuk skema kustom, sehingga cek CSRF TanStack Start menolak semua server function. Handler menandai request sebagai `same-origin`; aman karena `app://` hanya bisa dijangkau halaman app sendiri dan navigasi keluar diblok.
  - pnpm 11 memblok skrip install Electron; `pnpm-workspace.yaml` berisi `allowBuilds: electron`. Binary Electron diunduh saat pertama dijalankan.

### Tahap 1 — Kulit macOS untuk dev (±1–2 hari)
- `desktop/main.ts`, `desktop/preload.ts`, skrip `pnpm desktop:dev` (memuat Vite dev server) dan `pnpm desktop:build`.
- Ambil `PATH` dari login shell; tampilkan di Settings bila CLI tidak ditemukan.
- Settings: isian path manual per CLI (disimpan di folder data).
- Jendela: nama app, ukuran minimum, menu standar, link eksternal dibuka di browser, navigasi di luar `app://` diblok.
- Selesai bila: semua menu (Composer, Karakter, Motion, Reverse, Riwayat, Arsip, Settings) jalan dari `.app` yang dibuka lewat Finder.
- **Hasil (2026-12-10):** path manual per CLI di Pengaturan (SQLite, satu sumber resolusi untuk deteksi/job/tes vision/daftar model). `.app` hasil packaging yang dibuka lewat `open` menemukan CLI di `~/.local/bin` lewat PATH login shell. Catatan: app desktop tidak membaca `.env` proyek, jadi koneksi API dari env hanya ada di mode web; di desktop koneksi ditambahkan lewat UI.

### Tahap 2 — ffmpeg dibundel (±1 hari)
- Pilih sumber build ffmpeg/ffprobe **LGPL** per platform/arsitektur dan simpan atribusinya.
- `frames.ts` memakai `PROMPT_STUDIO_FFMPEG_DIR` lebih dulu, lalu fallback ke `PATH` (mode web tetap memakai ffmpeg sistem).
- Selesai bila: video diproses di mesin tanpa ffmpeg terpasang.
- **Hasil (2026-12-10):** `pnpm ffmpeg:fetch` + `PROMPT_STUDIO_FFMPEG_DIR` di `frames.ts`. macOS dibangun dari source 8.1.4 dengan konfigurasi LGPL minimal (±20 MB per binary). Windows/Linux sementara memakai build BtbN varian `lgpl` (LGPL v3, banyak library statis) — ±134 MB per binary, terlalu besar. Detail: `desktop/resources/ffmpeg/README.md`.
- **CI hijau (2026-12-10):** build + uji asap di keempat runner. Uji asap (`scripts/smoke-desktop.mjs`) memasang installer seperti user, menaruh CLI palsu di PATH, membuka app lewat DevTools Protocol, lalu memeriksa judul, versi keempat CLI, ffmpeg dari dalam app, serta unggah foto (`sharp`) dan video 2 detik (`ffprobe`). Workflow `test.yml` menjalankan typecheck + tes di Linux, macOS, Windows untuk tiap push/PR.

### Tahap 3 — Installer macOS tanpa tanda tangan (±½ hari)
- Konfigurasi electron-builder, ikon, `appId`, `.dmg` arm64 + x64.
- Selesai bila: `.dmg` terpasang dan jalan di Mac lain (lewat "Open Anyway").
- **Hasil (2026-12-10):** electron-builder 26.18.1, `.dmg` arm64 ±150 MB (termasuk ffmpeg ±40 MB; `app.asar` 50 MB setelah dependensi khusus build dipindah ke devDependencies). Ikon dari logo yang ada (`scripts/make-icon.mjs`). Belum diuji di Mac lain. `.dmg` x64 harus dibangun di runner x64 (CI) karena `@img/sharp-darwin-x64` tidak terpasang di Mac arm64.

### Tahap 4 — Port Windows (±2–3 hari, perlu mesin/VM Windows)
Perubahan di `src/core/runner` dan `src/core/media`, masing-masing dengan tes:
- `resolveExecutable` dan `resolveBinary` mengenali `PATHEXT` (`.exe`, `.cmd`).
- CLI yang dipasang lewat npm berupa shim `.cmd`; Node menolak menjalankannya tanpa shell. Perlu jalur spawn khusus Windows dengan argumen yang di-escape aman.
- `killTree` memakai `process.kill(-pid)` (grup proses POSIX); di Windows diganti `taskkill /T /F`.
- Cek tiap runner di Windows: Codex `--sandbox read-only`, Antigravity ACP, OpenCode, Claude Code.
- Selesai bila: keempat runner CLI + runner API jalan di Windows dan installer `.exe` terpasang.
- **Hasil (2026-12-10, sebagian):** PATHEXT, shim `.cmd` lewat `cross-spawn`, `taskkill /T /F`, tanpa jendela konsol. Seluruh tes lolos di runner `windows-2025` (CRLF dikunci lewat `.gitattributes`). Dua bug runtime ketemu dan diperbaiki: pembatalan job tidak menunggu proses anak keluar sehingga folder job terkunci, dan prompt multi-baris OpenCode ditolak `cmd.exe` (kini lewat stdin di semua OS). Uji asap CI memasang `.exe` dan mendeteksi CLI palsu `.cmd`. **Belum:** job sungguhan dengan CLI asli yang sudah login di Windows (butuh mesin/VM Windows).

### Tahap 5 — Linux (±1 hari)
- `.AppImage` + `.deb`, cek `PATH` dari login shell dan sandbox Chromium.
- Selesai bila: jalan di Ubuntu LTS.
- **Hasil (2026-12-10, sebagian):** uji asap CI di `ubuntu-22.04` menjalankan `.AppImage` dan `.deb`, mendeteksi CLI palsu dan ffmpeg bawaan, dan mengunggah foto + video. Berjalan dengan `--no-sandbox` di CI; sandbox Chromium di distro desktop (mis. Ubuntu 24.04 dengan pembatasan user namespace) belum diuji.

### Tahap 6 — CI dan rilis (±1 hari)
- GitHub Actions matrix (macos-arm64, macos-x64, windows, ubuntu): `pnpm test` + build installer di tiap OS, unggah ke GitHub Release draft saat push tag `v*`.
- Ganti ffmpeg Windows/Linux dengan build LGPL minimal sendiri (konfigurasi sama dengan macOS) di CI, supaya installer tidak membengkak ±270 MB dan daftar lisensi pihak ketiga tetap pendek.
- **Hasil (2026-12-10):** `.github/workflows/desktop.yml` (tag `v*` → rilis draft; `workflow_dispatch` → artefak saja; matriks macos-15, macos-15-intel, windows-2025, ubuntu-22.04; ffmpeg di-cache per hash skrip). Keempat target kini dibangun dari source 8.1.4 yang sama dengan daftar komponen minimal bersama (`scripts/ffmpeg-build-common.sh`): Linux native, Windows cross-compile mingw-w64 di Linux (artefak diserahkan ke job Windows), macOS ±7 MB per binary. Penandatanganan tetap tahap 7. Celah yang diketahui: AV1 perangkat lunak (butuh dav1d) belum ada. Detail: `desktop/resources/ffmpeg/README.md`.

### Tahap 7 — Tanda tangan (±1 hari setelah akun siap)
- macOS: sertifikat Developer ID, hardened runtime, notarisasi; binary ffmpeg ikut ditandatangani. Sampai saat itu bundle ditandatangani ad-hoc (`mac.identity: "-"`).
- Windows: Azure Trusted Signing atau sertifikat OV/EV.
- Auto-update tidak lagi menunggu tahap ini; dipindah ke [AUTO-UPDATE-PLAN.md](AUTO-UPDATE-PLAN.md) (D18). Setelah Developer ID ada, updater macOS sendiri boleh diganti `electron-updater`; manifest bertanda tangan tetap dipakai.

### Tahap 8 — Rapikan
- Halaman "Tentang" berisi versi app dan lisensi pihak ketiga (ffmpeg LGPL, dll.).
- Log app di folder data untuk laporan bug.

Perkiraan total: ±8–11 hari kerja. Tahap 0–3 (macOS siap dicoba orang lain tanpa tanda tangan) ±3–4 hari.

## Risiko

| Risiko | Mitigasi |
|---|---|
| Streaming/upload di skema `app://` tidak berperilaku sama dengan HTTP | Diuji di Tahap 0; cadangan: localhost port acak + token |
| `PATH` login shell gagal dibaca (shell user lambat/rusak) | Timeout + isian path manual di Settings |
| Perilaku CLI di Windows berbeda (sandbox, shim) | Tahap 4 khusus Windows, diuji langsung di mesin Windows |
| Lisensi ffmpeg | Hanya build LGPL, atribusi di halaman Tentang |
| pnpm + electron-builder (dependensi tidak di-hoist) | Atur `node-linker` atau bundling main process; diuji di Tahap 3 |
| Ukuran installer ±150–200 MB | Diterima sebagai harga Electron |

## Yang dibutuhkan dari pemilik

| Kapan | Apa |
|---|---|
| Sekarang | Persetujuan rencana ini dan teks D17 |
| Sekarang | Bundle ID, mis. `dev.tama.characterpromptstudio` |
| Tahap 3 | Ikon app (atau saya buatkan) |
| Tahap 4–5 | Akses mesin/VM Windows dan Linux untuk uji (CI saja tidak cukup untuk menguji CLI yang perlu login) |
| Tahap 6 | Izin menambah GitHub Actions dan rilis di repo |
| Tahap 7 | Akun Apple Developer (USD 99/tahun) dan penanda tangan Windows; kredensial dimasukkan sebagai secret CI, tidak pernah ke repo atau chat |
