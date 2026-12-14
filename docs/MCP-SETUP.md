# Panduan Setup MCP Codex — Character Prompt Studio

Dokumen ini menjelaskan cara mendaftarkan server MCP `stdio` milik Character Prompt Studio di Codex, baik dari **aplikasi desktop terpasang** maupun dari **build pengembangan (`pnpm desktop:build`)**, serta cara memeriksa kesiapan backend dengan tool baca-saja `get_backend_status`.

Rujukan arsitektur dan keamanan ada di [Rencana MCP](MCP-PLAN.md) dan [Keputusan](DECISIONS.md) (D10, D14, D18, D22, D24, D25).

## Ringkasan Cara Kerja

- Codex menjalankan server MCP lokal (`dist-desktop/mcp.mjs`) melalui transport `stdio`.
- Server MCP menyambung ke proses worker backend lokal per folder data (`~/.prompt-studio`, atau `PROMPT_STUDIO_DATA_DIR` bila disetel) melalui IPC lokal khusus akun pengguna — sama seperti jendela desktop Electron.
- Jika backend belum berjalan (termasuk saat jendela desktop ditutup), MCP akan memulainya secara otomatis menggunakan runtime dari instalasi yang sama.
- Desktop dan MCP **harus berasal dari versi dan instalasi yang sama** agar versi aplikasi dan protokol backend cocok.

## Konfigurasi Codex (`config.toml` & `codex mcp add`)

Codex membaca konfigurasi server MCP `stdio` dari `~/.codex/config.toml` (di Windows: `%USERPROFILE%\.codex\config.toml`) di bawah tabel `[mcp_servers.<nama>]` dengan field `command`, `args`, dan `env` opsional.

Gunakan `tool_timeout_sec = 360` pada tabel server agar Codex dapat menunggu pengisian kredensial, konfirmasi, dan unduhan pembaruan. Jika mendaftarkan server lewat `codex mcp add`, tambahkan pengaturan waktu ini pada tabel yang dihasilkan di `config.toml`.

Setelah paket diganti, mulai sesi Codex baru agar proses MCP memakai versi Prompt Studio yang baru. Prompt Studio mencatat versi yang berhasil dipasang saat versi baru pertama kali dibuka lewat desktop atau MCP. Pada Windows, proses MCP dari paket lama keluar ketika pemasangan dimulai agar installer dapat mengganti executable. Jika pemasangan dibatalkan, tutup installer lalu buka Prompt Studio dari sistem operasi sebelum memulai ulang sesi Codex.

Saat menjalankan `dist-desktop/mcp.mjs` memakai binary Electron milik aplikasi terpasang, **`ELECTRON_RUN_AS_NODE = "1"` wajib disetel** di `env` agar binary Electron berjalan sebagai runtime Node, bukan membuka jendela aplikasi baru. (Proses worker backend dan helper dialog/media internal akan membersihkan `ELECTRON_RUN_AS_NODE` saat memanggil runner CLI atau jendela helper.)

> **Catatan keamanan:** Jangan pernah menaruh API key atau token rahasia (seperti `OPENAI_API_KEY` atau `PROMPT_STUDIO_API_KEY`) ke blok `env` di `config.toml` untuk MCP Prompt Studio. MCP tidak membaca maupun mengembalikan API key mentah; koneksi API dikelola secara lokal di aplikasi (D10).

### 1. macOS (`.app` terpasang)

Asumsi aplikasi terpasang di `/Applications/Character Prompt Studio.app` (sesuaikan bila dipasang di `~/Applications` atau lokasi lain):

- **Executable:** `/Applications/Character Prompt Studio.app/Contents/MacOS/Character Prompt Studio`
- **Entry point MCP:** `/Applications/Character Prompt Studio.app/Contents/Resources/app.asar/dist-desktop/mcp.mjs`
- **Env:** `ELECTRON_RUN_AS_NODE = "1"`

Tambahkan ke `~/.codex/config.toml`:

```toml
[mcp_servers.prompt_studio]
command = "/Applications/Character Prompt Studio.app/Contents/MacOS/Character Prompt Studio"
args = ["/Applications/Character Prompt Studio.app/Contents/Resources/app.asar/dist-desktop/mcp.mjs"]
env = { ELECTRON_RUN_AS_NODE = "1" }
tool_timeout_sec = 360
```

Atau lewat perintah CLI Codex:

```sh
codex mcp add prompt_studio \
  --env ELECTRON_RUN_AS_NODE=1 \
  -- "/Applications/Character Prompt Studio.app/Contents/MacOS/Character Prompt Studio" \
     "/Applications/Character Prompt Studio.app/Contents/Resources/app.asar/dist-desktop/mcp.mjs"
```

### 2. Windows (Installer NSIS `.exe`)

Lokasi instalasi Windows bergantung pada pilihan saat menjalankan installer NSIS (per-user vs per-machine atau folder kustom):

- **Default per-user NSIS:** `%LOCALAPPDATA%\Programs\Character Prompt Studio\Character Prompt Studio.exe`
- **Per-machine / kustom:** `<folder-instalasi>\Character Prompt Studio.exe` (misalnya `C:\Program Files\Character Prompt Studio\Character Prompt Studio.exe`)
- **Entry point MCP:** `<folder-instalasi>\resources\app.asar\dist-desktop\mcp.mjs` (di sebelah `.exe`)
- **Env:** `ELECTRON_RUN_AS_NODE = "1"`

Pastikan path di sistem Anda ada sebelum menulis ke `%USERPROFILE%\.codex\config.toml`. Di TOML, gunakan literal string (`'...'`) atau escape backslash (`\\`):

```toml
[mcp_servers.prompt_studio]
command = 'C:\Users\<nama-user>\AppData\Local\Programs\Character Prompt Studio\Character Prompt Studio.exe'
args = ['C:\Users\<nama-user>\AppData\Local\Programs\Character Prompt Studio\resources\app.asar\dist-desktop\mcp.mjs']
env = { ELECTRON_RUN_AS_NODE = "1" }
tool_timeout_sec = 360
```

Atau lewat CLI Codex (PowerShell):

```powershell
$appDir = Join-Path $env:LOCALAPPDATA "Programs\Character Prompt Studio"
codex mcp add prompt_studio `
  --env ELECTRON_RUN_AS_NODE=1 `
  -- "$appDir\Character Prompt Studio.exe" "$appDir\resources\app.asar\dist-desktop\mcp.mjs"
```

### 3. Linux (`.deb` terpasang)

Pada paket `.deb`, nama executable mengikuti nama paket (`prompt-studio`) dan lokasi instalasi bergantung pada lingkungan/paket sistem:

- **Executable umum:** `/opt/Character Prompt Studio/prompt-studio` (atau periksa target symlink dengan `readlink -f "$(command -v prompt-studio)"`)
- **Entry point MCP:** `<folder-instalasi>/resources/app.asar/dist-desktop/mcp.mjs` (umumnya `/opt/Character Prompt Studio/resources/app.asar/dist-desktop/mcp.mjs`)
- **Env:** `ELECTRON_RUN_AS_NODE = "1"`

Verifikasi path aktual di mesin Anda terlebih dahulu:

```sh
EXE="$(readlink -f /usr/bin/prompt-studio 2>/dev/null || echo '/opt/Character Prompt Studio/prompt-studio')"
echo "EXE=$EXE"
echo "ENTRY=$(dirname "$EXE")/resources/app.asar/dist-desktop/mcp.mjs"
```

Lalu daftarkan di `~/.codex/config.toml`:

```toml
[mcp_servers.prompt_studio]
command = "/opt/Character Prompt Studio/prompt-studio"
args = ["/opt/Character Prompt Studio/resources/app.asar/dist-desktop/mcp.mjs"]
env = { ELECTRON_RUN_AS_NODE = "1" }
tool_timeout_sec = 360
```

Atau lewat CLI Codex:

```sh
codex mcp add prompt_studio \
  --env ELECTRON_RUN_AS_NODE=1 \
  -- "/opt/Character Prompt Studio/prompt-studio" \
     "/opt/Character Prompt Studio/resources/app.asar/dist-desktop/mcp.mjs"
```

### 4. Linux AppImage (Catatan Penting Mount Sementara)

Ketika berkas `.AppImage` dijalankan, sistem me-mount isinya ke direktori sementara seperti `/tmp/.mount_*` (atau mengekstraknya sementara bila memakai `--appimage-extract-and-run`). Path mount tersebut **hanya ada selama proses AppImage aktif dan berubah setiap kali aplikasi dibuka**.

Karena itu, **jangan arahkan `config.toml` ke path `/tmp/.mount_*`**, sebab Codex tidak akan bisa menyambung saat jendela desktop ditutup atau setelah restart.

Pilihan di Linux untuk MCP Codex:

1. **Gunakan paket `.deb`** (disarankan) agar lokasi executable dan `resources/app.asar/dist-desktop/mcp.mjs` tetap stabil.
2. **Ekstrak AppImage secara manual** ke folder tetap bila tidak memakai `.deb`:
   ```sh
   ./Character-Prompt-Studio-<versi>-linux-x64.AppImage --appimage-extract
   ```
   Lalu arahkan `command` ke `<folder-tetap>/squashfs-root/prompt-studio` dan `args` ke `<folder-tetap>/squashfs-root/resources/app.asar/dist-desktop/mcp.mjs` dengan `ELECTRON_RUN_AS_NODE = "1"`. Ekstrak ulang saat mengganti versi. Setelah versi baru berjalan dari pembaruan, MCP dari hasil ekstrak lama berhenti dengan pesan untuk mengekstrak ulang dan membuka sesi Codex baru. Operasi yang membuka Electron, seperti dialog kredensial dan pemilihan frame, memerlukan sandbox Chromium yang bisa berjalan pada sistem. Gunakan paket `.deb` bila kebijakan sandbox sistem memblokir AppImage ekstrak.
3. **Jalankan dari build pengembangan repo** (lihat bagian di bawah).

### 5. Lingkungan Pengembangan (`pnpm desktop:build`)

Untuk pengembangan lokal dari source repo (membutuhkan Node.js `>= 24`):

1. Bangun artefak desktop termasuk `dist-desktop/mcp.mjs`, `dist-desktop/backend-worker.mjs`, dan `dist/`:
   ```sh
   pnpm desktop:build
   ```
2. Daftarkan `node` langsung ke `dist-desktop/mcp.mjs` (dengan Node biasa, `ELECTRON_RUN_AS_NODE` tidak diperlukan; gunakan `PROMPT_STUDIO_DATA_DIR` bila ingin memisahkan folder data pengujian dari `~/.prompt-studio`):

```toml
[mcp_servers.prompt_studio_dev]
command = "node"
args = ["/path/ke/repo/dist-desktop/mcp.mjs"]
tool_timeout_sec = 360
# Opsional, untuk mengisolasi data uji dari ~/.prompt-studio:
# env = { PROMPT_STUDIO_DATA_DIR = "/tmp/prompt-studio-dev-data" }
```

Untuk verifikasi otomatis jalur dev maupun paket macOS terpasang, gunakan skrip smoke test repo:

```sh
pnpm desktop:build
node scripts/smoke-mcp.mjs
# Atau terhadap bundle macOS terpasang:
node scripts/smoke-mcp.mjs --app "/Applications/Character Prompt Studio.app"
```

Tambahkan `--confirm-admin` untuk menguji penolakan dan persetujuan pada dialog admin. Skrip memakai direktori data sementara dan hanya mengubah pengaturan Generate. Pada Windows dan Linux, berikan `--exe` dan `--resources-dir` untuk menguji koneksi MCP dan job Reverse dari paket, serta `--desktop-tools` untuk menguji jembatan desktop dan pemilihan video. Jika executable Codex tidak dikenali lewat `PATH`, berikan path binernya melalui `--codex`.

## Verifikasi Setup dan Tool Status (`get_backend_status`)

Setelah mendaftarkan konfigurasi:

1. Periksa entri di Codex:
   ```sh
   codex mcp list
   codex mcp get prompt_studio
   ```
2. Di sesi Codex, panggil tool baca-saja **`get_backend_status`** untuk memverifikasi bahwa server MCP `stdio` berhasil terhubung ke backend lokal Prompt Studio.
   - `get_backend_status` melaporkan kesiapan worker, versi aplikasi, versi protokol, dan apakah ada pekerjaan aktif.
   - `get_update_status` melaporkan status pembaruan. `get_desktop_info` menampilkan informasi runtime dan apakah jendela desktop terbuka. Keduanya tersedia saat jendela utama ditutup.
   - `list_runners` dan `get_settings` menampilkan ringkasan runner serta koneksi tersimpan.

## Batasan Keamanan & Administratif

- **Tidak ada API key di MCP:** API key provider tetap disimpan di penyimpanan lokal aplikasi (D10) dan tidak pernah dikirim melalui respons, log, atau dialog konfirmasi MCP. Tool MCP hanya menampilkan status koneksi dan nilai tersamarkan.
- **Tidak ada mutasi pengaturan atau instalasi diam-diam:** Menjalankan pemeriksaan status (`get_backend_status`) tidak mengubah konfigurasi apa pun. Operasi administratif atau pemasangan pembaruan melalui MCP tidak dapat mengeksekusi mutasi pengaturan atau instalasi tanpa persetujuan lokal pengguna yang terikat pada target dan status terkini (`UpdateState` / versi yang disetujui), dan updater tetap menolak pemasangan selama masih ada job backend yang aktif. Bila pemasangan dibatalkan atau gagal, MCP menolak menyalakan backend sampai aplikasi desktop Prompt Studio dibuka langsung oleh pengguna.
- **Isolasi runner Codex (D14 & D22):** Saat Prompt Studio menjalankan job analisis atau Generate gambar lewat Codex CLI milik pengguna, proses runner dijalankan dalam mode terkunci (`--ignore-user-config` dan tool dimatikan sesuai mode), sehingga runner tidak memuat ulang konfigurasi `[mcp_servers.*]` milik pengguna dan tidak bisa memanggil MCP Prompt Studio secara rekursif.
