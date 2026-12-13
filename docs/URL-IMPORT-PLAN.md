# Rencana Impor dari URL

Status: keputusan disetujui pemilik 2026-12-13 (sesi grilling + spike), dicatat sebagai **D23** di [DECISIONS.md](DECISIONS.md) dan bagian [Impor dari URL di PRD](PRD.md#impor-dari-url). PR 1 selesai di branch `feat/url-import`; pemotongan direvisi pemilik 2026-12-13 menjadi WebCodecs di UI (lihat D23 dan spike putaran 5). Dikerjakan dalam empat PR berurutan. Bukti teknis: [spike/results/social-url.md](../spike/results/social-url.md).

## Keadaan sekarang

- `MediaTile` (`src/components/workspace/media-tile.tsx`) menerima file lewat pilih/jatuhkan/tempel (`pasteFallback` untuk gambar), atau dari picker Galeri. Slot gambar hanya menerima `IMAGE_TYPES`, slot video hanya `VIDEO_TYPES`.
- Semua unggahan masuk `Service.ingest` (`src/server/service.server.ts`): jenis dari MIME browser, dedupe SHA-256, folder `<dataDir>/media/<id>/`. Video lebih dari 15 detik ditolak di sana dan di `extractFrameGrid` (`src/core/media/frames.ts`).
- `Upload.origin` sudah ada untuk hasil generate (`{ kind: "generated", jobId, panelIndex }`).
- Biner ffmpeg/ffprobe dicari lewat `resolveBinary` (`PROMPT_STUDIO_FFMPEG_DIR` lalu `PATH`). Build bawaan desktop (`scripts/ffmpeg-build-common.sh`) LGPL: encoder hanya `mjpeg,png`, muxer hanya `image2,null`.
- Spike memakai yt-dlp `2026.12.12` dengan ffmpeg Homebrew di `PATH`. Unduhan IG versi bawaan menggabungkan video dan audio, dan itu butuh ffmpeg yang punya muxer MP4.

## PR 1 — core: yt-dlp dan impor

Tidak ada UI di PR ini. Semua di `src/core/media/`, TypeScript murni.

1. **Build ffmpeg**: tambah `--enable-muxer=mp4,mov` dan `--enable-demuxer=mov` (sudah ada) di `ffmpeg-build-common.sh`. Tanpa encoder baru, tetap `--disable-gpl`. Perbarui `generate-licenses` bila daftar komponen berubah.
2. **`ytdlp-binary.ts`** (pengelola biner):
   - Nama aset per platform: `yt-dlp_macos` (universal), `yt-dlp.exe`, `yt-dlp_arm64.exe`, `yt-dlp_linux`, `yt-dlp_linux_aarch64`. Platform lain mengembalikan `unsupported`.
   - `install({ dir, fetch, signal })`: ambil rilis terbaru dari GitHub API → unduh `SHA2-256SUMS`, `SHA2-256SUMS.sig`, dan aset ke file sementara → verifikasi tanda tangan GPG dengan kunci publik yt-dlp yang disematkan (`ytdlp-public-key.ts`, disalin dari repo resmi yt-dlp, dengan sidik jari tercatat di komentar) → cocokkan SHA-256 aset → `chmod 755`, pindah atomik ke `<dataDir>/bin/`, tulis `yt-dlp.json` (`version`, `checkedAt`). Gagal verifikasi → hapus file sementara, lempar `MediaError("ytdlp-unverified")`.
   - Verifikasi GPG memakai pustaka OpenPGP JS murni (kandidat: `openpgp`, LGPL-3.0, dipakai tanpa modifikasi). Pustaka dan algoritma kunci yt-dlp dipastikan di awal PR. Bila kunci ternyata tidak didukung, berhenti dan tanya pemilik.
   - `status()`: terpasang, versi, path, dan apakah yt-dlp sistem dipakai (mode web).
   - `maybeUpdate()`: lewati bila `checkedAt` < 24 jam. Kalau tidak, bandingkan tag terbaru lalu `install` bila lebih baru. `updateIfNewer()` (tanpa batas 24 jam, hanya memasang bila tag lebih baru) untuk tombol Perbarui dan untuk coba ulang setelah ekstraksi gagal.
   - Resolusi biner: desktop memakai `<dataDir>/bin`. Mode web memakai yt-dlp di `PATH` bila ada, kalau tidak `<dataDir>/bin`. Pemilihnya satu fungsi kecil, sejalan dengan `resolveBinary`.
3. **`url-import.ts`**:
   - `inspectUrl(url, { signal })`: `--dump-json --ignore-no-formats-error --no-warnings` dengan timeout. Hasilnya `{ items: ImportItem[] }`, berisi `index` (`playlist_index` atau 1), `id`, `kind: "video" | "image"`, `durationSeconds?`, `filesizeBytes?`, dan `thumbnailUrl` (thumbnail terbesar). Item tanpa format video menjadi `image`.
   - Batas dicek di sini: durasi > 600 dtk atau ukuran > 300 MB → `MediaError("import-too-large")` sebelum mengunduh.
   - `downloadItem(url, item, dir, { signal, onProgress })`:
     - Video: `--playlist-items N -f "bv*" -S "vcodec:h264,res,ext:mp4:m4a" --ffmpeg-location <dir ffmpeg> --newline --progress-template` untuk persen. `bv*` mengambil satu file berisi video (boleh dengan audio), jadi tidak ada penggabungan. H.264 diutamakan lewat sort, bukan filter: TikTok menamainya `h264`, dan file H.264 Facebook/Instagram tidak mencantumkan codec. Ffmpeg bawaan tidak bisa men-decode AV1, yang dipakai Facebook untuk stream video-saja.
     - Gambar: `--playlist-items N --ignore-no-formats-error --skip-download --write-thumbnail`.
     - Timeout 2 menit. `signal` membunuh proses (pola runner, termasuk Windows).
   - `sniffMedia(path)`: jenis dari isi file (magic bytes PNG/JPEG/WebP/MP4/MOV), bukan ekstensi.
   - Pemetaan galat dari stderr ke kode `MediaError` dengan pesan Indonesia: `import-login-required`, `import-not-found`, `import-unsupported`, `import-no-media`, `import-too-large`, `import-network`, `import-failed` ("Gagal mengimpor. Unduh manual lalu unggah."). `detail` membawa stderr terpangkas.
   - Coba ulang: bila galat bukan login/not-found/too-large/jaringan dan yt-dlp bukan milik sistem, panggil `updateIfNewer()`. Ulangi sekali hanya bila versi baru terpasang. App tidak pernah memasang salinannya sendiri tanpa izin user, termasuk saat yt-dlp sistem gagal.
4. **Tes** (vitest):
   - yt-dlp palsu (skrip Node yang mengeluarkan JSON dan file contoh), mencakup: video, gambar tunggal, carousel campuran, batas ukuran/durasi, tiap pola galat, coba ulang setelah update, dan pembatalan.
   - Verifikasi biner: tanda tangan sah, tanda tangan dirusak, checksum tidak cocok, aset hilang. Kunci uji dibuat di fixture, terpisah dari kunci yt-dlp asli.
   - `sniffMedia` (termasuk JPEG bernama `.heic`).
5. **Smoke** `url-import.smoke.ts` (manual, butuh jaringan): URL publik dari spike, satu per jenis. Media hasilnya hanya di folder sementara dan tidak masuk repo. Jalankan dengan ffmpeg bawaan (`PROMPT_STUDIO_FFMPEG_DIR`) untuk membuktikan tidak ada ketergantungan pada ffmpeg sistem.

## PR 2 — server: sesi impor

Pemotongan dan pengambilan frame terjadi di UI (PR 3), jadi server hanya mengunduh dan menyimpan.

1. **`Upload.origin`** diperluas menjadi union: tambah `{ kind: "url"; url: string; startSeconds?: number; frameSeconds?: number }`. Tanpa nama akun atau caption.
2. **`Service.ingest`**: jenis ditentukan `sniffMedia` (MIME browser hanya petunjuk). Batas 15 detik tetap berlaku di sini, karena UI sudah memotong video panjang sebelum mengunggah. `uploadMedia` menerima `origin` opsional supaya klip dan frame hasil UI membawa URL sumbernya.
3. **Sesi impor** di `<dataDir>/tmp/import/<sessionId>/`, dilacak di map `AbortController` seperti `Service.running`. Server function:
   - `startUrlImport({ url, sessionId })` → `{ needsInstall: true }` atau `{ needsInstall: false, items }`. `sessionId` (UUID) dibuat UI supaya Batal sudah bisa dipakai saat postingan masih dibaca. Memanggil `maybeUpdate` (kegagalannya tidak memblokir impor), lalu `inspectUrl`. Tidak pernah memasang yt-dlp.
   - `importItemThumbnail({ sessionId, index })`: proksi thumbnail carousel, karena CDN IG menolak pemuatan langsung.
   - `downloadImportItem({ sessionId, index })` → progres lewat polling `importProgress({ sessionId })`, lalu `{ kind, mimeType, durationSeconds? }`.
   - Route `/api/import/<sessionId>/<index>` menyajikan file sementara ke UI, untuk pemilih potongan dan frame.
   - `finishImport({ sessionId, index })` untuk gambar dan video ≤ 15 dtk: langsung `ingest` dengan `origin`, lalu sesi dihapus. Hasil potongan dan frame dari UI masuk lewat `uploadMedia` biasa, lalu UI memanggil `cancelImport`.
   - `cancelImport({ sessionId })` membunuh proses dan menghapus folder.
   - Folder `tmp/import` sisa crash dibersihkan saat `Store` dibuka.
4. **Server function yt-dlp** untuk Pengaturan: `ytdlpStatus()`, `installYtdlp()`, `updateYtdlp()` (`updateIfNewer`), `removeYtdlp()`.
5. **Mode hosted**: semua fungsi di atas menolak dengan galat bila flag hosted aktif. Flag ini sudah direncanakan D12; bila belum ada, tambahkan satu konstanta server yang dibaca UI.
6. **Tes**: `service.test.ts`/`gallery.test.ts` untuk `origin` URL, deteksi jenis dari isi, dedupe hasil impor yang sama, pembersihan sesi saat batal, dan sesi sisa crash.

## PR 3 — UI: tile, pemilih item, pemilih potongan/frame

1. **CI dulu**: langkah `pnpm check:webcodecs` (`scripts/webcodecs-check/`) di workflow test berjalan di ubuntu, macOS, dan Windows. Bila encoder H.264 WebCodecs tidak tersedia di salah satunya, berhenti dan tanya pemilik sebelum membangun UI.
2. **`src/lib/media/clip.ts`** (lapisan UI, bukan `src/core`), memakai Mediabunny (MPL-2.0, tanpa modifikasi):
   - `cutClip(source: Blob, startSeconds)` → MP4 H.264 `Blob`: `Conversion` dengan `trim: { start, end: start + 15 }`, `video: { codec: "avc", forceTranscode: true, quality: QUALITY_HIGH }`, `audio: { discard: true }`, resolusi asli, `BlobSource` supaya file besar tidak dimuat utuh ke memori. Progres dari `conversion.onProgress`.
   - `grabFrame(source: Blob, seconds)` → JPEG `Blob` resolusi asli (`CanvasSink` → `canvas.toBlob("image/jpeg", 0.92)`).
   - Encoder tidak tersedia → galat Indonesia "Perangkat ini tidak bisa memotong video. Potong manual lalu unggah."
3. **`MediaTile`**:
   - Tombol **Dari URL** (ikon tautan) di samping unggah/galeri, membuka kolom URL kecil di dalam tile.
   - ⌘V/Ctrl+V teks berisi URL http(s) saat tile fokus langsung memulai impor, di slot gambar maupun video.
   - Slot gambar kini juga menerima file video (`accept` + drop), yang membuka pemilih frame. File video lokal > 15 dtk di slot video membuka pemilih potongan. Keduanya diproses langsung dari `File`, tanpa lewat server.
   - Progres di tile: "Membaca postingan…" → "Mengunduh 42%" → "Memotong 60%", dengan Batal. Satu impor per tile. Unmount tile atau pindah halaman memanggil `cancelImport`.
   - Galat tampil di tile memakai komponen galat yang sudah ada, dengan detail teknis yang bisa dibuka.
4. **Dialog izin yt-dlp** pada impor pertama: "Impor dari URL butuh yt-dlp (~40 MB) dari GitHub resmi. Unduh sekarang?" → progres pemasangan → lanjut ke impor.
5. **Pemilih item carousel** (dialog, pola grid Galeri): thumbnail dari proksi, badge Video/durasi. Di slot video, item gambar dinonaktifkan dengan keterangan "bukan video". Satu pilihan; klik ganda/Enter memakai. Satu item langsung dilewati tanpa dialog.
6. **Pemilih potongan** (video > 15 dtk, slot video): pemutar tanpa suara, timeline dengan jendela 15 dtk yang bisa digeser per frame, label "Mulai 0:07 → 0:22", tombol Putar potongan, dan tombol Pakai potongan.
7. **Pemilih frame** (video di slot gambar): scrubber yang sama tanpa jendela, pratinjau frame besar, dan tombol Pakai frame ini.
8. Pemilih potongan dan frame berbagi satu komponen timeline. Jarak dan ukuran mengikuti standar tile dan Galeri, tanpa memadatkan baris.
9. **Galeri**: pratinjau menampilkan "Sumber: instagram.com/p/… @ 0:07" sebagai tautan yang dibuka di browser luar.

## PR 4 — Pengaturan dan dokumen

1. Bagian **yt-dlp** di Pengaturan (pola `imagegen-section.tsx`): status, versi, terakhir dicek, path; tombol Pasang/Perbarui dan Hapus. Mode web menampilkan "memakai yt-dlp sistem" bila berlaku.
2. Halaman About/lisensi: yt-dlp diunduh user dari proyeknya sendiri (Unlicense) dan tidak didistribusikan app, jadi cukup disebut dengan tautan.
3. Perbarui `spike/results/social-url.md` dengan hasil CI WebCodecs Windows/Linux.

## Risiko dan hal yang dicek di awal

- **WebCodecs H.264 di Windows dan Linux** belum teruji; terbukti di macOS (hardware dan software). Dicek di CI sebelum PR 3 (langkah PR 3.1).
- **Memori**: Mediabunny dengan `BlobSource` membaca per bagian, tapi hasil `BufferTarget` tetap di memori. Klip 15 dtk H.264 kualitas tinggi hanya puluhan MB, jadi aman.
- **X dan slideshow TikTok** belum teruji. Keduanya mengikuti jalur umum; bila gagal, user mendapat pesan "unduh manual".
- **macOS Gatekeeper**: biner yang diunduh app tidak diberi karantina (sama seperti pembaruan D18), jadi seharusnya langsung jalan. Ini dicek di smoke desktop.

Selesai di PR 1: kunci GPG yt-dlp (RSA 4096) terverifikasi dengan `openpgp`; yt-dlp + ffmpeg bawaan lolos smoke ketujuh URL tanpa ffmpeg sistem, termasuk grid analisis.
