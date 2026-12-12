# Rencana Generate gambar lewat Codex

Status: keputusan disetujui pemilik 2026-12-13 (sesi grilling + spike), dicatat sebagai **D22** di [DECISIONS.md](DECISIONS.md) dan bagian [Generate gambar di PRD](PRD.md#generate-gambar). Rencana ini menunggu persetujuan sebelum dibangun. Dikerjakan dalam tiga PR berurutan. Bukti teknis: [spike/results/codex-imagegen.md](../spike/results/codex-imagegen.md).

## Keadaan sekarang

- `src/core/runner/codex.ts` menjalankan `codex exec` tanpa tool. `image_generation` ada di `DISABLED_FEATURES`, katalog model di-patch dengan `NO_TOOLS`, dan item tool apa pun membunuh proses.
- `src/core/runner/detect.ts` mendeteksi `codex` (path + versi). Pengaturan menampilkannya di `src/components/settings/runners-section.tsx`.
- Unggahan masuk lewat `Service.upload` (`src/server/service.server.ts`): dedupe SHA-256 dan folder `<dataDir>/media/<id>/`. `Store.uploadReferences` menentukan "Dipakai di …" dan menolak hapus permanen.
- Job menyimpan `panels: PromptPanel[]` (teks per prompt, termasuk editan) dan `result.attachments` (urutan lampiran Flow). Job yang berjalan dilacak di `Service.running` (map `AbortController`).

## PR 1 — core: mode generate Codex

Tidak ada UI di PR ini.

1. **`src/core/runner/codex-imagegen.ts`**: `generateImage(req)` mengembalikan `{ file, codexVersion, model, durationMs }` atau melempar `RunnerError`.
   - Isi `req`: `prompt`, `images` (path berurutan), `ratio`, `workDir`, `signal`, `command`, `env`, `codexHome?`.
   - Flag, katalog, dan config diambil dari konstanta yang diekspor `codex.ts`, jangan disalin. Bedanya hanya dua: tanpa `image_generation` di daftar disable, dan katalog memakai `tool_mode: "direct"`. Refaktor `codex.ts` seperlunya supaya keduanya berbagi satu sumber.
   - Argumen tambahan: `--ephemeral`, `--sandbox read-only`, `-i` per gambar (disalin ke `workDir` dengan nama netral seperti adapter sekarang), dan `--output-schema` `{status: "generated" | "failed", reason: string | null}`.
   - Teks sistem mengikuti spike: teruskan prompt persis, kirim semua lampiran berurutan sebagai `referenced_image_paths`, set `transparent_background: false`.
   - Rasio selain Otomatis menjadi satu kalimat di awal prompt, misalnya `Vertical 9:16 frame.`.
   - Guard: item tool apa pun di stream tetap membunuh proses, sama seperti mode analisis.
   - Hasil diambil dari `thread.started.thread_id` → `$CODEX_HOME/generated_images/<thread_id>/`. Tepat satu file berarti berhasil. Folder itu dihapus setelah file disalin ke `workDir`. Path `CODEX_HOME` dibaca dari env proses, dengan default `~/.codex`.
   - Error dipetakan ke `RunnerError`:
     - tanpa file dengan `status: failed` → `refused` atau `runner-failed` berisi `reason`;
     - tanpa file dan tanpa status → `runner-failed` "Codex tidak menghasilkan gambar";
     - auth → `auth`;
     - timeout 6 menit → `timeout`.
2. **Status ketersediaan** `imagegenAvailability()` di `src/core/runner/`. Isinya: terpasang, versi (≥ 0.175.0 via perbandingan semver), dan jenis login dari `codex login status` ("ChatGPT", "API key", atau belum login). Fungsi ini tidak membaca `auth.json`.
3. **Tes** (vitest + fake CLI, pola `codex.test.ts`):
   - argumen yang dikirim: `image_generation` tidak di-disable, `tool_mode: "direct"` di katalog;
   - urutan `-i`;
   - kalimat rasio;
   - pengambilan file dan penghapusan folder thread;
   - dua file atau nol file;
   - item tool membunuh proses;
   - pemetaan error dan pembatalan;
   - parsing `login status` dan versi.
4. **Smoke** `codex-imagegen.smoke.ts` (manual, memakai kuota) mengikuti pola `codex.smoke.ts`.
5. **Sebelum rilis:** capture request terhadap mock endpoint untuk membuktikan hanya `image_gen.imagegen` yang ditawarkan (lihat komentar di `codex.ts`). Hasilnya ditambahkan ke laporan spike.

## PR 2 — server dan data

1. **Kontrak** (`src/server/contract.ts`):
   - `Upload.origin?: { kind: "generated"; jobId: string; panelIndex: number }`. Tanpa `origin` berarti unggahan biasa.
   - `Generation`: `id`, `panelIndex`, `status` (`queued` | `running` | `done` | `failed` | `cancelled`), `ratio`, `createdAt`, `finishedAt?`, `durationMs?`, `uploadId?`, `error?`, `sent` (`{ prompt, attachments: { order, uploadId, name }[] }`), `codexVersion?`, `model?`.
   - `Job.generations: Generation[]`. Default `[]` untuk job lama, tanpa migrasi.
   - `JobSummary.latestGenerationUrl?` dan `generationCount`.
   - `GalleryItem.origin` diteruskan.
2. **Service** (`service.server.ts`):
   - `generate({ jobId, panelIndex, ratio })`:
     - menolak bila menunya Motion, job belum `done`, atau status ketersediaan bermasalah;
     - mengambil teks panel saat ini dan lampiran `result.attachments`; untuk panel Instruksi edit Reverse, lampirannya gambar asli job;
     - mencatat `Generation` sebagai `queued`, lalu menjalankannya.
   - **Antrean:** paling banyak 2 generate berjalan; sisanya `queued`, dijalankan saat slot kosong. Map `AbortController` terpisah dari job analisis.
   - `cancelGeneration({ jobId, generationId })`.
   - **Menyimpan hasil:** satu jalur ingest internal dipakai bersama `upload` (refaktor `upload` menjadi `upload(form)` → `ingest(buffer, name, mime, origin?)`), jadi dedupe, `prepareImage`, dan thumbnail tetap satu kode. Nama file: `JOB 014 Sheet 02.png`.
   - **Data yang disimpan:** `sent.prompt` (teks persis setelah kalimat rasio), urutan lampiran, versi Codex, model, dan durasi. Log atau stream mentah tidak disimpan.
   - **Status ketersediaan:** di-cache di server. Disegarkan saat app mulai, saat Pengaturan dibuka, dan saat sebuah generate gagal karena `auth` atau ditolak.
   - **Uji generate:** generate satu gambar kecil dari prompt tetap tanpa job, lalu menyimpan hasilnya sebagai status "siap" atau alasan gagal. Gambarnya tidak masuk Galeri.
   - **Saklar fitur** disimpan di tabel settings (atau `connections.json`, ikuti tempat preferensi lain).
3. **Aturan Sampah** (D21): rujukan `origin` dari job asal **tidak** dihitung sebagai "dipakai". Hasil generate boleh dihapus permanen dari Sampah. Kartu job lalu menampilkan "Hasil dihapus" di posisi thumbnail itu. Rujukan sebagai **input** job lain tetap memblokir, sama seperti unggahan biasa.
4. **Server functions** (`api.ts`): `generateImage`, `cancelGeneration`, `getImagegenStatus({ refresh })`, `testImagegen`, `setImagegenEnabled`. `getJob` sudah membawa `generations`. Halaman job polling selama ada generate `queued` atau `running`, sama seperti job berjalan.
5. **Unduh:** `/api/media/<id>?download=1` dengan `Content-Disposition` memakai nama file di atas.
6. **Tes** (pola `service.test.ts`, generator palsu):
   - antrean maksimal 2;
   - batal saat `queued` dan saat `running`;
   - hasil masuk Galeri dengan `origin`;
   - generate ulang menambah;
   - Motion ditolak;
   - panel yang diedit memakai teks editan;
   - lampiran Instruksi edit Reverse;
   - Sampah dan hapus permanen hasil generate;
   - job lama tanpa `generations`.

## PR 3 — UI

1. **Kartu prompt** (`src/components/workspace/prompt-panel.tsx`):
   - Tombol `Generate gambar` di samping `Salin prompt`, dengan menu rasio (Otomatis, 1:1, 2:3, 3:2, 9:16, 16:9). Rasio terakhir diingat per menu di `localStorage`.
   - Deret thumbnail hasil di bawah kartu: status antre/berjalan dengan waktu berjalan dan `Batal`, kartu "Generate gagal" dengan alasan dan saran kuota, serta "Hasil dihapus".
   - Klik thumbnail membuka pratinjau `media-browser` (komponen bersama, bukan salinan) dengan aksi `Unduh`, `Pakai di…`, dan `Buang`.
2. **Status tombol:**
   - siap atau belum diuji → aktif;
   - bermasalah → nonaktif dengan alasan singkat dan tautan ke Pengaturan;
   - saklar mati → tombol tidak ada;
   - Motion → tidak ada.
3. **Pengaturan** (`src/components/settings/`): bagian baru "Generate gambar".
   - Isi: status (Codex terpasang, versi, jenis login), tombol `Uji generate` dengan label "memakai kuota Codex", dan saklar.
   - Teks status:
     - "Siap";
     - "Belum diuji";
     - "Perlu login ChatGPT (login API key tidak mendapat generate gambar)";
     - "Versi Codex minimal 0.175.0";
     - "Akun ini tidak mendapat generate gambar".
4. **Riwayat** (`job-list-item.tsx`): thumbnail hasil terbaru dan jumlah hasil bila ada.
5. **Galeri** (`media-browser.tsx`, halaman `/gallery`):
   - pilihan "Hasil generate" sebagai tab keempat di filter jenis (Semua / Gambar / Video / Hasil generate);
   - detail hasil menautkan ke job dan nama prompt asalnya;
   - picker slot ikut menampilkan hasil generate.
6. Semua teks UI dalam bahasa Indonesia. Patuhi `DESIGN.md`. Jarak antar baris tetap lega; jangan dipadatkan supaya muat.

## Di luar rencana ini

- Iterasi edit dari hasil generate ("rambut lebih pendek"), ditunda oleh D22.
- Motion (video).
- Runner selain Codex.
