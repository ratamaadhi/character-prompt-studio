# Pasang MCP Character Prompt Studio di agent Anda

Dengan MCP, agent AI Anda bisa memakai Character Prompt Studio langsung dari percakapan: mengunggah foto, menjalankan menu Karakter, Composer, Motion, dan Reverse, menyunting hasilnya, sampai membuat gambar.

**MCP tersedia mulai versi 0.5.0.** Versi yang lebih lama belum memuat server MCP.

Agent yang sudah diuji (macOS): **Codex**, **Claude Code**, **Antigravity** (`agy`), dan **OpenCode**. Langkah Windows dan Linux mengikuti struktur paket yang sama, tetapi **belum diuji** dengan keempat agent tersebut.

## Cara tercepat: minta agent yang memasang

Pasang dulu aplikasinya ([README](../README.md#unduh-dan-pasang)), lalu tempel pesan ini ke agent Anda:

```text
Pasang MCP Character Prompt Studio di agent ini. Ikuti panduan di
https://raw.githubusercontent.com/ratamaadhi/character-prompt-studio/main/docs/MCP-SETUP.md
untuk sistem operasi saya, lalu beri tahu cara mengeceknya.
```

Mulai versi 0.5.1, pesan yang sama ada di aplikasi, di **Pengaturan › MCP**, lengkap dengan lokasi aplikasi Anda. Di sana juga ada perintah siap salin untuk tiap agent.

Agent akan meminta izin sebelum menjalankan perintah. Setelah selesai, mulai sesi agent baru, lalu lanjut ke [Cek hasil pemasangan](#cek-hasil-pemasangan).

### Aturan untuk agent yang memasang

- Bila pesan pengguna menyertakan `Program:` dan `Server MCP:`, pakai kedua path itu sebagai `EXE` dan `ENTRY`, dan lewati penentuan lokasi di [langkah 1](#1-tentukan-lokasi-aplikasi).
- Pastikan kedua file di [langkah 1](#1-tentukan-lokasi-aplikasi) ada sebelum mendaftarkan apa pun. Bila tidak ada, berhenti dan tanyakan lokasi aplikasinya.
- Daftarkan hanya di agent yang sedang dipakai, dengan nama `prompt_studio`. Bila nama itu sudah terdaftar, tunjukkan isinya dan tanyakan dulu sebelum menggantinya.
- Jangan menaruh API key atau token apa pun di `env`.
- Jalankan juga [langkah 3](#3-naikkan-batas-waktu-codex-dan-antigravity) bila agent-nya Codex atau Antigravity.
- Tool MCP baru muncul di sesi baru. Sampaikan itu ke pengguna.

## Pasang manual

### 1. Tentukan lokasi aplikasi

Jalankan blok sesuai sistem operasi. Keduanya mengisi `EXE` (program) dan `ENTRY` (server MCP). Pakai terminal yang sama untuk langkah 2.

**macOS**

```sh
APP="/Applications/Character Prompt Studio.app"   # ganti bila dipasang di lokasi lain
EXE="$APP/Contents/MacOS/Character Prompt Studio"
ENTRY="$APP/Contents/Resources/app.asar/dist-desktop/mcp.mjs"
ls "$EXE" "$APP/Contents/Resources/app.asar"
```

**Windows (PowerShell, belum diuji)**

```powershell
$appDir = Join-Path $env:LOCALAPPDATA "Programs\Character Prompt Studio"   # ganti bila memilih folder lain saat instalasi
$EXE = "$appDir\Character Prompt Studio.exe"
$ENTRY = "$appDir\resources\app.asar\dist-desktop\mcp.mjs"
Test-Path $EXE, "$appDir\resources\app.asar"
```

**Linux `.deb` (belum diuji)**

```sh
EXE="$(readlink -f "$(command -v prompt-studio)")"
[ -n "$EXE" ] || EXE="/opt/Character Prompt Studio/prompt-studio"
ENTRY="$(dirname "$EXE")/resources/app.asar/dist-desktop/mcp.mjs"
ls "$EXE" "$(dirname "$EXE")/resources/app.asar"
```

Memakai AppImage? Baca [catatan AppImage](#linux-appimage) dulu.

### 2. Daftarkan ke agent

`ELECTRON_RUN_AS_NODE=1` wajib ada. Tanpa variabel itu, program akan membuka jendela aplikasi, bukan server MCP. Urutan argumen di bawah berbeda antar agent, jadi salin apa adanya.

**Codex**

```sh
codex mcp add prompt_studio --env ELECTRON_RUN_AS_NODE=1 -- "$EXE" "$ENTRY"
```

**Claude Code** (tersedia di semua folder karena `-s user`)

```sh
claude mcp add -s user prompt_studio -e ELECTRON_RUN_AS_NODE=1 -- "$EXE" "$ENTRY"
```

**Antigravity**

```sh
agy mcp add --env ELECTRON_RUN_AS_NODE=1 prompt_studio -- "$EXE" "$ENTRY"
```

**OpenCode**

```sh
opencode mcp add --global --env ELECTRON_RUN_AS_NODE=1 prompt_studio -- "$EXE" "$ENTRY"
```

### 3. Naikkan batas waktu (Codex dan Antigravity)

Sebagian tool menunggu Anda, misalnya dialog konfirmasi atau pengisian API key. Beri waktu 6 menit. Perintah `mcp add` tidak punya opsi untuk ini, jadi sunting file konfigurasinya.

**Codex**, di `~/.codex/config.toml` (Windows: `%USERPROFILE%\.codex\config.toml`), tambahkan satu baris pada tabel yang baru dibuat:

```toml
[mcp_servers.prompt_studio]
# ...baris command, args, dan env yang sudah ada...
tool_timeout_sec = 360
```

Di **Linux**, tambahkan juga baris ini di tabel yang sama. Codex tidak meneruskan variabel tampilan ke server MCP, sehingga dialog konfirmasi dan pemilihan frame tidak bisa dibuka:

```toml
env_vars = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR"]
```

**Antigravity**, di `~/.gemini/config/mcp_config.json`, tambahkan `timeoutSeconds` pada entri yang baru dibuat (bawaannya 180 detik):

```json
{
  "mcpServers": {
    "prompt_studio": {
      "command": "...",
      "args": ["..."],
      "env": { "ELECTRON_RUN_AS_NODE": "1" },
      "timeoutSeconds": 360
    }
  }
}
```

Claude Code dan OpenCode tidak perlu diubah, batas bawaannya sudah panjang.

### Agent lain (belum diuji)

Server ini memakai transport `stdio` standar. Sebagian besar klien MCP menerima konfigurasi berbentuk seperti ini, dengan path lengkap dari langkah 1:

```json
{
  "mcpServers": {
    "prompt_studio": {
      "command": "<isi EXE>",
      "args": ["<isi ENTRY>"],
      "env": { "ELECTRON_RUN_AS_NODE": "1" }
    }
  }
}
```

## Cek hasil pemasangan

1. Mulai sesi agent baru.
2. Lihat daftar server: `codex mcp list`, `claude mcp list`, atau `agy mcp list`. Pada OpenCode 2.5.1, `opencode mcp list` bisa menampilkan "No MCP servers configured" walau server sudah terpasang dan berjalan, jadi langsung lanjut ke nomor 3.
3. Minta agent: **"Panggil `get_backend_status` dari prompt_studio."**

Jawaban yang benar berisi `"state": "ready"` beserta versi aplikasi. Jendela desktop tidak perlu terbuka; MCP menyalakan backend sendiri.

## Contoh pemakaian

Sebutkan file dengan path lengkap di komputer Anda.

- "Pakai Prompt Studio: analisis `/path/foto.jpg` di menu Karakter dengan runner Codex, lalu tampilkan prompt Base dan Sheet."
- "Composer preset Ganti Outfit: identitas dari `/path/model.jpg`, outfit dari `/path/baju.jpg`."
- "Impor video dari URL ini, potong 15 detik mulai 0:05, lalu buat prompt Motion dengan foto `/path/karakter.jpg`."
- "Ekspor video referensi job Motion terakhir tanpa suara ke `/path/gerakan.mp4`."
- "Reverse `/path/poster.png`, lalu ganti subjeknya menjadi kucing oranye."
- "Ubah rasio Base job terakhir menjadi 4:5, lalu generate gambarnya."

Riwayat, Galeri, dan Karakter Tersimpan sama dengan yang ada di aplikasi desktop. Anda bisa mulai dari agent dan melanjutkan di aplikasi, atau sebaliknya.

## Daftar tool

| Kelompok | Tool |
|---|---|
| Job inti | `upload_media`, `start_job`, `get_job`, `cancel_job` |
| Riwayat dan Arsip | `list_jobs`, `rename_job`, `archive_jobs`, `duplicate_job`, `delete_archived_jobs`, `empty_archive` |
| Penyuntingan hasil | `get_job_analysis`, `edit_panel_text`, `update_job_analysis`, `regenerate_job_slot`, `preview_composer_analysis`, `regenerate_composer_draft`, `get_reverse_content`, `set_reverse_content` |
| Galeri dan Sampah | `list_gallery`, `get_media_item`, `preview_media`, `export_media`, `set_media_groups`, `trash_media`, `delete_trash_items`, `empty_trash` |
| Karakter Tersimpan | `list_saved_characters`, `get_saved_character`, `save_character`, `rename_saved_character`, `delete_saved_character` |
| Generate gambar | `get_imagegen_status`, `test_imagegen`, `generate_image`, `get_generation`, `cancel_generation`, `set_imagegen_enabled`, `set_imagegen_account` |
| Impor URL dan video | `start_url_import`, `get_url_import_progress`, `get_url_import_thumbnail`, `download_url_import_item`, `finish_url_import`, `cancel_url_import`, `inspect_local_video`, `select_local_video`, `update_ytdlp`, `remove_ytdlp` |
| Pengaturan | `get_settings`, `list_runners`, `test_runner_vision`, `set_runner_path`, `reset_runner_path`, `create_api_connection`, `update_api_connection`, `delete_api_connection` |
| Desktop dan pembaruan | `get_backend_status`, `get_desktop_info`, `open_media`, `open_log_folder`, `get_update_status`, `check_for_updates`, `install_update`, `set_update_prerelease` |

### Tindakan yang meminta konfirmasi Anda

Tool berikut menampilkan dialog di komputer Anda dan baru berjalan setelah Anda setujui, juga saat jendela utama tertutup:

- Memakai kuota gambar: `generate_image`, `test_imagegen`.
- Menghapus permanen: `delete_saved_character`, `delete_archived_jobs`, `empty_archive`, `delete_trash_items`, `empty_trash`, `delete_api_connection`.
- Mengubah pengaturan: `set_runner_path`, `reset_runner_path`, `create_api_connection`, `update_api_connection`, `set_imagegen_enabled`, `set_imagegen_account`, `set_update_prerelease`.
- Mengubah program terpasang: `update_ytdlp`, `remove_ytdlp`, `install_update`.

Unduhan yt-dlp yang pertama, saat impor URL, juga meminta persetujuan.

API key tidak pernah lewat agent. Key diisi di dialog lokal aplikasi, dan tool hanya menampilkan versi tersamar.

## Bila bermasalah

| Gejala | Penyebab dan tindakan |
|---|---|
| Tool tidak muncul | Mulai sesi agent baru setelah mendaftar. |
| Jendela aplikasi terbuka, MCP gagal tersambung | `ELECTRON_RUN_AS_NODE=1` belum terpasang di `env`. |
| Server gagal dijalankan | Path `EXE` atau `ENTRY` salah, atau aplikasi dipindahkan. Daftarkan ulang. |
| Panggilan habis waktu saat menunggu dialog | Jalankan [langkah 3](#3-naikkan-batas-waktu-codex-dan-antigravity). |
| Linux: dialog tidak muncul, atau pemilihan frame/potongan video gagal | Server MCP tidak menerima `DISPLAY`. Di Codex, tambahkan `env_vars` pada [langkah 3](#3-naikkan-batas-waktu-codex-dan-antigravity), lalu mulai sesi baru. |
| "Dialog Prompt Studio lain sedang terbuka" | Selesaikan dialog itu, lalu ulangi. |
| Gagal setelah aplikasi diperbarui | Mulai sesi agent baru. Desktop dan MCP harus dari versi dan instalasi yang sama. Bila pembaruan dibatalkan atau gagal, buka aplikasi desktop sekali lebih dulu. |

Untuk melepas MCP: `codex mcp remove prompt_studio`, `claude mcp remove -s user prompt_studio`, atau `agy mcp remove prompt_studio`. OpenCode: hapus entri `prompt_studio` dari `~/.config/opencode/opencode.json`.

## Linux AppImage

AppImage me-mount isinya ke `/tmp/.mount_*`, dan path itu berubah setiap kali aplikasi dibuka, jadi jangan dipakai untuk mendaftarkan MCP. Pakai paket `.deb`, atau ekstrak AppImage ke folder tetap:

```sh
./Character-Prompt-Studio-<versi>-linux-x64.AppImage --appimage-extract
EXE="$PWD/squashfs-root/prompt-studio"
ENTRY="$PWD/squashfs-root/resources/app.asar/dist-desktop/mcp.mjs"
```

Ekstrak ulang setiap ganti versi. Dialog kredensial dan pemilihan frame membutuhkan sandbox Chromium yang bisa berjalan di sistem; bila diblokir, pakai `.deb`.

## Untuk pengembang

Menjalankan MCP dari source repo (Node.js 24 atau lebih baru):

```sh
pnpm install
pnpm desktop:build
```

Daftarkan `node` langsung ke hasil build, dengan nama terpisah dari instalasi biasa. `ELECTRON_RUN_AS_NODE` tidak diperlukan. `PROMPT_STUDIO_DATA_DIR` memisahkan data uji dari `~/.prompt-studio`.

```sh
codex mcp add prompt_studio_dev --env PROMPT_STUDIO_DATA_DIR=/tmp/prompt-studio-dev -- node "$PWD/dist-desktop/mcp.mjs"
```

Smoke test untuk build dev dan paket macOS terpasang:

```sh
node scripts/smoke-mcp.mjs
node scripts/smoke-mcp.mjs --app "/Applications/Character Prompt Studio.app"
```

`--confirm-admin` menguji penolakan dan persetujuan dialog admin. Skrip memakai folder data sementara dan hanya mengubah pengaturan Generate. Di Windows dan Linux, beri `--exe` dan `--resources-dir`; `--desktop-tools` menguji jembatan desktop dan pemilihan video. Bila binary Codex tidak ada di `PATH`, beri lokasinya lewat `--codex`.

Rancangan dan batas keamanan: [Rencana MCP](MCP-PLAN.md) dan [Keputusan](DECISIONS.md) (D10, D14, D18, D22, D24, D25, D26).
