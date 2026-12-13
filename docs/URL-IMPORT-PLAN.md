# Rencana Impor dari URL

Status: keputusan disetujui pemilik 2026-12-13 (sesi grilling + spike), dicatat sebagai **D23** di [DECISIONS.md](DECISIONS.md) dan bagian [Impor dari URL di PRD](PRD.md#impor-dari-url). Rencana ini menunggu persetujuan sebelum dibangun. Dikerjakan dalam empat PR berurutan. Bukti teknis: [spike/results/social-url.md](../spike/results/social-url.md).

## Keadaan sekarang

- `MediaTile` (`src/components/workspace/media-tile.tsx`) menerima file lewat pilih/jatuhkan/tempel (`pasteFallback` untuk gambar), atau dari picker Galeri. Slot gambar hanya menerima `IMAGE_TYPES`, slot video hanya `VIDEO_TYPES`.
- Semua unggahan masuk `Service.ingest` (`src/server/service.server.ts`): jenis dari MIME browser, dedupe SHA-256, folder `<dataDir>/media/<id>/`. Video lebih dari 15 detik ditolak di sana dan di `extractFrameGrid` (`src/core/media/frames.ts`).
- `Upload.origin` sudah ada untuk hasil generate (`{ kind: "generated", jobId, panelIndex }`).
- Biner ffmpeg/ffprobe dicari lewat `resolveBinary` (`PROMPT_STUDIO_FFMPEG_DIR` lalu `PATH`). Build bawaan desktop (`scripts/ffmpeg-build-common.sh`) LGPL: encoder hanya `mjpeg,png`, muxer hanya `image2,null`.
- Spike memakai yt-dlp `2026.12.12` dengan ffmpeg Homebrew di `PATH`. Unduhan IG versi bawaan menggabungkan video dan audio, dan itu butuh ffmpeg yang punya muxer MP4.

## PR 1 — core: yt-dlp dan pemotongan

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
4. **`frames.ts`**:
   - `listKeyframes(video)`: waktu keyframe via ffprobe (`-skip_frame nokey -show_entries frame=pts_time`).
   - `cutClip(video, startSeconds, out)`: `-ss <keyframe> -i … -t 15 -an -c copy -movflags +faststart` ke MP4. Setelahnya `probeVideo`: bila durasi > 15 (paket terakhir melewati batas), potong ulang dengan `-t` dikurangi satu durasi frame.
   - `extractFrame(video, seconds, out)`: satu frame resolusi asli, encoder `mjpeg` kualitas tinggi.
5. **Tes** (vitest):
   - yt-dlp palsu (skrip Node yang mengeluarkan JSON dan file contoh), mencakup: video, gambar tunggal, carousel campuran, batas ukuran/durasi, tiap pola galat, coba ulang setelah update, dan pembatalan.
   - Verifikasi biner: tanda tangan sah, tanda tangan dirusak, checksum tidak cocok, aset hilang. Kunci uji dibuat di fixture, terpisah dari kunci yt-dlp asli.
   - `cutClip` (hasil ≤ 15 dtk, tanpa audio, mulai di keyframe), `listKeyframes`, `extractFrame`, `sniffMedia` (termasuk JPEG bernama `.heic`).
6. **Smoke** `url-import.smoke.ts` (manual, butuh jaringan): URL publik dari spike, satu per jenis. Media hasilnya hanya di folder sementara dan tidak masuk repo. Jalankan dengan ffmpeg bawaan (`PROMPT_STUDIO_FFMPEG_DIR`) untuk membuktikan tidak ada ketergantungan pada ffmpeg sistem.

## PR 2 — server: impor, potong, frame

1. **`Upload.origin`** diperluas menjadi union: tambah `{ kind: "url"; url: string; startSeconds?: number; frameSeconds?: number }`. Tanpa nama akun atau caption.
2. **`Service.ingest`**: jenis ditentukan `sniffMedia` (MIME browser hanya petunjuk). Batas 15 detik dipindah: `ingest` tidak lagi menolak video panjang, tetapi menyimpannya sebagai **media sementara** (lihat 3), dan validasi akhir tetap di `extractFrameGrid`.
3. **Sesi impor** di `<dataDir>/tmp/import/<sessionId>/`, dilacak di map `AbortController` seperti `Service.running`. Server function:
   - `startUrlImport({ url })` → `{ sessionId, items }` (memanggil `maybeUpdate`, lalu `inspectUrl`).
   - `importItemThumbnail({ sessionId, index })`: proksi thumbnail carousel, karena CDN IG menolak pemuatan langsung.
   - `downloadImportItem({ sessionId, index })` → progres lewat polling `importProgress({ sessionId })`, lalu `{ kind, tempId, durationSeconds?, keyframes? }`.
   - `startFileStaging(form)`: file lokal video > 15 dtk, atau video untuk slot gambar, masuk sesi yang sama, bukan ke Galeri.
   - `finishImport({ sessionId, tempId, cut?: { startSeconds } , frame?: { seconds } })` → `cutClip`/`extractFrame` atau langsung → `ingest` dengan `origin` → `Upload`. Sesi dihapus setelahnya.
   - `cancelImport({ sessionId })` membunuh proses dan menghapus folder.
   - Folder `tmp/import` sisa crash dibersihkan saat `Store` dibuka.
4. **Server function yt-dlp** untuk Pengaturan: `ytdlpStatus()`, `installYtdlp()`, `updateYtdlp()`, `removeYtdlp()`.
5. **Mode hosted**: semua fungsi di atas menolak dengan galat bila flag hosted aktif. Flag ini sudah direncanakan D12; bila belum ada, tambahkan satu konstanta server yang dibaca UI.
6. **Tes**: `service.test.ts`/`gallery.test.ts` untuk `origin` URL, dedupe hasil impor yang sama, pembersihan sesi saat batal, dan sesi sisa crash.

## PR 3 — UI: tile, pemilih item, pemilih potongan/frame

1. **`MediaTile`**:
   - Tombol **Dari URL** (ikon tautan) di samping unggah/galeri, membuka kolom URL kecil di dalam tile.
   - ⌘V/Ctrl+V teks berisi URL http(s) saat tile fokus langsung memulai impor, di slot gambar maupun video.
   - Slot gambar kini juga menerima file video (`accept` + drop), yang membuka pemilih frame.
   - Progres di tile: "Membaca postingan…" → "Mengunduh 42%" → "Memotong…", dengan Batal. Satu impor per tile. Unmount tile atau pindah halaman memanggil `cancelImport`.
   - Galat tampil di tile memakai komponen galat yang sudah ada, dengan detail teknis yang bisa dibuka.
2. **Dialog izin yt-dlp** pada impor pertama: "Impor dari URL butuh yt-dlp (~40 MB) dari GitHub resmi. Unduh sekarang?" → progres pemasangan → lanjut ke impor.
3. **Pemilih item carousel** (dialog, pola grid Galeri): thumbnail dari proksi, badge Video/durasi. Di slot video, item gambar dinonaktifkan dengan keterangan "bukan video". Satu pilihan; klik ganda/Enter memakai. Satu item langsung dilewati tanpa dialog.
4. **Pemilih potongan** (video > 15 dtk, slot video): pemutar tanpa suara, timeline dengan jendela 15 dtk yang bisa digeser, menempel ke keyframe terdekat sebelum posisi tarik, label "Mulai 0:07 → 0:22", tombol Putar potongan, dan tombol Pakai potongan.
5. **Pemilih frame** (video di slot gambar): scrubber yang sama tanpa jendela (presisi per frame, tidak menempel ke keyframe), pratinjau frame besar, dan tombol Pakai frame ini.
6. Pemilih potongan dan frame berbagi satu komponen timeline. Jarak dan ukuran mengikuti standar tile dan Galeri, tanpa memadatkan baris.
7. **Galeri**: pratinjau menampilkan "Sumber: instagram.com/p/… @ 0:07" sebagai tautan yang dibuka di browser luar.

## PR 4 — Pengaturan dan dokumen

1. Bagian **yt-dlp** di Pengaturan (pola `imagegen-section.tsx`): status, versi, terakhir dicek, path; tombol Pasang/Perbarui dan Hapus. Mode web menampilkan "memakai yt-dlp sistem" bila berlaku.
2. Halaman About/lisensi: yt-dlp diunduh user dari proyeknya sendiri (Unlicense) dan tidak didistribusikan app, jadi cukup disebut dengan tautan.
3. Perbarui `spike/results/social-url.md` dengan hasil smoke memakai ffmpeg bawaan.

## Risiko dan hal yang dicek di awal

- **Algoritma kunci GPG yt-dlp** harus didukung pustaka OpenPGP JS (awal PR 1).
- **yt-dlp dengan ffmpeg bawaan**: format video saja tidak butuh penggabungan, tetapi beberapa ekstraktor mungkin tetap memanggil ffmpeg (HLS, fixup). Smoke PR 1 dengan `PROMPT_STUDIO_FFMPEG_DIR` membuktikannya. Bila perlu demuxer/protokol tambahan (`hls`), tambahkan ke build LGPL, bukan ke encoder.
- **Jarak keyframe**: bila sebuah video punya keyframe jarang (misalnya 10 dtk), pilihan titik mulai jadi sedikit. Ini diterima; UI menampilkan tanda keyframe di timeline supaya jelas.
- **Codec file lokal**: potongan file HEVC tetap HEVC dan preview-nya bisa hitam di sebagian Windows/Linux, sama seperti unggahan HEVC sekarang. Bukan regresi.
- **X dan slideshow TikTok** belum teruji. Keduanya mengikuti jalur umum; bila gagal, user mendapat pesan "unduh manual".
- **macOS Gatekeeper**: biner yang diunduh app tidak diberi karantina (sama seperti pembaruan D18), jadi seharusnya langsung jalan. Ini dicek di smoke desktop.
