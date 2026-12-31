# Prompt Studio — PRD

Status: disepakati 2026-12-07 (sesi grilling). Alasan di balik tiap pilihan ada di [DECISIONS.md](DECISIONS.md).

## Masalah & tujuan

Membuat prompt gambar/video yang konsisten untuk Google Flow dari foto referensi itu manual dan berulang. Prompt Studio menganalisis foto (dan video) referensi lewat agent AI milik user, lalu menghasilkan **prompt terstruktur yang bisa diedit dan disalin**. Gambar bisa langsung dibuat di app lewat Codex milik user (lihat [Generate gambar](#generate-gambar)); video dan gambar lainnya tetap dibuat user di Google Flow. App tidak terhubung ke Flow.

## Pengguna

v1: pemilik proyek, dijalankan di komputer sendiri. Nanti: banyak orang, masing-masing menjalankan app di komputernya sendiri (local-first) memakai agent atau API key miliknya.

## Platform

- Web app lokal (`localhost`), **TanStack Start** (React + Vite) + shadcn/ui, pnpm.
- Logika inti di `src/core` — TypeScript murni, tanpa import framework.
- Antarmuka desktop dan web lokal mendukung English (default) dan Bahasa Indonesia. Pilihan tersimpan di Pengaturan dan berlaku langsung. Prompt yang dihasilkan berbahasa Inggris. Lihat D27 untuk bahasa pesan hasil dan Riwayat.
- Penyimpanan lokal: SQLite + folder data app. Tanpa akun, tanpa cloud.

## Runner (mesin analisis)

Satu antarmuka, lima adapter. User memilih runner + model per job dari dropdown.

| Runner | Kirim gambar | Output terstruktur | Model |
|---|---|---|---|
| Claude Code | `claude -p --input-format stream-json --output-format stream-json --verbose` (blok gambar base64 di stdin) | `--json-schema '<JSON inline>'` → `structured_output` di event `result` | `--model` |
| Codex | `codex exec -i <file>` | `--output-schema <file>` | `-m` |
| OpenCode | `opencode run --standalone -f <file>` | `--format json` (NDJSON) + validasi app, 1× retry | `-m provider/model` |
| Antigravity | `agy acp --sandbox` (ACP JSON-RPC; blok `image` di `session/prompt`) — mode cetak tidak menerima gambar | instruksi prompt + validasi app, 1× retry | `session/set_model` |
| API kompatibel OpenAI | `POST {baseURL}/chat/completions`, `image_url` data URL base64 | `json_schema` → `json_object` → instruksi prompt; selalu divalidasi app, 1× retry | field `model` |

Detail invocation, cara mematikan tool per runner, dan jebakan adapter ada di `spike/results/`.

Persyaratan runner:

- Deteksi CLI terpasang saat startup (`which` + versi). Runner yang tidak ada disembunyikan. Codex dan Antigravity bisa dipasang app dan punya beberapa akun (lihat D35); saat belum ada agent, bilah atas membuka layar "Siapkan agent".
- **Daftar model** diambil dari runner: `codex debug models` (yang tampil dan menerima gambar), `opencode models`, `agy models`, `GET {baseURL}/models`; Claude Code tidak punya perintah daftar sehingga memakai alias. Hasilnya disimpan di server sampai **Deteksi ulang**; bila gagal, hanya "Default" dan model yang pernah dipakai yang tampil.
- Semua pekerjaan dari app, termasuk proses ulang, memakai runner, akun, dan model yang dipilih di bilah atas (lihat D36).
- **Tes vision** per pasangan runner+model (per akun untuk akun yang dikelola app): kirim satu gambar uji, cek deskripsinya; hasil disimpan. Tes yang gagal karena kuota, login, waktu habis, atau runner tidak tersedia tidak disimpan. Pasangan tanpa vision tidak bisa dipilih untuk menu.
- CLI dijalankan non-interaktif dengan semua tool dimatikan (tanpa shell, tanpa baca/edit file), di folder sementara kosong per job yang dihapus setelah selesai. Sandbox OS dipakai bila runner menyediakannya (lihat D14).
- **Koneksi API** bisa lebih dari satu (nama, base URL, key, model default). Key disimpan di file konfigurasi `0600` atau diambil dari env; UI hanya menampilkan versi tersamar (`sk-…abcd`); key tidak pernah ke browser, log, atau riwayat job. Kemampuan output terstruktur yang terdeteksi disimpan per koneksi.
- Pemakaian token (`usage`) ditampilkan per job bila tersedia. Tanpa estimasi biaya.
- Timeout 180 detik per job; job bisa dibatalkan dari UI.
- Gambar diperkecil ke sisi terpanjang 2048 px sebelum dikirim; file asli tetap disimpan.

## Menu v1

### 1. Karakter

- Input: 1 foto (manusia dewasa atau hewan).
- Output: prompt **Base** (hero shot) + **Sheet** (turnaround 4 panel A–D).
- Kontrak konsistensi: teks blok Subjek dan Pakaian di Sheet identik karakter-per-karakter dengan Base. Base selalu seluruh badan. Bila foto tidak memperlihatkan bawahan atau alas kaki, keduanya memakai pelengkap polos yang sama (D38).
- Toggle **"Sheet sebagai anchor identitas (outfit netral)"**, default mati. Untuk hewan, Sheet tampil tanpa kalung dan aksesori.
- **Rasio output** Base dan Sheet dipilih terpisah: Tidak disebut (default), 1:1, 4:5, 5:4, 3:4, 4:3, 2:3, 3:2, 9:16, atau 16:9. Rasio ditulis sebagai baris pertama prompt, misalnya `Vertical 9:16 frame.`, dan bisa diubah lewat Edit blok tanpa memanggil runner.
- Hasil disimpan ke **Karakter Tersimpan** (string identitas beku, foto sumber, kedua prompt).

### 2. Composer (preset: Matching, Ganti Outfit, Ganti Background, Ganti Pose)

- Galeri maksimal 4 gambar, otomatis berlabel `@image_1…@image_4`.
- Slot: **Identitas** (wajib; bisa dari Karakter Tersimpan), **Outfit**, **Pose**, **Background**, **Cahaya & grade**. Tiap slot menunjuk satu gambar; slot kosong ikut gambar Identitas.
- Preset hanya mengisi pemetaan awal; user bebas menukarnya (satu gambar boleh mengisi beberapa slot).

  | Preset | Identitas | Outfit | Pose | Background | Cahaya |
  |---|---|---|---|---|---|
  | Matching | @image_1 (sheet) | @image_2 | @image_2 | @image_2 | @image_2 |
  | Ganti Outfit | @image_1 | @image_2 | @image_1 | @image_1 | @image_1 |
  | Ganti Background | @image_1 | @image_1 | @image_1 | @image_2 | @image_2 |
  | Ganti Pose | @image_1 | @image_1 | @image_2 | @image_1 | @image_1 |

- Catatan bebas mendukung `@mention` (mis. "tas dari @image_3").
- Varian 1–4 (default 1): identitas dibekukan sekali, pose/kamera divariasikan.
- **Rasio output**: 1:1, 4:5, 5:4, 3:4, 4:3, 2:3, 3:2, 9:16 (default), atau 16:9. Berlaku untuk semua varian, ditulis di slot Frame, dan bisa diubah lewat Edit blok tanpa memanggil runner.
- **Pisahkan outfit dari orangnya** (D37, default mati): tampil bila outfit bukan dari gambar Identitas. Hasilnya: prompt **Foto outfit** (pakaian saja, tanpa orang), prompt **Panduan pose** (manekin polos, opsional), lalu **Gambar akhir** 1–4 varian yang memakai keduanya. Hasil terbaru tiap langkah terpilih otomatis dan bisa diganti dari hasil lain, Galeri, atau unggahan. Tanpa panduan, pose dijelaskan lewat teks.
- **Gaya** (D46): Raw mobile (default) mengikuti latar dan cahaya foto. Studio bersih memakai latar abu-abu polos dan softbox. Sinematik dan Editorial memakai latar foto dengan cahaya sendiri. Slot yang diatur gaya ditandai GAYA dan fotonya tidak dikirim bila tidak dipakai di bagian lain.
- Prompt dibangun dari arsitektur 7 slot hasil generalisasi `matching`: Frame, Identitas, Pose, Outfit, Scene, Cahaya & grade, Realism tail. Tiap slot dinyatakan *locked from @image_k* atau *copied from @image_k*.

### 3. Motion

- Input: 1 foto karakter + 1 video referensi (mp4/mov). Analisis memakai potongan **maks 15 detik**; video lebih panjang membuka pemilih titik mulai (D23).
- ffmpeg mengambil 9 frame merata → satu grid 3×3 untuk runner. ffmpeg tidak ada → menu Motion menampilkan petunjuk instalasi.
- Terkunci dari foto: identitas, tubuh, outfit, background, cahaya. Ditransfer dari video: gerak tubuh, gestur, ekspresi, gerak kamera. Pakaian dan aksesori kepala bergerak alami mengikuti gerakan.
- Pilihan: 1–4 varian, gaya (Raw mobile, Sinematik, Studio bersih), kecepatan gerak (normal, lambat, cepat), latar dari foto atau latar baru, dan catatan. Latar baru boleh ditulis dalam bahasa apa pun; prompt memakai versi Inggrisnya.
- **Objek di video** (D49): Pertahankan objek (default) atau Buang objek. Objek yang juga ada di foto karakter mengikuti tampilan di foto. Teks dan grafik di video selalu diminta dihapus. Bila dibuang, app memperingatkan bahwa Flow bisa tetap menampilkannya.
- Di Flow, video dibuka sebagai video yang diedit, lalu foto karakter ditambahkan sebagai referensi. App menyediakan salinan video tanpa suara untuk langkah itu (D49).
- Output default 1 prompt `MOTION`.

### 4. Reverse

Ditambahkan 2026-12-09 (D17), diubah 2026-12-29 (D47). Gaya diambil dari gambar referensi, isinya dari user.

- Input: 1 gambar (foto, ilustrasi, poster, atau kolase). Runner mengklasifikasi jenisnya dulu.
- Analisis memisahkan **gaya** (ciri khas, komposisi, kamera, cahaya, warna, tekstur, mood) dari **isi**. Gaya ditulis tanpa menyebut isi.
- Isi utama berjumlah 1–5 sesuai gambarnya: orang, pakaian, objek, tempat, tulisan, atau tema. Sisanya menjadi **Rincian** yang dilipat: latar, properti, tulisan kecil, dan merek.
- Output satu prompt yang berdiri sendiri, tanpa lampiran di Flow dan tanpa placeholder. Sebelum isinya diganti, prompt membuat ulang gambar aslinya.
- **Ganti isinya**: user mengetik isi baru dalam bahasa apa pun atau membuang isi itu. Runner menerjemahkannya dan menyesuaikan bagian lain yang bergantung padanya; bagian yang ditulis runner ditandai. "Pakai isi asli" mengembalikan isi awal.
- Watermark, handle, dan tanda kreator selalu dibuang. Nama merek dibuang kecuali user menandai "Merek di gambar milik saya" atau mengetik penggantinya.
- **Arahan untuk agent** adalah instruksi analisis dan tidak masuk prompt.
- Job dari alur lama (Replika, Template gaya, Instruksi edit) tetap bisa dibuka, disalin, dan disunting teksnya, tetapi isinya tidak bisa diganti.
- Storyboard menyusul; character sheet diarahkan ke menu Karakter. Keduanya dikenali dan dijelaskan, tidak diproses.

Di luar v1: Cinematic Narrative (input naskah, bukan foto).

## Output & editing

- Runner mengembalikan **JSON per slot**; app merakit prompt final.
- **Edit per blok**: tiap slot bisa diedit, preview prompt final langsung, tombol regenerate per slot.
- **Edit mentah**: seluruh prompt sebagai teks; sinkronisasi per slot dilepas.
- Dropdown **Gaya** per menu memuat override bawaan skill (mis. `raw-mobile`).
- Panduan **urutan lampiran di Flow** dengan thumbnail ("Lampirkan di Flow dengan urutan: 1. …, 2. …"). Tombol salin hanya menyalin prompt.
- Riwayat job: input, pemetaan slot, runner+model, output asli, hasil editan; bisa dibuka lagi dan diduplikasi.
- Arsip: menyembunyikan job dari Riwayat dan grid tiap menu tanpa menghapus apa pun, lalu bisa dikembalikan dari halaman Arsip (`/archive`). Satu job lewat menu titik tiga di kartunya, atau banyak lewat Cmd/Ctrl+klik dan Shift+klik; tiap aksi bisa diurungkan. Job yang masih berjalan tidak bisa diarsipkan.
- Hapus permanen job (D32): hanya di halaman Arsip, lewat menu titik tiga, pilihan banyak, atau `Kosongkan Arsip`. Selalu dikonfirmasi dan tidak bisa diurungkan. Hasil generate-nya pindah ke Sampah; media input tetap di Galeri. Job yang masih memproses atau membuat gambar dilewati dengan alasan.

## Galeri

Ditambahkan 2026-12-12 (D21).

- Semua unggahan gambar dan video, termasuk yang tidak pernah dipakai job, tampil di halaman **Galeri** (`/gallery`, di sidebar di bawah Riwayat). Satu isi file = satu entri (dedupe SHA-256).
- Satu tampilan dipakai di tiga tempat: kolom cari nama file dan urutan di atas, grid thumbnail di kiri, pratinjau di kanan. Bedanya hanya aksi di pratinjau:
  - **Picker** (dari media tile): slot video hanya berisi video, tanpa filter; slot gambar berisi gambar dan video dengan filter yang sama dengan Galeri; `Pakai di slot ini`, atau `Ambil frame` untuk video di slot gambar.
  - **Galeri**: filter Semua/Gambar/Video/Hasil generate dan filter [kelompok](#kelompok-gambar); `Pakai di…` (menu → slot, konfirmasi bila slot sudah berisi, menu yang jenisnya tidak cocok tidak muncul), `Buang`, dan daftar job pemakai yang bisa diklik.
  - **Sampah** (`/trash`, ikon di sidebar antara Arsip dan Ciutkan): `Pulihkan` dan `Hapus permanen`.
- Urutan: terakhir dipakai (unggah, unggah ulang, atau job yang memakainya dimulai); Galeri juga bisa diurut menurut terakhir diunggah.
- Grid: thumbnail persegi (WebP 480px), nama file hanya di tooltip, badge durasi untuk video, jarak lega. Pratinjau: gambar utuh dengan rasio asli dari WebP 1280px; video asli diputar tanpa suara dan berulang setelah dipilih; nama, resolusi, durasi, tanggal terakhir dipakai.
- Klik memilih, klik ganda atau Enter memakai, panah berpindah, Esc menutup, kolom cari langsung fokus. Di jendela sempit pratinjau disembunyikan dan aksi pindah ke bar bawah.
- Media tile: "Pilih dari galeri" saat kosong, "Ganti dari galeri" saat berisi, tombol `G` saat tile fokus. Picker tidak mengunggah; unggah tetap lewat tile.
- Buang memindahkan ke Sampah dengan toast "Urungkan". Tanpa pengosongan otomatis.
- Hapus permanen dan Kosongkan Sampah (D32) juga berlaku untuk media yang dipakai job; dialognya menyebut job yang terdampak. Media Karakter Tersimpan dan media yang sedang dipakai job berjalan dilewati dengan alasan, misalnya "Sedang dipakai JOB 012".
- Di job yang medianya dihapus, slot input kosong dan gambarnya ditandai "Dihapus". Menyalin dan menyunting tetap bisa; buat ulang blok dan Generate gambar tidak. Mengunggah file yang sama memulihkannya.
- Pesan kosong: belum ada unggahan, dan tidak ada yang cocok dengan pencarian.

### Kelompok gambar

Ditambahkan 2026-12-31 (D50).

- Tiga kelompok: **Identitas**, **Outfit**, dan **Pose**. Satu gambar boleh masuk lebih dari satu. Video tidak dikelompokkan.
- **Otomatis**, dari semua job termasuk yang gagal atau diarsipkan:

  | Kelompok | Sumber |
  |---|---|
  | Identitas | gambar Identitas di Composer, gambar input Karakter, foto karakter Motion, sumber Karakter Tersimpan, hasil generate Sheet dan Base Karakter |
  | Outfit | gambar yang dipetakan sebagai Outfit di Composer, Foto outfit yang dipakai atau dihasilkan (D37) |
  | Pose | gambar yang dipetakan sebagai Pose di Composer, Panduan pose yang dipakai atau dihasilkan (D37) |

  Gambar yang menjadi Identitas di suatu job tidak mendapat Outfit atau Pose dari job itu. Gambar akhir Composer, hasil Reverse, dan input Reverse tidak dikelompokkan. Kalau job dihapus permanen, kelompok otomatis dari job itu ikut hilang.
- **Manual**, hanya di halaman Galeri: chip kelompok di panel pratinjau. Sekali diubah, pilihan itu terkunci (termasuk bila dikosongkan) dan job berikutnya tidak menambah apa pun. `Kembali ke otomatis` membukanya.
- **Pilihan banyak:** klik chip hanya menambah atau melepas kelompok itu, tanpa menyentuh kelompok lain. Chip yang dimiliki sebagian gambar tampil setengah aktif, dan klik pertama menambahkannya ke semua.
- **Filter:** deret kedua `Semua kelompok · Identitas · Outfit · Pose · Tanpa kelompok`, bisa digabung dengan filter jenis. Video hanya tampil saat filter kelompok `Semua`.
- **Picker** langsung tersaring menurut peran slot:

  | Slot | Filter awal |
  |---|---|
  | Karakter, foto karakter Motion | Identitas |
  | Composer | peran slot menurut pemetaan saat itu, didahulukan Identitas, lalu Outfit, lalu Pose |
  | Foto outfit, Panduan pose | Outfit, Pose |
  | Reverse, dan slot Composer yang hanya Latar/Cahaya | Semua |

  Bila kelompok awalnya kosong, picker mulai dari `Semua`.

### Frame dari video Galeri

Ditambahkan 2026-12-31 (D50).

- Memilih video di picker slot gambar membuka **pemilih frame** yang sama dengan impor video ([Impor dari URL](#impor-dari-url)).
- Frame terpilih disimpan sebagai gambar baru di Galeri (dedupe tetap berlaku) dan langsung mengisi slot. Videonya tetap utuh. Gambar baru itu belum punya kelompok sampai dipakai job atau ditandai manual.
- Membatalkan pemilih frame kembali ke picker.
- Halaman Galeri tidak punya tombol ambil frame tersendiri.

### Modal pratinjau

- Klik thumbnail di mana pun membuka modal yang sama. Foto bisa diperbesar sampai 8× dengan tombol, roda mouse, cubit, klik ganda, atau tombol `+`, `-`, dan `0`, lalu digeser.
- Di job, modal menelusuri semua medianya tanpa ganda, yaitu foto atau video referensi lalu hasil generate: panah di layar, tombol panah keyboard, geser jari, atau deret thumbnail. Setelah yang terakhir kembali ke yang pertama. Kartu job menelusuri thumbnail yang tampil di kartu.
- Foto di slot input dan Galeri dibuka sendiri, tanpa penelusuran.

## Impor dari URL

Ditambahkan 2026-12-13 (D23). Rencana: [URL-IMPORT-PLAN.md](URL-IMPORT-PLAN.md).

- Tiap slot media di Karakter, Composer, Motion, dan Reverse menerima URL postingan (Instagram, TikTok, Pinterest, Facebook, X, YouTube, atau situs lain yang didukung yt-dlp) lewat tombol **Dari URL** atau ⌘V/Ctrl+V URL ke slot. Hasilnya masuk Galeri seperti unggahan biasa, dengan URL sumber tanpa parameter pelacak (`si`, `igsh`, `utm_*`, dan sejenisnya).
- Carousel membuka pemilih item; satu item per slot. Item video di slot gambar membuka pemilih frame; item gambar dinonaktifkan di slot video.
- Video lebih dari 15 detik, dari URL maupun file, membuka **pemilih titik mulai**: jendela 15 detik digeser di timeline, bisa diputar, default 0:00, presisi per frame. Potongannya disimpan sebagai H.264 tanpa audio.
- Video di slot gambar, dari URL maupun file, membuka **pemilih frame**; frame terpilih disimpan sebagai gambar.
- Progres tampil di slot (membaca postingan → mengunduh → memotong) dengan tombol Batal. Postingan privat, butuh login, lebih dari 10 menit, atau lebih dari 300 MB ditolak dengan pesan dan saran mengunduh manual.
- yt-dlp diunduh sekali setelah izin user (~40 MB); versinya tampil di Pengaturan dengan tombol Perbarui dan Hapus.

## Generate gambar

Ditambahkan 2026-12-13 (D22). Rencana: [IMAGEGEN-PLAN.md](IMAGEGEN-PLAN.md). Pilihan mesin ComfyUI ditambahkan 2026-12-28 (D45), dan bisa dipilih per job sejak 2026-12-29 (D48).

- Prompt Karakter (Base, Sheet), Composer (tiap varian), dan Reverse bisa dibuat menjadi gambar **hasil akhir** lewat mesin pilihan user. Motion tidak.
- **Mesin:** Codex `$imagegen` (gpt-image-2, bawaan) atau ComfyUI milik user lewat alamatnya. App tidak pernah berpindah mesin sendiri. Mesin bawaan dan alamat ComfyUI diatur di Pengaturan. Bila alamat ComfyUI terisi, mesin bisa dipilih per job di menu tombol Generate sampai halaman dimuat ulang. Alamat ComfyUI tidak bisa diganti selama masih ada gambar yang dibuat di sana.
- **Syarat Codex:** versi ≥ 0.175.0 dengan login ChatGPT berpaket berbayar.
- **Syarat ComfyUI:** server berjalan dengan file FLUX.2 Klein 4B. Workflow bawaan menerima paling banyak 4 foto; prompt dengan foto lebih banyak ditolak sebelum ada yang dikirim. Ukuran gambar sekitar 1 megapiksel mengikuti rasio yang tertulis di prompt, atau bentuk foto pertama bila tidak tertulis. Workflow buatan sendiri belum tersedia.
- Runner analisis job boleh apa saja.
- **Pemicu Generate.** Di desktop, tombol **Generate gambar** ada di samping Salin pada tiap kartu prompt. Lewat [MCP untuk Codex](#mcp-untuk-codex), Generate menunggu persetujuan user di dialog lokal. Dialog menunjukkan mesin, prompt, rasio, dan urutan lampiran, serta alamat tujuan bila lewat ComfyUI. Analisis dan penyuntingan prompt tidak memicu Generate otomatis.
- **Rasio (D28):** gambar Karakter dan Composer mengikuti rasio output di prompt, tanpa pilihan di tombol. Untuk Reverse, rasio dipilih di tombol, yaitu Otomatis (default), 1:1, 4:5, 5:4, 3:4, 4:3, 2:3, 3:2, 9:16, atau 16:9. Selain Otomatis, rasio ditambahkan sebagai satu kalimat di awal prompt yang dikirim; teks prompt untuk Flow tidak berubah.
- **Yang dikirim:** teks panel saat ini (termasuk editan) dan lampiran yang sama dengan panduan lampiran Flow, berurutan. Instruksi edit dari job Reverse lama dikirim bersama gambar asli.
- **Hasil:**
  - Satu gambar per permintaan Generate. Generate ulang menambah hasil.
  - Hasil tampil sebagai deret thumbnail di bawah kartu prompt, dengan pratinjau yang sama dengan Galeri.
  - Hasil bisa diunduh sebagai file asli, dengan nama job + jenis prompt + nomor.
- **Proses:**
  - Generate berjalan di latar dengan status dan tombol Batal. Codex mengerjakan paling banyak 2 gambar bersamaan, ComfyUI satu; sisanya antre. Membatalkan hanya menghentikan pekerjaan milik app di ComfyUI.
  - Timeout 6 menit untuk Codex dan 15 menit untuk ComfyUI.
  - Bila gagal, kartu menampilkan "Generate gagal" beserta alasan dari mesinnya bila ada, dan saran untuk mencoba lagi nanti. Bila kuota habis, pesannya menyebut kuota dan waktu terisi lagi bila Codex memberitahukannya.
- **Galeri:** hasil masuk dengan filter "Hasil generate" dan bisa dipakai di slot input. Detail hasil menyebut mesin dan modelnya, serta menautkan ke job dan prompt asalnya. Membuang hasil memindahkannya ke Sampah.
- **Riwayat:** kartu job menampilkan thumbnail hasil terbaru dan jumlah hasil.
- **Data per hasil:** teks prompt persis yang dikirim, urutan lampiran, rasio, versi Codex, model, waktu, dan durasi.
- **Pengaturan → Generate gambar:**
  - Pilihan mesin bawaan dan kolom alamat ComfyUI, peringatan bahwa foto dikirim ke alamat itu dan tersimpan di sana, serta catatan bahwa hasilnya cocok untuk draf pakaian dan latar, wajah biasanya tidak sama dengan foto referensi, dan pose atau tangan bisa salah.
  - Status otomatis. Codex: terpasang, versi cukup, dan jenis login. ComfyUI: bisa dihubungi, serta file model dan node yang belum ada. Dicek saat app mulai dan saat Pengaturan dibuka; ComfyUI yang belum siap dicek lagi saat user kembali ke jendela app.
  - Tombol **Uji generate** opsional; lewat Codex memakai kuota.
  - Saklar untuk menyembunyikan fitur.
  - Login API key dan paket ChatGPT Free ditandai "tidak tersedia". Bila paketnya tidak terbaca, Generate tetap bisa dicoba.
  - Bila status bermasalah, tombol di job nonaktif dengan alasan dan tautan ke Pengaturan.
  - Generate yang ditolak memperbarui status.

## MCP untuk agent

Codex, Claude Code, Antigravity, dan OpenCode (D26) memakai backend lokal yang sama dengan desktop, termasuk saat jendela desktop ditutup. Lihat [panduan setup](MCP-SETUP.md) dan [rincian pengujian](MCP-PLAN.md#pengujian-mcp).

- **Pemasangan.** Pengaturan → MCP (desktop) menyediakan prompt pasang dan perintah per agent dengan lokasi instalasi yang sudah terisi.
- **Cakupan.** Agent bisa mengunggah atau memakai ulang media dari Galeri, mengimpor media dari URL, menjalankan Karakter, Composer, Motion, dan Reverse, memeriksa status, membatalkan job, serta membaca dan menyunting hasil. Cakupan juga meliputi Karakter Tersimpan, Riwayat, Arsip, Sampah, pengaturan, dan operasi desktop yang tersedia di platform tersebut. Agent juga bisa melihat, menyaring, dan mengubah [kelompok gambar](#kelompok-gambar), termasuk mengembalikannya ke otomatis (D50).
- **Data bersama.** Job, media, prompt, hasil edit, dan gambar hasil Generate dari agent dan desktop tersimpan di data lokal yang sama. User bisa memulai dari satu antarmuka dan melanjutkan dari yang lain.
- **Generate gambar.** Agent hanya menjalankan Generate atau uji Generate yang memakai kuota saat user memintanya secara eksplisit. Hasilnya masuk ke Galeri dan Riwayat job yang sama.
- **Konfirmasi administratif.** Tindakan administratif memerlukan konfirmasi user sebelum dijalankan, termasuk hapus permanen, perubahan pengaturan runner atau koneksi, dan pemasangan update. User bisa meninjau dan mengonfirmasi tindakan saat jendela desktop ditutup. API key dikelola secara lokal dan ditampilkan dalam bentuk tersamar.

## Aturan prompt

- Modul prompt adalah fork dari skill sumber di [`reference/source-skills/`](reference/source-skills/), disimpan berversi di repo, bebas dari aturan khusus Hermes.
- Aturan konteks-spesifik dihapus dari semua modul: Hijab Harmony, "pinned hijab", "She/Woman" hardcoded. Kata ganti subjek berasal dari analisis gambar.
- Aturan keamanan tetap dan tidak bisa diubah dari UI: subjek manusia dewasa; tidak menyebut/menebak identitas orang nyata; berpakaian lengkap; hewan dalam kondisi aman. Penolakan dari runner ditampilkan beserta alasannya.

## Urutan pengerjaan

1. Repo + `docs/PRD.md` + `docs/DECISIONS.md` + `AGENTS.md`. ✅
2. **Spike runner** — kelima runner menerima 1 gambar dan mengembalikan JSON valid sesuai skema; termasuk membuktikan Antigravity menerima gambar. **Selesai** — kelimanya lulus; Antigravity lewat ACP.
3. `src/core` — adapter runner, modul prompt, skema JSON, ekstraksi frame.
4. UI — diawali sesi `impeccable` (`init` + `concept-seed`, patokan: workspace kerja), lalu build.
5. Pengujian — fake CLI + unit test; golden set manual 2–3 foto per menu sebelum rilis.

## Selesai v1 bila

- Kelima runner lolos tes vision.
- Keempat menu menghasilkan prompt yang lolos validasi skema untuk tiap golden set, dan hasilnya setara atau lebih baik dari output skill sumber.
- Seluruh unit test, typecheck, dan lint hijau.
