# Spike: agent yang dipasang app dan multi-akun

Status: **lolos di macOS arm64** (2026-12-26). Windows x64 dan Linux x64 lolos termasuk login Antigravity. Linux arm64 lolos tanpa login.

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
- **Celah, sudah ditutup di langkah 6:** `imagegenAvailability` menjawab `ready` untuk akun ChatGPT Free, padahal PRD mensyaratkan paket berbayar. Generate dengan akun Free tidak dicoba.

## Windows dengan login

`node spike/agent-accounts.mjs --login` di PC Windows x64 yang `agy`-nya sudah login ke akun lain (2026-12-26): semua lolos.

- Login lewat ACP berhasil, dan token tersimpan di folder akun.
- Folder akun kosong tetap `Authentication required`, walau sistem dan akun tes sudah login. Credential Manager tidak ikut terbaca.
- Login sistem tidak berubah. Skrip tidak memeriksa apakah akun yang dipilih memang berbeda dari akun sistem.
- Unduhan Antigravity untuk Windows adalah `.exe` 320 MB tanpa kompresi, jadi ukuran dan progres perlu ditampilkan.
- Codex memperingatkan bila `CODEX_HOME` berada di folder sementara sistem; folder data app tidak terkena.

## Codex di Windows dengan dua akun

Installer, akun, dan adapter app dijalankan lewat SSH di PC Windows 11 x64 yang Codex-nya sudah login (2026-12-26), dengan Codex 0.180.0: semua lolos.

- Login akun Free dan akun Plus berhasil; folder akun kosong tetap belum login.
- Dua job terstruktur dengan gambar berjalan bersamaan, satu di tiap akun, selesai dalam 4,6 dan 5,4 detik.
- `imagegenAvailability` menjawab `free-plan` untuk akun Free dan `ready` untuk akun Plus.
- Login sistem tidak berubah, walau akun Plus yang dites sama dengan akun sistem. `codex logout` tidak dijalankan.

## Logout akun Codex yang sama dengan akun sistem

Diuji di macOS dengan Codex 0.180.0 dan akun Plus yang sama di folder akun dan di sistem (2026-12-26): login sistem tidak ikut keluar.

- Setelah `logoutAccount`, folder akun menjadi belum login.
- Login sistem tetap diterima server, langsung dan 15 detik kemudian, dan tokennya masih bisa diperbarui (`account/read` dengan `refreshToken: true`).

## Linux dengan login

Installer, akun, dan adapter app dijalankan di Ubuntu 26.04 x64 tanpa layar, dengan Antigravity 1.6.4 (2026-12-26): semua lolos.

- Login lewat ACP berhasil. Token tersimpan di folder akun dengan izin 0600 dan hilang setelah logout.
- Folder akun kosong tetap `Authentication required`, juga saat `HOME` berisi login yang masih berlaku.
- Job terstruktur dengan gambar selesai dalam 5,7 detik dengan `gemini-4-hydrogen-low`.
- `agy` membuka halaman login lewat `xdg-open` di komputer tempat ia berjalan, dan balasan Google masuk ke port lokal acak di komputer itu. Login harus dilakukan di browser komputer yang sama; di sini portnya diteruskan lewat SSH.
- Dalam sesi SSH (`SSH_CONNECTION` dan sejenisnya terisi) `agy` menolak login lewat browser. Tes ini menghapus variabel itu.

## Belum diuji

- Dua akun Antigravity bersamaan di Windows.
- Linux dengan desktop dan secret-service (keyring). Uji tanpa login lolos di Docker (arm64) dan CI (`ubuntu-22.04`, x64) lewat `node spike/agent-accounts.mjs`.
- Pesan error saat kuota habis.
- Token kedaluwarsa dan refresh setelah beberapa hari.
