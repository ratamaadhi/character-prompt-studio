# Rencana auto-update — Character Prompt Studio

Status: disetujui pemilik 2026-12-10, dicatat sebagai **D18** di [DECISIONS.md](DECISIONS.md). Tahap 0 (prototipe) selesai 2026-12-11; hasilnya di bawah. Menggeser bagian auto-update dari tahap 7 [DESKTOP-PLAN.md](DESKTOP-PLAN.md): auto-update tidak lagi menunggu tanda tangan Apple.

## Tujuan

App desktop memberi tahu ada versi baru, mengunduhnya di latar belakang, lalu memasangnya dengan satu tombol "Mulai ulang & perbarui". Ini berlaku di macOS, Windows, dan Linux AppImage, dan tetap jalan selama installer belum ditandatangani Apple/Microsoft. Pembaruan hanya dipasang kalau manifest rilisnya ditandatangani kunci milik pemilik.

## Keputusan

Teks final ada di **D18** [DECISIONS.md](DECISIONS.md). Usulan awalnya disesuaikan dengan hasil tahap 0: syarat tanda tangan ad-hoc macOS, `codesign --verify` sebagai pengecekan, ingatan versi gagal, dan mode manual untuk pengguna non-admin.

## Arsitektur

```
Electron main
 └─ desktop/updater/
     ├─ check      GitHub API (tanpa token, repo public) → rilis terbaru ≥ versi app, termasuk pra-rilis bila diizinkan
     ├─ manifest   unduh update-manifest.json + .sig → verifikasi Ed25519 dengan kunci publik bawaan
     ├─ download   macOS: .zip per arsitektur → cek ukuran + SHA-256 manifest
     │             Windows/AppImage: electron-updater mengunduh → SHA-256 dicocokkan lagi dengan manifest bertanda tangan
     ├─ stage      macOS: ditto -x -k ke folder sementara di volume yang sama dengan app, cek bundle ID/versi/arsitektur, hapus karantina
     └─ install    macOS: skrip pembantu menunggu app tertutup → tukar bundle (cadangan + rollback) → buka ulang
                   Windows/AppImage: autoUpdater.quitAndInstall()
 └─ IPC → preload → UI (Pengaturan › Pembaruan, banner "Versi X siap dipasang")
```

Kode updater ada di `desktop/`, bukan `src/core`, karena memakai API Electron. Logika murni (bandingkan versi, verifikasi manifest, deteksi lokasi app) dipisah supaya bisa diuji tanpa Electron.

## Keamanan

- **Rantai kepercayaan:** kunci publik di app → tanda tangan `update-manifest.json` → SHA-256 tiap file. Mengganti installer di GitHub tanpa kunci privat tidak berhasil, karena app menolak SHA-256 yang tidak tercantum di manifest bertanda tangan.
- **Kunci privat:** dibuat di Mac pemilik dan disimpan di Keychain (`security add-generic-password`). Pemilik menyimpan satu salinan cadangan di password manager. Kunci tidak pernah masuk repo, CI, atau chat.
- **Kunci hilang:** app yang terpasang tidak bisa lagi menerima pembaruan, dan pengguna harus memasang ulang manual. Karena itu app menyimpan **daftar** kunci publik tepercaya. Rotasi kunci dilakukan lewat satu rilis yang ditandatangani kunci lama dan menambahkan kunci baru.
- **Tanpa downgrade:** app hanya memasang versi yang lebih tinggi dari versi yang berjalan, dan manifest mencantumkan versinya sendiri.
- **Batas yang diterima:** tanpa notarisasi, pemasangan **pertama** di macOS tetap butuh *Open Anyway*. Updater hanya menghilangkan langkah itu untuk pembaruan berikutnya (asumsi A1, dibuktikan di tahap 0).

## Alur rilis (setelah selesai)

1. PR naik versi `package.json` → jalankan `pnpm typecheck` dan `pnpm test` secara lokal → merge.
2. Push tag `vX.Y.Z` → CI membangun, menguji, smoke test, lalu membuat draft rilis. Draft hanya dibuat bila semua smoke lolos. Satu pengecualian: smoke macOS arm64 boleh terlewat kalau GitHub tidak memberinya runner (dibatalkan sebelum langkah pertama, sering terjadi karena kapasitas). Draft tetap dibuat dengan peringatan, dan installer itu diuji manual. Smoke yang sempat berjalan lalu gagal selalu memblokir (`.github/smoke-results.sh`). Isinya installer, `.zip` macOS, berkas `latest*.yml` untuk electron-updater, dan `update-manifest.json` **tanpa** `.sig`.
3. Di Mac pemilik: `pnpm release:sign vX.Y.Z`. Skrip ini:
   - membaca manifest dari draft;
   - mencocokkan ukuran dan SHA-256 tiap file dengan digest yang dilaporkan GitHub untuk aset rilis, jadi tidak perlu mengunduh installer; aset tanpa digest diunduh dan di-hash;
   - menandatangani byte manifest apa adanya dengan kunci dari Keychain, lalu memverifikasinya dengan kunci publik bawaan;
   - mengunggah `update-manifest.json.sig` ke draft.
4. Pemilik menekan Publish. Draft tanpa `.sig` aman kalau terpublikasi tidak sengaja: app hanya akan menolak pembaruannya.

## Tahapan

### Tahap 0 — Prototipe macOS (±0,5 hari, cabang buang, tidak di-merge)
Tujuannya membuktikan tiga asumsi sebelum menulis kode sungguhan:
- **A1.** File yang diunduh lewat Node di dalam app tidak mendapat atribut karantina. Kalaupun ada dan sudah dihapus, app hasil tukar terbuka tanpa *Open Anyway*.
- **A2.** Bundle yang sedang berjalan bisa ditukar oleh skrip pembantu setelah app keluar, lalu dibuka ulang dengan bersih. Pengecekan juga mencakup symlink framework Electron yang harus utuh setelah `zip` → `ditto -x -k`, dan tanda tangan ad-hoc arm64 yang tetap sah.
- **A3.** `~/.prompt-studio`, log, dan posisi jendela tetap utuh setelah pembaruan.

Caranya:
1. Bangun lokal versi `0.1.0` dan `0.1.1`, dengan target `zip` ditambahkan.
2. Pasang `0.1.0` di `/Applications`.
3. Jalankan updater kasar yang mengambil zip `0.1.1` dari server lokal.

Prototipe ini juga mencatat apakah `electron-builder --publish never` tetap menghasilkan `latest-mac.yml`.

**Hasil (2026-12-11, macOS 27 arm64, cabang `auto-update-prototype`, tidak di-merge):**
- **A1 terbukti.** Zip yang diunduh lewat `fetch` di proses utama hanya mendapat `com.apple.provenance`, tanpa `com.apple.quarantine`. App 0.1.0 dipasang dari dmg yang dikarantina (seperti unduhan Safari), dibuka lewat *Open Anyway*, lalu diperbarui ke 0.1.1; versi baru terbuka tanpa dialog Gatekeeper.
- **A2 terbukti.** Di `/Applications`, dari unduhan sampai 0.1.1 terbuka butuh ±5 detik. Symlink framework utuh setelah `ditto -x -k`, `codesign --verify --deep --strict` lolos sebelum dan sesudah penukaran, dan folder staging terhapus. Rollback diuji dengan zip tanpa executable: bundle lama kembali dan dibuka ulang.
- **A3 terbukti.** Isi `~/.prompt-studio` (262 file) dan `window-state.json` sama persis sebelum dan sesudah pembaruan.
- **Temuan: rilis v0.1.0 "damaged" di Apple Silicon.** Dengan `mac.identity: null` hanya binary arm64 yang bertanda tangan linker, dan tanda tangan itu mengklaim resource tersegel. Salinan yang dikarantina ditolak sebagai "damaged and can't be opened" tanpa *Open Anyway*. Perbaikan: tanda tangan ad-hoc utuh (`identity: "-"`, `hardenedRuntime: false`) plus cek `codesign --verify` di CI (PR #10). Setelah itu Gatekeeper menampilkan "Not Opened / could not verify" dengan *Open Anyway*, dan `codesign --verify` bisa dipakai updater sebagai pengecekan.
- **Temuan lain:** `electron-builder --publish never` tanpa konfigurasi `publish` tidak membuat `latest-mac.yml` (tahap 3 menambahkannya). Setelah rollback, app akan mencoba versi yang sama lagi di start berikutnya, jadi updater harus mengingat versi yang gagal. `/Applications` hanya bisa ditulis akun admin (`root:admin 775`); pengguna non-admin mendapat mode manual.

### Tahap 1 — Keputusan (±0,5 jam) — selesai 2026-12-11
- Catat D18 di `DECISIONS.md`. Sesuaikan isinya kalau prototipe mengubah sesuatu.
- Ubah tahap 7 di `DESKTOP-PLAN.md`: auto-update pindah ke sini, tinggal signing.

### Tahap 2 — Kunci (±0,5 jam, di Mac pemilik)
- `pnpm release:keygen` membuat pasangan kunci Ed25519 dengan `node:crypto` tanpa dependensi tambahan. Kunci privat (PKCS#8, base64) masuk Keychain lewat `security -i`, jadi tidak muncul di daftar proses, dengan service `dev.tama.characterpromptstudio.update-signing` dan akun = id kunci. Kunci publik (SPKI, base64) ditambahkan ke `desktop/updater/trusted-keys.json` dan di-commit. Skrip menolak membuat kunci kedua kecuali dengan `--rotate`.
- `desktop/updater/keys.ts` memuat daftar kunci tepercaya dan `verifyDetached()`. Modul ini Node murni, dipakai bersama oleh app dan skrip rilis.
- Pemilik mencadangkan kunci privat ke password manager.

### Tahap 3 — Build dan workflow (±0,5 hari) — selesai
- `electron-builder.yml`:
  - macOS: target `dmg` + `zip`.
  - `publish: github` supaya `app-update.yml` tertanam untuk electron-updater dan `latest*.yml` ditulis. Terbukti tetap ditulis dengan `--publish never`, karena unggahan dilakukan job rilis.
- `desktop/updater/manifest.ts`: format manifest (`schema`, `app`, `version`, dan per file nama, platform, arch, jenis, ukuran, SHA-256 hex). SHA-256 menjadi satu-satunya hash yang dipercaya: itu digest yang dilaporkan GitHub per aset, jadi yang dicek saat penandatanganan sama persis dengan yang dicek app, validasi, dan pencocokan dengan aset rilis. Empat file wajib ada: zip macOS arm64 dan x64, NSIS, dan AppImage.
- `scripts/update-manifest.ts` membuat `update-manifest.json` dari `installers/`.
- `desktop.yml`:
  - artefak build ikut membawa `.zip`, `latest.yml`, `latest-linux.yml`, dan `.exe.blockmap`. `latest-mac.yml` tidak dibawa, karena macOS memakai updater sendiri dan runner arm64 serta x64 masing-masing menulis versinya sendiri;
  - job rilis menulis manifest lalu mengunggahnya bersama semua file;
  - template catatan rilis tetap mencantumkan installer saja.
- `scripts/release-sign.ts` (`pnpm release:sign vX.Y.Z`): lihat alur rilis di atas. Skrip menolak rilis yang sudah dipublikasikan (kecuali `--allow-published`), menolak menimpa `.sig` yang sudah ada (kecuali `--resign`), menolak aset rilis yang tidak tercantum di manifest (hanya installer tercantum, `latest.yml`, `latest-linux.yml`, blockmap NSIS, manifest, dan `.sig` yang boleh ada), dan membaca ulang rilis sebelum serta sesudah unggah supaya perubahan di tengah jalan ketahuan.

### Tahap 4 — Updater di app (±1,5 hari) — selesai
Semua di `desktop/updater/`, dengan test untuk tiap modul:
- **Modul murni:**
  - `version.ts`: perbandingan semver, termasuk pra-rilis;
  - `release-feed.ts`: membaca daftar rilis GitHub dan memilih versi tertinggi yang lebih baru, yang punya manifest dan `.sig`, dan bukan versi yang pernah gagal;
  - `verify-release.ts`: memeriksa tanda tangan, isi manifest, versi rilis, mencegah downgrade, memilih file untuk platform/arch/jenis, dan mencocokkan ukuran aset;
  - `install-location.ts`: mendeteksi app yang dijalankan dari dmg, kena App Translocation, atau berada di folder yang tidak bisa ditulis, serta AppImage vs `.deb`;
  - `settings.ts`: menyimpan `updater.json` berisi pilihan pra-rilis, versi gagal, dan pemasangan yang tertunda.
- **macOS** (`mac-install.ts`, `mac-swap.ts`):
  - mengunduh zip dengan batas ukuran, lalu mencocokkan SHA-256-nya;
  - mengekstrak dengan `ditto` ke `.cps-update-*` di sebelah bundle;
  - mengecek bundle ID, versi, dan `codesign --verify`, lalu menghapus karantina;
  - skrip pembantu (path dikirim sebagai argumen) menunggu PID app keluar, menukar bundle, mengecek ulang, rollback bila gagal, membuka ulang app, dan membersihkan;
  - hasilnya (`installed`, `rolled-back`, `skipped`, `restore-failed`) ditulis ke `updater-result.json` di folder data;
  - bila memulihkan app lama pun gagal, folder staging berisi `previous.app` disimpan dengan penanda `KEEP` dan app tidak dibuka ulang.
  - Skrip ini diuji sungguhan di macOS dengan bundle palsu.
- **Windows/AppImage** (`native.ts`): `electron-updater` 6.8.12 tanpa unduh otomatis, tanpa unduhan diferensial, dan tanpa memasang saat app ditutup.
  - Feed-nya dikunci ke rilis yang sudah diverifikasi (provider `generic` ke `releases/download/vX.Y.Z`), jadi tidak bisa memilih rilis lain.
  - Versi yang ditawarkan feed harus sama dengan versi bertanda tangan.
  - SHA-256 file hasil unduhan dicocokkan dengan manifest setelah unduh, lalu sekali lagi tepat sebelum `quitAndInstall`.
  - AppImage hanya diperbarui otomatis bila foldernya bisa ditulis; selain itu `manual`.
- **`.deb` dan lokasi yang tidak bisa diperbarui:** status `manual` berisi alasannya dan, bila domain sudah ada, tautan ke situs produk (D30).
- **`controller.ts`:**
  - cek pertama 30 detik setelah app dibuka, lalu tiap 24 jam;
  - pemanggilan cek yang bersamaan digabung jadi satu; klik pasang kedua saat pemasangan berjalan diabaikan;
  - bila skrip pembantu gagal dijalankan, pemasangan tertunda dihapus dan status menjadi `error`;
  - status `unsupported` di mode dev;
  - saat start, pemasangan tertunda diselesaikan:
    - versinya berjalan = sukses;
    - skrip pembantu melaporkan rollback = versi dicatat gagal dan dilewati;
    - selain itu (pemasangan tidak pernah terjadi) versi itu ditawarkan lagi;
  - folder staging sisa dibersihkan, kecuali yang berumur kurang dari 1 jam atau bertanda `KEEP`;
  - kegagalan dicatat di log tanpa dialog.
- **IPC** (`ipc.ts`, `preload.ts`): `getUpdateState`, `checkForUpdates`, `installUpdate`, `setAllowPrerelease`, `onUpdateState`. Semua handler memeriksa asal halaman.
- **Diuji di app terpaket** (macOS arm64): 30 detik setelah start, app memanggil API GitHub dan mencatat `updater: no signed release newer than 0.1.1`.

### Tahap 5 — UI (±0,5 hari) — selesai
- **Pengaturan › "Pembaruan"** (`src/components/settings/updates-section.tsx`):
  - versi saat ini dan status (`describeUpdate` di `src/lib/update-status.ts`, dengan test), termasuk waktu cek terakhir dan persen unduhan;
  - "Cek pembaruan", nonaktif selama cek/unduh berjalan atau saat pembaruan sudah siap;
  - pilihan "Ikut pembaruan pra-rilis", aktif secara bawaan selama 0.x;
  - tombol "Mulai ulang & perbarui ke X" saat siap, atau "Unduh versi X" saat manual;
  - tautan catatan rilis (versi yang ditawarkan, atau halaman semua rilis).
- **Banner** di bawah header (`src/components/update-banner.tsx`): "Versi X siap dipasang · Mulai ulang & perbarui", atau "Versi X tersedia · Unduh" beserta alasannya. Bisa ditutup untuk versi itu sampai app dimulai ulang.
- Status dibaca lewat `useUpdateState` (`getUpdateState` + `onUpdateState`). Di mode web (`pnpm dev`) tidak ada bridge, jadi bagian ini dan banner tidak tampil.

### Tahap 6 — Uji ujung ke ujung (±0,5 hari)
- Rilis `0.2.0`, yang pertama membawa updater. Pengguna 0.1.0 harus memasangnya manual sekali.
- Rilis `0.2.1`, lalu pastikan di keempat platform:
  - pemberitahuan muncul;
  - unduhan otomatis;
  - "Mulai ulang & perbarui" menghasilkan versi 0.2.1 dengan data utuh.
- Uji negatif, dengan manifest tanpa `.sig`, `.sig` dari kunci lain, dan zip yang diubah. Ketiganya harus ditolak dengan pesan yang jelas.

Perkiraan total: ±4–5 hari kerja. Tahap 0 menentukan apakah rencana macOS bertahan.

## Pertanyaan terbuka

- Kalau nanti Apple Developer ID dibeli, updater macOS bisa diganti `electron-updater` biasa. Manifest bertanda tangan tetap dipakai sebagai lapisan kedua.
