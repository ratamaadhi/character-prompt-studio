# Rencana Galeri media

Status: disetujui pemilik 2026-12-12, dicatat sebagai **D21** di [DECISIONS.md](DECISIONS.md) dan bagian [Galeri di PRD](PRD.md#galeri). Dikerjakan dalam dua PR berurutan.

## Keadaan sekarang

- Setiap unggahan masuk tabel `uploads` (`id`, `data` JSON `StoredUpload`) dan folder `<dataDir>/media/<id>/`, dengan `id` UUID acak (`Service.upload` di `src/server/service.server.ts`). Tidak pernah dihapus, tidak ada waktu, tidak ada dedupe.
- Rujukan ke upload: `job.input` (`uploadId`, `images[].uploadId`, `photoUploadId`, `videoUploadId`), `job.uploads` (salinan `Upload` untuk tampilan, berisi `url` `/api/media/<id>`), dan `SavedCharacter.sourceUpload`.
- `/api/media/<id>` melayani file asli; `?thumb=480` WebP kecil (`ensureThumbnail`), video lewat poster.

## PR 1 — data dan server

Tidak ada UI baru di PR ini.

1. **Kolom baru di `StoredUpload`/`Upload`**: `sha256`, `createdAt` (ISO), `lastUsedAt` (ISO), `trashedAt?` (ISO). Simpan di JSON `data` seperti field lain; tambah indeks/tabel bantu hanya bila perlu untuk lookup hash (mis. tabel `upload_hashes (sha256 PRIMARY KEY, id)`).
2. **Dedupe saat unggah**: hitung SHA-256 dari buffer sebelum menulis folder. Bila hash sudah ada: jangan tulis file baru, set `lastUsedAt = now`, hapus `trashedAt`, kembalikan `Upload` entri lama. Validasi format dan batas 15 detik video tetap berlaku untuk entri baru.
3. **`lastUsedAt` saat job dimulai**: `Service.start` memperbarui `lastUsedAt` untuk semua upload yang dirujuk input. Memilih di picker tidak memperbarui apa pun.
4. **Migrasi sekali jalan** (dijalankan saat `Store` dibuka, dijaga `PRAGMA user_version`, idempoten):
   - Salin `studio.sqlite` ke `studio.sqlite.bak-<timestamp>` sebelum mengubah apa pun (setelah checkpoint WAL).
   - Hitung SHA-256 tiap upload dari `original`. Upload yang filenya hilang dibiarkan apa adanya (tanpa hash), tidak dihapus.
   - `createdAt`/`lastUsedAt` awal dari `mtime` file asli; `lastUsedAt` dinaikkan ke `createdAt` job terbaru yang merujuknya.
   - Kelompokkan per hash; entri dengan `createdAt` tertua menjadi kanonik. Tulis ulang semua rujukan (input job, `job.uploads` termasuk `url`, `sourceUpload` Karakter Tersimpan) ke id kanonik, lalu hapus baris dan folder duplikat. Semua perubahan DB dalam satu transaksi; folder dihapus setelah commit.
5. **Rujukan**: satu fungsi di store/service yang mengembalikan, per upload id, daftar job (id + nomor) dan Karakter Tersimpan yang merujuknya. Dipakai oleh daftar galeri dan aturan hapus permanen.
6. **Server functions** (di `src/server/api.ts`, logika di service):
   - `listGallery({ trashed })` → item galeri: `Upload` + `createdAt`, `lastUsedAt`, `trashedAt?`, `usedBy: { jobs: {id, number}[]; characters: {id, name}[] }`. Urut `lastUsedAt` desc; urutan lain dan pencarian nama dikerjakan di client.
   - `setUploadsTrashed({ ids, trashed })` → id yang berubah (untuk toast "Urungkan", meniru `setJobsArchived`).
   - `deleteUploads({ ids })` → menghapus permanen hanya yang `trashedAt` terisi dan tidak dirujuk; yang lain ditolak dengan alasan Indonesia "Dipakai di JOB 012". Mengembalikan id yang terhapus dan yang ditolak.
7. **Pratinjau 1280px**: `/api/media/<id>?preview=1280` melayani WebP sisi panjang 1280 (gambar saja; video ditolak 400), dibuat saat pertama diminta dan di-cache di folder upload seperti thumbnail. Konstanta `PREVIEW_SIDE` dan `previewUrl()` di `src/lib/media-url.ts` di samping `thumbnailUrl()`.
8. **Tes** (vitest, pola `service.test.ts`): dedupe unggah ulang, unggah ulang dari Sampah memulihkan, `start` menaikkan `lastUsedAt`, migrasi menggabung duplikat dan menulis ulang ketiga jenis rujukan serta idempoten, hapus permanen menolak media yang dirujuk, ukuran preview.

## PR 2 — UI

1. **Komponen bersama** `src/components/gallery/` (mis. `media-browser.tsx`): search (fokus saat dibuka), dropdown urut (Terakhir dipakai / Terakhir diunggah), grid thumbnail persegi kiri, panel pratinjau kanan; prop untuk daftar item, filter jenis, dan slot aksi pratinjau. Grid: `thumbnailUrl`, nama hanya di tooltip, badge durasi video, jarak lega (lihat DESIGN.md). Pratinjau: gambar `previewUrl` dengan rasio asli; video asli `muted loop controls` hanya setelah dipilih; nama, resolusi, durasi, tanggal terakhir dipakai. Keyboard: panah pindah, Enter/klik ganda pakai, Esc tutup. Jendela sempit: pratinjau disembunyikan, aksi pindah ke bar bawah. Pesan kosong: "Belum ada gambar atau video. Unggah lewat Karakter, Composer, Motion, atau Reverse." dan "Tidak ada yang cocok dengan '…'."
2. **Picker**: dialog dari `media-tile.tsx`; tautan "Pilih dari galeri" saat kosong, aksi "Ganti dari galeri" saat berisi, tombol `G` saat tile fokus. Hanya jenis media slot; aksi `Pakai di slot ini` memanggil `onUploaded` yang sama dengan unggah.
3. **Halaman Galeri** `/gallery` (sidebar, di bawah Riwayat, ikon gambar): filter Semua/Gambar/Video; aksi `Pakai di…` (menu → slot; menu dengan jenis tidak cocok disembunyikan; konfirmasi bila slot sudah berisi; pindah ke route dengan slot terisi), `Buang` (toast "Urungkan"), daftar job pemakai yang bisa diklik.
4. **Halaman Sampah** `/trash` (grup bawah sidebar antara Arsip dan Ciutkan, tanpa badge): `Pulihkan`, `Hapus permanen` (nonaktif dengan alasan bila dirujuk), `Kosongkan Sampah` (hanya yang aman).
5. Teks UI bahasa Indonesia. Tidak ada salinan komponen per halaman.
