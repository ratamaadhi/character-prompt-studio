# Spike: agent yang dipasang app dan multi-akun

Status: **lolos di macOS arm64** (2026-12-26). Linux (arm64, x64) dan Windows x64 lolos tanpa login; login di keduanya belum diuji.

## Keputusan pemilik (2026-12-26)

- Agent sistem tetap default. Setup agent oleh app hanya ditawarkan bila agent belum terpasang.
- Codex dan Antigravity dirilis bersamaan.

## Unduhan resmi

| | Codex 0.180.0 | Antigravity 1.6.4 |
|---|---|---|
| Sumber | GitHub Releases `openai/codex` | Manifest yang dipakai `install.sh` resmi |
| Unduhan `.tar.gz` | 116 MB | 109 MB |
| Terpasang | 289 MB | 301 MB |
| Checksum | SHA-256 cocok | SHA-512 cocok |
| Tanda tangan kode macOS | valid, tim `2DC432GLL2` | valid, tim `EQHXZ8M8AV` |

Keduanya berisi satu file program. Codex juga menyediakan `.zst` 83 MB.

## Isolasi akun

- Codex dengan `CODEX_HOME` kosong: `Not logged in`.
- Antigravity dengan `HOME` kosong dan `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=true`: `session/new` menjawab `Authentication required` (-32000).
- `agy acp --gemini-dir <folder>` dengan token file: `Authentication required`, jadi `HOME` tidak perlu diganti.
- `agy acp --gemini-dir <folder>` **tanpa** token file: sesi terbuka memakai login sistem. Folder saja tidak memisahkan akun; `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=true` wajib. App harus menguji isolasi ini setiap memasang versi baru.
- Login sistem untuk Codex dan Antigravity tetap utuh setelah semua uji.
- `AGY_CLI_DISABLE_AUTO_UPDATE=true` adalah opsi resmi untuk mematikan update otomatis. `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` tidak ditemukan di dokumentasi yang dicek.

## Login dari app

`initialize` di `agy acp` mengembalikan `authMethods`: `oauth-personal`, `gemini-api-key`, dan `agent-platform`. Dokumentasi ACP Google menyebut client boleh meminta login langsung dengan metode ini, jadi app tidak perlu terminal dan tidak menyentuh token.

## Hasil dengan login

Memakai binary unduhan dan adapter app yang ada, tanpa mengubah kode `src/`. Tes job Antigravity memisahkan akun lewat `HOME`; login lewat `--gemini-dir`.

| Uji | Antigravity | Codex |
|---|---|---|
| Login dua akun berbeda | lolos, 16-19 detik lewat ACP `oauth-personal` | lolos lewat `codex login` (Plus dan Free) |
| Tes vision bersamaan | lolos, 4,9 dan 5,5 detik | lolos, 8,5 dan 9,9 detik |
| Generate gambar | - | lolos dengan akun Plus, 21,3 detik, 1536x1024 |
| Logout satu akun | akun lain dan login sistem utuh | akun lain dan login sistem utuh |

- Token Antigravity: `<gemini-dir>/antigravity-cli/antigravity-oauth-token`, izin 0600, hilang setelah logout.
- Token Codex: `$CODEX_HOME/auth.json`, izin 0600, dengan `cli_auth_credentials_store = "file"`; hilang setelah logout.
- Model Antigravity di kedua akun tes: Gemini Helium dan Gemini 4 Hydrogen. Paket Google kedua akun tidak diperiksa.
- `codex login` memakai port lokal 1455, jadi app menjalankan satu login pada satu waktu.
- **Celah:** `imagegenAvailability` menjawab `ready` untuk akun ChatGPT Free, padahal PRD mensyaratkan paket berbayar. Generate dengan akun Free tidak dicoba.

## Belum diuji

- Windows dengan login (Credential Manager). Uji tanpa login lolos di CI (`windows-2022`); unduhan Antigravity di sana `.exe` 320 MB tanpa kompresi.
- Linux dengan login dan secret-service. Uji tanpa login lolos di Docker (arm64) dan CI (`ubuntu-22.04`, x64) lewat `node spike/agent-accounts.mjs`.
- Pesan error saat kuota habis.
- Logout akun Codex yang sama dengan akun di sistem: apakah login sistem ikut dicabut.
- Token kedaluwarsa dan refresh setelah beberapa hari.
