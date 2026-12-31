# Keputusan

Keputusan yang sudah final. Mengubah salah satunya butuh persetujuan pemilik proyek; tambahkan entri baru yang menggantikan entri lama, bukan menyunting diam-diam.

## D1 — Local-first
App berjalan di komputer user (`localhost`). Agent CLI hanya ada di mesin user, jadi server yang menjalankannya harus lokal. Ditolak: web di-host + bridge lokal (rumit: pairing, CORS, keamanan); server menjalankan CLI dengan akun pemilik untuk semua user (langganan agent bersifat personal, biaya ditanggung pemilik).

## D2 — TanStack Start + `src/core` bebas framework
*Bagian kulit desktop digantikan oleh D17.*
App interaktif di localhost: tanpa SEO, tanpa RSC, state client berat. TanStack Start (Vite) memberi routing/server function yang type-safe dan lebih dekat ke SPA bila nanti dibungkus desktop. Logika inti di `src/core` tanpa import framework supaya kulit bisa diganti. Ditolak: Next.js (keunggulannya — RSC, konten — tak terpakai); Tauri/Rust, Electron, Rune, React Native untuk v1 (Rust belum terpasang; masalah `PATH` app GUI macOS; codesign; mobile tetap tak bisa menjalankan CLI). Kulit desktop dievaluasi setelah v1.

## D3 — Runner = agent CLI milik user atau API kompatibel OpenAI
Analisis dijalankan lewat salah satu dari lima adapter: Claude Code, Codex, OpenCode, Antigravity, atau endpoint Chat Completions kompatibel OpenAI dengan key milik user. Tidak ada SDK provider spesifik (mis. Anthropic SDK) di app — provider lain masuk lewat koneksi API kompatibel OpenAI. Chat Completions dipilih ketimbang Responses API karena paling luas didukung pihak ketiga.

## D4 — CLI dijalankan dalam mode cetak, terkunci
*Digantikan oleh D14.*
Tiap agent punya adapter mode cetak sendiri. CLI dipanggil tanpa tool, sandbox read-only, di folder sementara per job. ACP (Agent Client Protocol) dievaluasi nanti.

## D5 — Output terstruktur, prompt dirakit app
Runner mengembalikan JSON per slot sesuai skema; app merakit prompt final. Ini yang memungkinkan edit per blok, regenerate per slot, dan validasi yang sama di semua runner.

## D6 — Skill di-fork ke repo
Skill sumber disalin apa adanya ke `docs/reference/source-skills/` sebagai acuan; modul prompt app adalah fork yang diadaptasi dan berversi. App tidak membaca skill dari luar repo saat runtime.

## D7 — Composer menyatukan Matching, Outfit, Background, Pose
Keempatnya adalah pemetaan slot → gambar yang berbeda; menu tampil sebagai preset satu Composer. Karakter dan Motion tetap menu sendiri karena bentuk input/output-nya berbeda.

## D8 — Aturan konteks-spesifik dihapus
Hijab Harmony, "pinned hijab", dan kata ganti "She/Woman" hardcoded dihapus dari semua modul. Yang dipertahankan hanya aturan generik (Lock/Copy per slot, kontrak konsistensi Base↔Sheet, kain bergerak mengikuti gerak) dan aturan keamanan.

## D9 — Video lewat grid frame
*Bagian ffmpeg sistem digantikan oleh D17 untuk app desktop. Bagian 'lebih panjang ditolak' digantikan oleh D23.*
Tidak ada runner yang andal menerima video. ffmpeg mengambil 9 frame → grid 3×3. Video maks 15 detik; lebih panjang ditolak, tidak dipotong otomatis. v1 memakai ffmpeg sistem; bundling sidecar ditunda sampai distribusi.

## D10 — Penyimpanan lokal
SQLite + folder data app. API key di file `0600` atau env, tidak pernah ke browser, log, atau riwayat. macOS Keychain ditunda.

## D11 — Tanpa integrasi Google Flow
*Bagian "app berhenti di prompt" digantikan oleh D22; larangan integrasi Flow tetap.*
App berhenti di prompt yang bisa disalin plus panduan urutan lampiran. Tidak memakai `flowkit` atau API Flow.

## D12 — Arah mode hosted (belum dibangun)
Bila nanti di-host: hanya runner API yang aktif, runner CLI disembunyikan, key disimpan di browser user, bukan di server.

## D13 — Dokumentasi keputusan
Satu file ini, bukan folder ADR per keputusan.

## D14 — CLI dijalankan non-interaktif tanpa tool; Antigravity lewat ACP (menggantikan D4)
*D22 menambah satu pengecualian: mode generate Codex hanya menyalakan `image_gen.imagegen`.*
Spike runner (Desember 2026) membuktikan dua hal yang bertentangan dengan D4. Pertama, mode cetak `agy` menolak blok gambar, dan `@path` hanya jalan bila tool `read_file` diizinkan; satu-satunya jalur gambar tanpa tool adalah `agy acp`. Kedua, Claude Code, OpenCode, dan Antigravity tidak punya sandbox OS read-only. Maka: tiap runner CLI dijalankan non-interaktif dengan semua tool dimatikan, di folder sementara kosong per job yang dihapus setelahnya, dengan timeout. Sandbox OS dipakai bila runner menyediakannya. Antigravity memakai ACP (JSON-RPC lewat stdio) dan tanpa skema native, jadi JSON-nya dijaga oleh prompt plus validasi app dengan 1× retry. Ditolak: menunda Antigravity dari v1. Bukti: `spike/results/`.

## D15 — Pilihan produk modul prompt v1
*Arti level intensitas dan isi level 0 diganti D38; default tetap level 2.*
Diputuskan pemilik setelah modul prompt selesai (2026-12-07). Karakter: *intensity knob* memakai default skill sumber, level 2; level 0–3 tetap bisa dipilih. Karakter menerima hewan spesies apa pun memakai template hewan; field `animal.quadruped` memilih klausa anatomi supaya hewan bukan berkaki empat tidak diberi "four paws". Motion: foto karakter wajib di UI sesuai PRD; mode tanpa foto anchor di `src/core` tidak dipakai di v1. Ditolak: default level 0, dan menolak hewan bukan berkaki empat.


## D16 — Batas 80 kata per blok Composer dan Motion
Disetujui pemilik 2026-12-07. Composer dan Motion mengikuti batas 80 kata per blok: instruksi analisis meminta frasa ringkas dengan anggaran kata per field, dan perakitan memangkas detail sekunder secara deterministik serta memberi peringatan dalam bahasa Indonesia bila batas terlampaui. Referensi sumber dan atribusi kunci/salin dipertahankan.

## D17 — Menu Reverse dari dua skill sumber berlisensi MIT
*Bagian keluaran (Replika dan Template gaya) digantikan oleh D47.*
Disetujui pemilik 2026-12-09. Menu Reverse membalik satu gambar menjadi prompt **Replika** dan **Template gaya**. Modulnya diturunkan dari `image-2-reverse-prompt` (lusouldepth-ai, MIT; pemisahan style DNA dan isi, placeholder, tipografi) dan `image-reverse-prompt` (Toshio0o, MIT; klasifikasi, metadata berlapis, gerbang verifikasi), diarsipkan apa adanya beserta LICENSE-nya. v1 mencakup foto, poster, dan kolase; storyboard menyusul, character sheet ditangani menu Karakter. Batas 80 kata per blok (D16) tidak berlaku untuk Reverse karena prompt poster memerlukan teks persis dan layout. Ditolak: `LunarXuan/image-prompt-reverse` (GPL-3.0; modul turunan bisa ikut terikat GPL bila app dibagikan) dan `sandmrk/aiartgallery-image-reverse-prompt` (terlalu besar dan berfokus pada gaya dinasti Tiongkok).

## D17 — Kulit desktop Electron; dibagikan lewat installer (menggantikan bagian desktop D2 dan bagian ffmpeg D9)
Disetujui pemilik 2026-12-10. App didistribusikan sebagai "Character Prompt Studio" untuk macOS, Windows, dan Linux. Electron dipilih karena seluruh backend sudah Node (spawn CLI, `node:sqlite`, `sharp`) dan Electron membawa Node sendiri; `src/core` tidak berubah kecuali penyesuaian lintas OS. Server TanStack Start dijalankan di proses utama Electron dan dilayani lewat skema `app://` tanpa membuka port. ffmpeg/ffprobe (build LGPL) dibundel per platform, menggantikan "ffmpeg sistem" di D9; mode web tetap memakai ffmpeg sistem. Agent CLI tetap milik user: app membaca `PATH` dari login shell, dan user bisa mengisi path CLI manual. Folder data tetap `~/.prompt-studio`. Build per OS lewat CI; installer macOS ditandatangani + dinotarisasi, installer Windows ditandatangani. Ditolak: Tauri (perlu Rust + sidecar Node, tiga webview berbeda), NW.js/Neutralino/Electrobun (tooling lebih lemah atau backend harus pindah ke Bun), launcher browser (tidak terasa seperti app). Rencana: [DESKTOP-PLAN.md](DESKTOP-PLAN.md).

## D18 — Auto-update tanpa tanda tangan Apple: updater macOS sendiri, manifest bertanda tangan Ed25519 (mengubah tahap 7 rencana desktop)
Disetujui pemilik 2026-12-10; asumsinya dibuktikan prototipe 2026-12-11. App desktop memperbarui diri dari GitHub Releases. Windows (NSIS) dan Linux AppImage memakai `electron-updater`. macOS memakai updater sendiri karena Squirrel.Mac menolak app tanpa Developer ID: app mengunduh `.zip`, mengekstraknya dengan `ditto` di volume yang sama, memeriksa bundle ID, versi, dan `codesign --verify`, lalu skrip pembantu menukar bundle setelah app keluar (dengan cadangan dan rollback) dan membuka ulang. Versi yang gagal dipasang diingat supaya tidak dicoba ulang terus. `.deb`, pengguna non-admin, dan app yang dijalankan dari luar folder yang bisa ditulis hanya mendapat notifikasi + tautan unduh. Setiap rilis membawa `update-manifest.json` (versi, nama file, ukuran, SHA-256 per platform; SHA-256 karena itu digest yang dilaporkan GitHub per aset, jadi yang dicek saat menandatangani sama dengan yang dicek app) yang ditandatangani Ed25519. Kunci privat hanya ada di Mac pemilik (Keychain, cadangan di password manager), tidak di repo atau GitHub Secrets; app menyimpan daftar kunci publik tepercaya supaya kunci bisa dirotasi. Pembaruan yang manifest-nya tidak bertanda tangan sah ditolak di semua platform, dan versi lebih rendah tidak pernah dipasang. Selama 0.x, pembaruan pra-rilis diikuti secara default. Syaratnya, bundle macOS ditandatangani ad-hoc utuh (`mac.identity: "-"`, tanpa hardened runtime): tanpa itu macOS menyebut app hasil unduhan "damaged" tanpa *Open Anyway*. Pemasangan pertama tetap butuh *Open Anyway*; pembaruan berikutnya tidak, karena file yang diunduh app tidak diberi karantina. Ditolak: menunggu Apple Developer ID (biaya tahunan; ditunda, bukan dibatalkan), mengandalkan identitas ad-hoc untuk Squirrel.Mac (identitas berubah tiap build sehingga ditolak), kunci di GitHub Secrets (siapa pun yang bisa mengubah workflow bisa ikut menandatangani), checksum saja tanpa tanda tangan (akun GitHub yang dibobol cukup untuk menyusupkan pembaruan). Rencana dan hasil prototipe: [AUTO-UPDATE-PLAN.md](AUTO-UPDATE-PLAN.md).

## D19 — Reverse: ubah per bagian menggantikan toggle placeholder (mengubah bagian Reverse di D17 dan PRD §4)
*Digantikan oleh D47.*
Disetujui pemilik 2026-12-11, untuk dicoba di branch `feat/reverse-parts`; di-merge hanya bila hasilnya lebih baik dari toggle. Setelah prompt jadi, user mengubah Template gaya per bagian: subjek, pose per kemunculan, tiap item outfit, latar, tiap elemen (`panel`, `prop`, `figure`, `scenery`, `graphic`), tiap teks, dan arahan template, masing-masing dengan mode Pertahankan, Placeholder, Tulis sendiri, atau Hapus. Mode yang tersedia bergantung pada jenis bagiannya: `graphic` hanya Pertahankan/Hapus, `figure` dan `scenery` tanpa Placeholder, pose tanpa Hapus, dan teks merek tanpa Pertahankan kecuali "Merek di gambar milik saya" aktif. Replika tidak terpengaruh. Toggle Outfit/Latar/Teks dan dropdown karakter tersimpan dihapus dari UI; "Merek di gambar milik saya" tetap karena memengaruhi Replika. Mode awal meniru default lama. Subjek boleh tidak ada (memperbaiki `[SUBJECT]` di gambar tanpa subjek). Satu bagian bisa punya beberapa lokasi, dan satu perubahan berlaku di semua lokasi. Prompt tetap dirakit app (D5): mengubah bagian tidak memanggil runner. Teks bebas bagian deskriptif dirapikan runner menjadi frasa Inggris lewat JSON satu field, dan teks poster masuk apa adanya. Selain Template, app menulis instruksi edit untuk tombol Edit di Flow, berisi perubahan saja. Instruksi edit dihitung terhadap gambar asli: bagian dengan mode Pertahankan tidak menghasilkan instruksi; sorotan Template tetap dibanding bawaan template. Instruksi edit baru muncul setelah user mengubah setidaknya satu bagian dari bawaannya. Input mendapat "Arahan untuk agent" (instruksi analisis, tidak masuk prompt), terpisah dari "Arahan template". Ditunda: mode Gambar (`@image_N`), dan karakter tersimpan sebagai mode subjek. Klik bagian di gambar dibangun setelah spike bounding box lolos, hanya untuk runner Claude Code dan Codex (lihat `spike/bbox/results.md`). Ditolak: runner merakit seluruh prompt (tidak deterministik, merusak instruksi edit), dan toggle hidup berdampingan dengan panel (dua kontrol untuk hal yang sama). Rencana: [REVERSE-PARTS-PLAN.md](REVERSE-PARTS-PLAN.md).

## D20 — Aturan realisme bersama menggantikan realism tail skill sumber (mengubah D6 untuk tail dan kamera sheet)
*Raw mobile di Motion dengan kamera diam diubah D49.*
Disetujui pemilik 2026-12-12. Realism tail Karakter, Composer, dan Motion tidak lagi disalin kata per kata dari skill sumber, tetapi dirakit dari satu modul `src/core/prompt/realism.ts`: isyarat tekstur per permukaan (kulit, hewan, kain), isyarat tangkapan kamera per gaya dan media (foto/video), lalu daftar *Avoid* untuk kegagalan khas hasil generatif (kulit seperti lilin, kilap plastik, detail terlalu tajam, tampilan render CGI; video menambah wajah berubah bentuk, tungkai bergetar, gerak melayang). Alasannya: model generatif lebih patuh pada isyarat positif yang konkret daripada label abstrak seperti "no-AI look" dan kalimat negasi. Di Karakter, daftar Avoid masuk blok `[Negative: ...]` yang kini juga dipakai subjek manusia; di Composer dan Motion menjadi kalimat terakhir. Kamera sheet Karakter tidak lagi memakai "3D character turnaround photogrammetry … hyper-realistic … 8k" dan layout "digital human lookdev model sheet": sheet menjadi foto referensi studio berlampu datar, karena kata-kata itu mendorong kulit seperti render CG. Label panel dan susunan layout tetap. Swap kata untuk filter Flow (termasuk `skin surface with visible pores` → `high-resolution details` di Composer) sengaja dibiarkan apa adanya. Tujuannya kualitas hasil, bukan menyamarkan asal-usul: app tidak menyentuh watermark atau metadata provenance. Isyarat kulit ditambah sedikit asimetri wajah alami dan beberapa helai rambut lepas. Field `skinTexture` Karakter boleh null dan klausa yang meminta kulit rata atau halus dibuang, karena bertabrakan dengan tail. Celana outfit netral sheet disebut berbahan jersey halus agar tidak ikut di-render ber-rib. Uji awal job 089 (photo-style, intensitas 3): tekstur kain dan kulit membaik, wajah dan rambut masih terlalu rapi; uji A/B sheet 3/4-panel terhadap `main` belum dilakukan.

## D21 — Galeri media: dedupe hash dan Sampah (aturan hapus permanen diganti D32)
Disetujui pemilik 2026-12-12. Semua unggahan (gambar dan video) tampil di halaman Galeri dan bisa dipakai ulang di slot input lewat picker, tanpa mengunggah lagi. Unggahan didedupe dengan SHA-256 isi file: satu isi file = satu entri; unggah ulang memakai entri lama, memperbarui waktu terakhir dipakai, dan mengeluarkannya dari Sampah. Duplikat lama digabung lewat migrasi sekali jalan (cadangan `studio.sqlite` dulu) yang mempertahankan entri tertua dan mengarahkan ulang semua rujukan: input job, `uploads` di job, dan `sourceUpload` Karakter Tersimpan. Membuang media hanya memindahkannya ke Sampah (bisa diurungkan dan dipulihkan); hapus permanen hanya untuk media yang tidak dirujuk job atau Karakter Tersimpan mana pun, sehingga Riwayat tidak pernah kehilangan gambarnya. Tidak ada pengosongan otomatis. Arsip job tidak memengaruhi Galeri. Ditolak: hapus permanen untuk media yang dirujuk (merusak Riwayat), gabung duplikat di tampilan saja (aturan Sampah dan "dipakai di" harus menangani duplikat selamanya), dan unggah dari dalam picker (dua jalur unggah). Rencana: [GALLERY-PLAN.md](GALLERY-PLAN.md).

## D22 — Generate gambar lewat Codex `$imagegen` (mengubah D11 dan D14)
*Bagian pilihan rasio digantikan oleh D28 untuk Karakter dan Composer. Bagian "Generate selalu lewat Codex" digantikan oleh D45.*
Disetujui pemilik 2026-12-13 setelah sesi grilling dan spike (`spike/results/codex-imagegen.md`). App bisa membuat gambar **hasil akhir** dari prompt Karakter, Composer, dan Reverse lewat Codex CLI milik user. Model gambarnya gpt-image-2. Flow menjadi opsional. Motion tidak mendapat fitur ini karena keluarannya video. Bagian D11 "app berhenti di prompt" dicabut; larangan integrasi atau API Google Flow tetap berlaku. D14 mendapat satu pengecualian: adapter Codex punya mode generate terpisah yang hanya menyalakan tool `image_gen.imagegen`. Mode itu memakai flag dan katalog ter-patch yang sama dengan mode analisis plus `tool_mode: "direct"`, `--ephemeral`, `--sandbox read-only`, dan `--output-schema` untuk status. Mode analisis tetap tanpa tool sama sekali. Generate selalu lewat Codex, apa pun runner analisisnya, dan hanya dipicu tombol manual per prompt. Prompt dikirim persis seperti teks panel, lampiran dikirim berurutan lewat `-i`, dan tidak ada fork prompt per model. Satu-satunya tambahan adalah kalimat rasio di awal bila user memilih rasio selain Otomatis, karena tool selalu memakai `size: "auto"`. Hasil tidak muncul di stream `--json`. App mengambil file dari `$CODEX_HOME/generated_images/<thread_id>/`, menyalinnya ke folder data, lalu menghapus folder thread itu. Hasil masuk job dan Galeri (D21) sebagai media "hasil generate". Generate ulang menambah hasil, tidak menimpa. Fitur butuh Codex ≥ 0.175.0 dengan login ChatGPT berpaket berbayar. Login API key dan paket Free tidak mendapat tool gambar dari Codex, jadi tidak ada tagihan per gambar. App tidak membaca `auth.json`. Paket Free baru ketahuan lewat Uji generate atau generate pertama. Ditunda: iterasi edit dari hasil generate. Ditolak: generate otomatis setelah prompt jadi (memotong kuota tanpa diminta); menyalakan tool gambar di mode analisis (melonggarkan D14 untuk semua job); varian prompt khusus gpt-image-2 (dua versi prompt per menu). Rencana: [IMAGEGEN-PLAN.md](IMAGEGEN-PLAN.md).

## D23 — Impor media dari URL postingan lewat yt-dlp; potongan 15 detik dipilih user (mengubah D9)
Disetujui pemilik 2026-12-13 setelah sesi grilling dan spike (`spike/results/social-url.md`). Slot media Karakter, Composer, Motion, dan Reverse menerima URL postingan, lewat tombol "Dari URL" atau ⌘V/Ctrl+V URL ke slot. Galeri tidak mendapat tombol impor sendiri. URL http(s) apa pun diterima, dan yt-dlp yang menentukan apakah bisa diunduh. Spike membuktikan video Instagram, TikTok, Pinterest, dan Facebook, serta foto dan carousel Instagram dan pin gambar Pinterest, bisa diunduh tanpa login. Video YouTube juga terbukti lewat UI (2026-12-14): video 98 detik 1920×1080 dipotong jadi 15 detik. Gambar diambil dari thumbnail di metadata (`--ignore-no-formats-error --skip-download --write-thumbnail`), karena unduhan biasa menolak postingan tanpa video. Video diminta sebagai satu file berisi video (tanpa penggabungan) dengan H.264 diutamakan, karena ffmpeg bawaan tidak bisa men-decode AV1 yang dipakai Facebook untuk stream video-saja. Tidak ada cookie atau login di v1: postingan privat atau yang diblokir login ditolak dengan pesan jelas. URL ditolak sebelum diunduh bila metadata menyebut durasi lebih dari 10 menit atau ukuran lebih dari 300 MB. Timeout unduhan 2 menit, dan user bisa membatalkan. Carousel membuka pemilih item, satu item per slot. Hanya item terpilih yang diunduh. Jenis file ditentukan dari isinya, bukan ekstensi, karena Instagram menyajikan JPEG dengan nama `.heic`. Galeri menyimpan URL sumber beserta titik mulai atau detik frame, tanpa nama akun dan caption. Parameter pelacak dan berbagi (`si`, `igsh`, `fbclid`, `utm_*`, `s`/`t` di X, dan sejenisnya) dibuang dari URL sebelum diimpor.

Bagian D9 "lebih panjang ditolak" diganti: video lebih dari 15 detik, dari URL maupun file lokal, membuka pemilih titik mulai dengan jendela 15 detik tetap, default 0:00, dan presisi per frame. Potongan dibuat di UI dengan WebCodecs lewat Mediabunny (MPL-2.0): di-encode ulang ke H.264 kualitas tinggi resolusi asli tanpa audio, lalu diunggah sebagai media baru; file aslinya dibuang. Encoder H.264 berasal dari Chromium/OS, jadi build ffmpeg LGPL (D17) tidak perlu encoder video; build hanya ditambah muxer MP4 sebagai pengaman bagi yt-dlp. App tetap tidak memotong otomatis. Video ≤15 detik masuk seperti sebelumnya. Video, dari URL maupun file lokal, yang dimasukkan ke slot gambar membuka pemilih frame dengan scrubber yang sama. Frame terpilih diambil di UI dengan cara yang sama dan disimpan sebagai JPEG resolusi asli. Reverse tetap hanya menerima gambar.

yt-dlp tidak dibundel. App mengunduhnya dari GitHub Releases resmi saat impor URL pertama, setelah user menyetujui dialog, ke `<folder data>/bin`. Tanda tangan GPG `SHA2-256SUMS.sig` diverifikasi dengan kunci publik yt-dlp yang disematkan di app, lalu SHA-256 binary dicocokkan. Binary yang gagal verifikasi ditolak. App mengecek versi baru paling sering sekali sehari, saat impor pertama hari itu, dan bila ekstraksi gagal: perbarui lalu coba ulang sekali. Tidak ada pengecekan di latar belakang. Pengaturan menampilkan versi yt-dlp dengan tombol Perbarui dan Hapus. Mode web memakai yt-dlp sistem bila ada, dan kalau tidak, jalur unduh yang sama. Di mode hosted (D12), fitur ini disembunyikan, karena server yang di-host akan cepat diblokir platform.

Ditolak: gallery-dl (gagal di Instagram tanpa login dan berlisensi GPL-2; yt-dlp sudah cukup untuk gambar); membundel yt-dlp di installer (yt-dlp cepat usang ketika platform berubah, sehingga fitur akan rusak sampai rilis app berikutnya); membaca cookie browser di v1 (data sensitif; bisa menyusul sebagai opt-in); multi-pilih item carousel (harus menebak slot tujuan); potong tanpa encode ulang (stream copy; dicoba dulu, tapi keyframe video uji berjarak 5–8 detik sehingga titik mulai terlalu kasar); encoder H.264 di build ffmpeg (encoder OS berbeda per platform dan tidak andal di Linux; libopenh264 hasil kompilasi sendiri tidak tercakup lisensi paten Cisco); WebM VP9 (belum pasti diterima Flow); menyimpan file asli plus titik mulai (mengubah pipeline D9 dan tampilan Riwayat); catatan hak cipta di UI. Encoder WebCodecs terbukti di macOS (spike putaran 5); Windows dan Linux dicek di CI sebelum UI-nya di-merge. Rencana: [URL-IMPORT-PLAN.md](URL-IMPORT-PLAN.md).

## D24 — Satu backend desktop lokal untuk jendela dan MCP (mengubah lokasi backend di D17)

Disetujui pemilik saat memulai tahap 2 MCP. Desktop dan Codex di komputer yang sama memakai satu worker lokal per folder data. TanStack Start, Service, SQLite, media, dan kontrol pembatalan berada di worker. Electron tetap menyajikan aset UI melalui `app://` dan meneruskan permintaan dinamis lewat IPC. Jalur MCP `stdio` memakai operasi media dan job dari server bundle yang sama. IPC memakai Unix domain socket pada macOS/Linux dan named pipe pada Windows, dengan kredensial lokal privat. Worker bertahan ketika desktop atau Codex ditutup dan bisa berhenti setelah menganggur. Web lokal tetap memakai entry point TanStack Start.

Updater D18 berhenti sebelum instalasi bila worker sedang memproses pekerjaan. Saat siap memasang pembaruan, updater menutup worker dan menunda startup worker versi lama selama penggantian paket. Rencana fitur lain dan izin Generate tercatat di [MCP-PLAN.md](MCP-PLAN.md).

## D25 — Pemicu Generate melalui MCP dengan konfirmasi lokal (mengubah bagian pemicu di D22)

Disetujui pemilik untuk permintaan Generate eksplisit dari Codex. Tombol desktop tetap memicu Generate langsung sesuai D22. Generate dan uji Generate melalui MCP menunggu konfirmasi lokal setiap kali akan memakai kuota. Dialog menunjukkan tindakan yang diminta. Generate menampilkan panel job, prompt, rasio, dan lampiran berurutan. Backend memeriksa kembali snapshot sebelum masuk antrean dan memakai salinan lampiran yang sesuai saat menjalankan Generate. Permintaan yang sudah tercatat dengan ID yang sama mengembalikan hasil sebelumnya. Job Generate yang terputus tetap memerlukan permintaan baru dari user.

Impor dan pemilihan video tetap memakai aturan D23. Saat Codex memilih frame atau potongan video, aplikasi membuat renderer Electron tersembunyi yang memakai WebCodecs dan Mediabunny yang sama dengan desktop. Galeri mencatat timestamp frame yang benar-benar dipilih dan waktu mulai potongan.

## D26 — MCP untuk Codex, Claude Code, Antigravity, dan OpenCode (memperluas D24 dan D25)

Disetujui pemilik 2026-12-14. Server MCP `stdio` didokumentasikan dan didukung untuk empat agent tersebut, bukan hanya Codex. Ketentuan D24 (satu backend lokal) dan D25 (konfirmasi lokal) berlaku sama untuk semua klien. Koneksi dan `get_backend_status` diuji di macOS pada keempatnya (Claude Code 2.1.346, Codex 0.177.4, `agy` 1.5.30, OpenCode 2.5.1); Windows dan Linux belum diuji dengan agent. Klien MCP lain diberi contoh konfigurasi tanpa janji dukungan. Panduan: [MCP-SETUP.md](MCP-SETUP.md).

## D27 — Bahasa aplikasi English dan Bahasa Indonesia (mengubah bagian bahasa peringatan di D16)

Disetujui pemilik pada 2026-12-16. English adalah default saat belum ada pilihan, termasuk untuk pengguna lama. Pilihan English atau Bahasa Indonesia tersedia di bagian atas Pengaturan. Preferensi disimpan di SQLite dan dipakai bersama oleh desktop, web lokal, dan backend yang memakai folder data yang sama. Antarmuka berganti tanpa restart dan draf tetap tersedia.

Teks dalam kendali Prompt Studio, termasuk menu dan dialog desktop, pesan operasi media buatan app (baik lewat web maupun MCP), panduan lampiran, serta format tanggal dan angka, mengikuti pengaturan ini. Kontrol bawaan OS mengikuti bahasa OS. Prompt hasil tetap berbahasa Inggris. Teks sumber, detail diagnostik mentah dari proses/alat eksternal, dan teks buatan pengguna dipertahankan sesuai aslinya.

Peringatan dan alasan penolakan memakai bahasa pilihan saat operasi model dimulai, termasuk operasi dari MCP. Riwayat menampilkan pesan yang tersimpan dalam bahasa aslinya. Nama tool, parameter, dan struktur respons MCP tetap sama. Ketentuan D16 tentang batas 80 kata tetap berlaku.

## D28 — Rasio Karakter dan Composer diatur di prompt, bukan saat Generate (mengubah bagian rasio di D22 dan D25)

Disetujui pemilik 2026-12-18. Rasio output Karakter (Base dan Sheet terpisah) dan Composer dipilih sebelum analisis, ditulis di prompt, dan bisa diubah lewat Edit blok tanpa memanggil runner. Tombol Generate di kedua menu tidak lagi punya pilihan rasio, dan MCP menolak `generate_image` dengan rasio selain `auto` untuk keduanya. Alasannya, pilihan di Generate hanya menambah satu kalimat di awal prompt karena tool gambar selalu memakai `size: "auto"`. Pilihan itu tidak lebih dipatuhi daripada rasio di prompt, dan bisa bertentangan dengannya. Reverse tetap memilih rasio saat Generate karena belum punya pengaturan rasio sendiri. Hasil generate lama tetap menyimpan rasionya.

## D29 — Sekali beli dengan update sampai v1, login di app desktop untuk membedakan trial dan pembeli (memperluas D1 dan D18)

Disetujui pemilik 2026-12-22 setelah sesi grilling. Prompt Studio dijual sekali beli. Pembeli mendapat semua update di `0.x` dan `1.x`, dan update berhenti sebelum `2.0.0`; versi besar berikutnya adalah produk berbayar baru. Harga tetap dalam Rupiah tanpa promo atau early bird; angkanya ditentukan kemudian. Tidak ada refund karena pengguna sudah mendapat trial penuh. Pengecualiannya hanya kesalahan administrasi seperti transfer ganda atau aktivasi ke akun yang salah, yang dibatalkan admin.

Repo app tetap publik. Login adalah gerbang bagi pengguna biasa, bukan proteksi anti-crack; siapa pun yang membangun dari source bisa menghapusnya. Repo app tidak berisi rahasia apa pun, hanya klien login, kunci publik, dan gerbang. Gerbang mulai berlaku di **0.8.0** dan hanya ada di app desktop, termasuk server MCP desktop. Mode web lokal dari source tidak diberi gerbang. Pengguna 0.x lama tidak di-grandfather; pengguna yang dikenal pemilik diaktifkan manual.

**Trial.** Satu trial 7 hari dengan fitur penuh untuk setiap akun Google, dihitung sejak login pertama dan dicatat di server. Trial berulang lewat banyak akun Google diterima. Setelah trial habis, app masuk mode baca saja: Riwayat, Galeri, dan prompt lama tetap bisa dibuka dan disalin, sedangkan job baru, Generate, dan alat MCP yang menulis dikunci dengan banner "Beli via WhatsApp".

**Server.** Repo private `prompt-studio-web` berisi satu app TanStack Start: landing page, auth, endpoint hak akses, dan halaman admin, semuanya di satu subdomain dengan API di `/api/*`. Domainnya ditentukan kemudian dan ditanam di app sebagai `baseURL`. Auth memakai Better Auth dengan Google OAuth dan plugin Electron: app membuka browser sistem, login lewat PKCE, lalu kembali lewat custom protocol `promptstudio://`, dengan salin kode manual sebagai cadangan. Pendaftaran protocol dibuktikan di macOS, Windows, dan Linux AppImage sebelum UI login di-merge. Database Turso lewat Drizzle (`provider: "sqlite"`), database khusus proyek ini. App di-deploy di VPS Dokploy di belakang Cloudflare Tunnel. Server hanya menyimpan email, nama Google, perangkat (ID, hostname, OS, terakhir aktif), dan riwayat pembelian. Media, prompt, dan job tidak pernah dikirim ke server; D1 tetap berlaku untuk semua pekerjaan app. Landing page memuat Kebijakan Privasi dan Syarat Penggunaan (UU PDP, arti "update sampai v1", tanpa refund).

**Token hak akses.** Server menerbitkan token Ed25519 berisi `userId`, `deviceId`, `plan` (`trial` atau `purchased`), `trialEndsAt`, `updatesBelow: "2.0.0"`, dan `exp`. App memeriksanya offline dengan daftar kunci publik tepercaya. Token berlaku 30 hari untuk semua plan dan di-refresh diam-diam setiap app online. Hak trial berakhir di `trialEndsAt`, yang ikut ditandatangani di token; setelah itu app masuk mode baca saja walaupun tokennya masih berlaku, kecuali plan-nya `purchased` (diperjelas pemilik 2026-12-22, karena token yang kedaluwarsa di `trialEndsAt` akan memaksa login ulang alih-alih mode baca saja). Kunci ini terpisah dari kunci rilis D18, karena server harus menandatangani kapan saja sedangkan kunci rilis hanya boleh ada di Mac pemilik. Kunci utama disimpan sebagai secret env Dokploy dengan salinan di password manager pemilik. Kunci cadangan siaga dibuat sejak awal: kunci publiknya ditanam di app mulai 0.8.0, dan kunci privatnya hanya disimpan di password manager sampai dibutuhkan untuk rotasi.

**Perangkat.** Setiap instalasi membuat UUID acak saat login pertama dan menyimpannya di folder data, tanpa fingerprint hardware. Satu akun dipakai di maksimal 3 perangkat. Di perangkat ke-4, app menampilkan daftar perangkat dan pengguna memilih satu untuk dilepas; pengelolaan yang sama ada di halaman Akun. Pelepasan oleh pengguna dibatasi 3 kali per 30 hari. Perangkat yang tidak me-refresh token selama 60 hari dilepas otomatis. Admin bisa mencabut perangkat tanpa batas. Perangkat yang dilepas tetap jalan sampai tokennya habis.

**Pembelian.** Pembayaran manual lewat WhatsApp untuk pembeli Indonesia. App menampilkan email akun dan tombol "Beli via WhatsApp" yang membuka `wa.me` dengan pesan berisi email itu. Pemilik mengaktifkan pembelian di `/admin`, yang dilindungi plugin admin Better Auth. Role admin hanya diberikan ke email di allowlist env server, dan setiap route admin memeriksa role di server. Admin v1 berisi cari pengguna berdasarkan email, lihat status dan perangkat, aktifkan pembelian, perpanjang trial, cabut perangkat, dan batalkan pembelian. Setiap aktivasi menulis satu baris di tabel `purchases` (jumlah, metode, referensi WhatsApp, tanggal, admin), dan `plan` diturunkan dari tabel itu. Pembeli dikabari manual lewat WhatsApp; app mendapat status baru saat refresh berikutnya atau lewat tombol "Periksa status".

**Update (memperluas D18).** Sumber rilis, manifest bertanda tangan, dan kunci rilis D18 tidak berubah. Updater tidak memasang versi yang sama dengan atau lebih tinggi dari `updatesBelow` di token.

Ditunda: payment gateway (Midtrans atau Xendit) sebagai sumber baris `purchases` berikutnya; login email OTP; harga; domain. Ditolak: Supabase (Edge Function berjalan di Deno, alur login desktop harus dirakit sendiri, email bawaan hanya untuk anggota tim dengan batas 2 email per jam); magic link sebagai login pertama (butuh SMTP sendiri); Postgres di Dokploy (backup diurus sendiri); menjadikan repo app private dan mengunci unduhan (mengubah sumber rilis D18 tanpa menambah perlindungan berarti); trial berbasis kuota job (app harus melapor setiap job ke server); JWT sesi auth sebagai token hak akses (umurnya pendek, tidak cocok untuk masa tenggang offline); fingerprint hardware; pencabutan perangkat hanya oleh admin; mengunci seluruh app setelah trial habis (data pengguna terasa disandera); memakai kunci rilis D18 untuk token (VPS yang dibobol bisa menyusupkan update palsu). Rencana: [MONETIZATION-PLAN.md](MONETIZATION-PLAN.md).

## D30 — App tidak menautkan ke repo; catatan rilis dan panduan tampil di dalam app (mengubah D18 dan D26)

Diminta pemilik 2026-12-22. Antarmuka app, prompt yang disalin pengguna, dan respons MCP tidak memuat tautan atau nama repo app. Tujuannya agar pengguna biasa tidak diarahkan ke source; ini kosmetik, bukan kerahasiaan, karena repo tetap publik dan updater tetap menghubungi GitHub di latar belakang (D18).

- **Pembaruan.** Catatan rilis diambil dari isi rilis dan ditampilkan sebagai teks di Pengaturan › Pembaruan, dengan tautan Markdown diganti teksnya dan URL dibuang. Status `manual` mengarahkan ke situs Character Prompt Studio dan hanya menampilkan tombol unduh bila domain server akun (D29) sudah ditanam; sebelum itu hanya alasannya. Status untuk agent MCP tidak memuat catatan rilis maupun URL.
- **MCP (mengubah D26).** Prompt pemasangan yang disalin memuat perintah setiap agent dan langkah cek `get_backend_status`, sehingga tidak perlu membuka `docs/MCP-SETUP.md` di repo. Tombol "Panduan lengkap" dihapus. `docs/MCP-SETUP.md` tetap ada untuk pengembang.
- **FFmpeg.** Skrip build FFmpeg (`ffmpeg-source.env`, `ffmpeg-build-common.sh`, `build-ffmpeg-macos.sh`, `build-ffmpeg-portable.sh`) dibundel dan ditampilkan di halaman Tentang, menggantikan tautan ke folder `scripts/`. Ini menjaga kewajiban LGPL atas skrip build tanpa menautkan repo. Tautan ke ffmpeg.org dan sumber zlib tetap ada.

Tautan ke proyek pihak ketiga (FFmpeg, zlib, yt-dlp) tetap boleh.

## D31 — Unduhan situs dari Cloudflare R2, hanya versi terbaru (memperluas D18, D29, dan D30)

Disetujui pemilik 2026-12-22. Halaman unduh di situs (D29) mengambil installer dari bucket Cloudflare R2, bukan dari GitHub Releases, supaya situs tidak menautkan ke repo (D30). Bucket hanya berisi installer rilis terbaru dan `latest.json`. GitHub Releases tetap menjadi sumber rilis, arsip semua versi, dan sumber auto-update. D18 tidak berubah: updater, `update-manifest.json`, dan kunci rilis tetap seperti sekarang.

**Isi bucket.** Ada lima installer, yaitu `.dmg` arm64 dan x64, `-setup.exe`, `.AppImage`, dan `.deb`, dengan nama file sama persis seperti di rilis. Bucket juga memuat `latest.json`:
- `version` dan `publishedAt`.
- `notes`: isi rilis yang dibersihkan seperti di app (D30). Teks tautan dipertahankan, URL dibuang, atribusi `by @user in` dan baris `Full Changelog` dihapus. Mulai 0.8.1 hanya bagian "Yang baru di X.Y.Z", yang ditulis untuk pengguna; panduan pasang dan daftar PR tetap ada di rilis GitHub (diperjelas 2026-12-23).
- `files`: kunci `mac-arm64`, `mac-x64`, `win-x64`, `linux-appimage`, dan `linux-deb`, masing-masing berisi `name` dan `size`.

File `.zip` macOS, `.blockmap`, dan `latest*.yml` milik updater tidak diunggah. Situs membaca `latest.json` lewat `DOWNLOADS_URL`, lalu `/download/{platform}` mengalihkan ke file di bucket.

**Unggahan.** Workflow GitHub Actions di repo app berjalan saat rilis dipublikasikan, termasuk pra-rilis, karena seluruh rilis 0.x adalah pra-rilis. Urutannya:
1. Unduh aset rilis.
2. Periksa `update-manifest.json.sig` dengan kunci publik rilis yang ditanam di app, lalu cocokkan SHA-256 setiap installer dengan manifest. Bucket hanya menerima file yang sudah ditandatangani pemilik.
3. Lewati rilis yang versinya lebih rendah dari `version` di `latest.json` yang ada, misalnya patch untuk versi lama. Versi yang sama diunggah ulang, sehingga unggahan yang gagal bisa diulang lewat `workflow_dispatch` (diperjelas 2026-12-22 saat workflow ditulis).
4. Unggah installer, lalu `latest.json`, lalu hapus file versi sebelumnya. Dengan urutan ini, tautan situs tidak pernah menunjuk ke file yang belum ada. File versi sebelumnya baru dihapus 7 menit setelah `latest.json` baru, karena situs menyimpan `latest.json` selama 5 menit dan masih menautkan ke installer lama sampai cache itu habis (diperjelas 2026-12-23: rilis 0.8.0 menghapusnya seketika dan tombol unduh menjawab 404 selama sekitar 5 menit).

Installer diberi cache panjang karena namanya memuat versi. `latest.json` diberi cache pendek. Kredensial R2 disimpan sebagai secret di environment GitHub `downloads`, hanya terbaca oleh job unggah, berupa token API yang hanya bisa menulis ke bucket ini. Kunci rilis D18 tetap tidak masuk GitHub Secrets. Token R2 yang bocor hanya bisa mengganti file unduhan pertama, sama seperti akun GitHub yang dibobol bisa mengganti aset rilis. Update berikutnya tetap ditolak tanpa manifest bertanda tangan sah.

**Akses publik.** Bucket dilayani lewat custom domain di zona Cloudflare milik domain situs, misalnya `downloads.<domain>`, setelah domain ditetapkan. Sebelum itu, URL `r2.dev` hanya dipakai untuk uji. Cloudflare membatasi laju `r2.dev` dan tidak menganjurkannya untuk produksi.

Ditolak:
- Situs menautkan langsung ke aset GitHub Releases, karena membuka nama repo (D30).
- Unduhan dilayani oleh server di VPS, karena semua bandwidth installer akan lewat Cloudflare Tunnel dan Dokploy.
- Menyimpan semua versi di R2, karena versi lama sudah diarsipkan di GitHub Releases.
- Mengunggah dari Mac pemilik saat menandatangani, karena menambah langkah manual di setiap rilis, padahal workflow bisa memeriksa tanda tangan yang sama.

## D32 — Hapus permanen untuk Arsip dan media yang masih dipakai (menggantikan aturan hapus permanen di D21)

Disetujui pemilik 2026-12-23 setelah sesi grilling. D21 melarang hapus permanen untuk media yang dirujuk job, sehingga Sampah tidak bisa dikosongkan selama jobnya masih ada, dan job sendiri tidak bisa dihapus sama sekali. Sekarang keduanya bisa. Bagian lain D21 tetap berlaku.

**Job.** Job hanya bisa dihapus permanen dari Arsip: satu, beberapa sekaligus, atau semua lewat Kosongkan Arsip. Penghapusan selalu dikonfirmasi dan tidak bisa diurungkan. Hasil generate job pindah ke Sampah, sedangkan media inputnya tidak disentuh. Job yang sedang diproses atau membuat gambar ditolak dengan alasan, dan job lain tetap dihapus. Nomor JOB tidak dipakai ulang.

**Media.** Media di Sampah bisa dihapus permanen walau masih dipakai job. Dialog menyebut job yang terdampak. Yang tetap ditolak: media Karakter Tersimpan, dan media yang sedang dipakai job yang berjalan.

**Penanda.** Selama masih dirujuk job, entri media tetap disimpan tanpa file sebagai penanda (`deletedAt`, hash, dan nama), dan tidak tampil di Galeri maupun Sampah. Job, nomor `@image_N`, dan teks promptnya tidak berubah. Slot inputnya kosong, dan gambarnya di job tampil sebagai "Dihapus". Mengunggah file yang sama menghidupkan lagi entri itu dengan ID lama. Penanda ikut hilang saat job terakhir yang merujuknya dihapus.

**Job dengan media terhapus.** Menyalin, menyunting teks dan blok, serta Rapikan di Reverse tetap jalan karena tidak mengirim gambar. Buat ulang blok dan Generate gambar dimatikan dengan alasan, dan menyimpan karakter darinya ditolak. Duplikat di app membuka menu dengan slot kosong untuk diisi.

**MCP.** `delete_archived_jobs` dan `empty_archive` memakai konfirmasi lokal yang sama dengan `delete_trash_items` dan `empty_trash`.

Ditolak: menghapus job langsung dari Riwayat (Arsip menjadi langkah pengaman), menghapus hasil generate bersama jobnya (hasil bisa saja masih dibutuhkan), dan pengosongan otomatis.

## D33 — Kunci token khusus CI untuk smoke test (memperluas D29)

Disetujui pemilik 2026-12-23. Mulai 0.8.0, app terpaket menolak pekerjaan baru tanpa token hak akses. Smoke test CI menjalankan job lewat MCP di app terpaket, jadi butuh token. App memercayai kunci publik ketiga, `ci`, di samping `primary` dan `standby`. Kunci privatnya disimpan sebagai repo secret GitHub `ENTITLEMENT_CI_KEY` dan tidak ada salinan lain. Sebelum app dijalankan, smoke test menandatangani token trial untuk ID perangkat baru dan menaruhnya di folder data.

**Batas.** App menolak token dari kunci `ci` yang masa berlakunya (`exp - iat`) lebih dari 6 jam. Smoke test membuat token 2 jam.

**Risiko yang diterima.** Siapa pun yang bisa mengubah workflow atau membaca secret repo bisa menandatangani token, dan lisensi palsu dari kunci ini cukup ditandatangani ulang. Saat ini hanya pemilik yang bisa push ke repo. Gerbang D29 memang bukan proteksi anti-crack, dan kerugian terburuknya hanya lisensi palsu, bukan pembaruan palsu. Karena itu alasan D18 menolak GitHub Secrets untuk kunci rilis tidak berlaku di sini. Kalau secret bocor, kunci `ci` diganti di rilis berikutnya (rotasi lewat `kid`).

Ditolak: variabel env yang mematikan gate (satu baris perintah untuk semua pengguna), smoke test yang hanya memeriksa penolakan (alur job di app terpaket tidak lagi teruji otomatis), dan menaruh kunci `primary` atau `standby` di CI.

## D34 — Sesi akun di macOS tanpa Keychain (memperluas D29)

Disetujui pemilik 2026-12-23. Plugin Electron Better Auth mengenkripsi cookie sesi dengan `safeStorage`. Di macOS kuncinya disimpan di Keychain, dan Keychain mengenali app lewat tanda tangannya. App ditandatangani ad-hoc (D18), jadi identitasnya berupa hash program yang berubah di setiap build. Akibatnya setiap pembaruan meminta password Mac pengguna, dan bila pengguna menolak, sesi gagal dibaca dan disimpan tanpa pesan.

Mulai 0.8.1, di macOS cookie sesi disimpan tanpa enkripsi di `<data>/account/session.json` (izin `0600`, folder `0700`), sama seperti token hak akses. Plugin tidak punya opsi untuk ini, jadi `patches/@better-auth__electron@1.7.31.patch` membiarkan storage app menggantikan baca dan tulis terenkripsinya. Windows dan Linux tetap memakai `safeStorage`. Nilai terenkripsi dari 0.8.0 dibaca sebagai kosong dan tidak didekripsi, jadi pengguna Mac masuk sekali lagi setelah memperbarui dari 0.8.0. Patch harus diperiksa ulang setiap kali `@better-auth/electron` diperbarui; `desktop/account/session-storage.test.ts` gagal bila patch tidak berlaku.

**Risiko yang diterima.** Program lain yang berjalan di akun macOS yang sama bisa membaca sesi. Sesi hanya membuka lisensi dan daftar perangkat akun itu, bukan data pembayaran, dan bisa dicabut dengan keluar atau melepas perangkat.

Ditolak: tetap memakai Keychain (dialog password di setiap pembaruan), Apple Developer ID sekarang (biaya tahunan; tetap ditunda seperti di D18), dan memindahkan nilai lama dengan mendekripsinya (memicu dialog yang sama sekali lagi).

## D35 — Setup agent dari app dan multi-akun untuk Codex dan Antigravity (memperluas D3 dan D14)

Disetujui pemilik 2026-12-26 setelah spike (`spike/results/agent-accounts.md`). App bisa memasang Codex dan Antigravity untuk pengguna yang belum punya, dan menyimpan beberapa akun untuk keduanya.

- **Default.** Agent sistem tetap dipakai bila ada. Tombol pasang hanya tampil bila agent belum terpasang. "Tambah akun" tersedia untuk keduanya, termasuk di atas program sistem.
- **Pemasangan.** Setelah pengguna setuju, app mengunduh dari sumber resmi, mencocokkan checksum, dan memeriksa tanda tangan kode di macOS. Program tidak diubah dan tidak dibundel. Update otomatis bawaan dimatikan; versi baru dipakai setelah lolos tes isolasi.
- **Akun.** Tiap akun punya folder sendiri di `<data>/accounts`. Login lewat alur resmi: ACP `authenticate` untuk Antigravity, `codex login` untuk Codex. App tidak membaca, menyalin, atau mengirim token.
- **Pemilihan.** Pengguna memilih akun. App tidak pernah berpindah akun otomatis, termasuk saat kuota habis. Job mencatat akun yang dipakai.
- **MCP.** Bisa melihat dan memilih akun. Pasang, login, logout, dan hapus hanya lewat app.
- **Rilis.** Codex dan Antigravity dirilis bersamaan.

Risiko yang diterima: `AGY_CLI_FORCE_FILE_TOKEN_STORAGE` tidak ditemukan di dokumentasi yang dicek. Bila berhenti berfungsi, Antigravity diam-diam memakai login sistem, jadi app menolak akun yang gagal tes isolasi.

Ditolak: rotasi akun otomatis (dilarang Google), membundel agent di installer (sekitar 300 MB per agent setelah terpasang), dan Claude Code di tahap ini (syarat lisensi belum jelas).

Rencana: [AGENT-SETUP-PLAN.md](AGENT-SETUP-PLAN.md).

## D36 — Semua proses ulang memakai agent di bilah atas

Diputuskan pemilik 2026-12-26. Setiap pekerjaan yang dimulai dari app berjalan dengan agent, akun, dan model yang sedang dipilih di bilah atas. Ini mencakup job baru, "Coba lagi", job ulang dari Riwayat, ulang per blok, dan "Rapikan" di Reverse. Sebelumnya tiga yang terakhir memakai agent pembuat job.

- Job tetap mencatat agent yang pertama kali membuatnya. Mengulang satu blok dengan agent lain tidak mengubah catatan itu.
- Bila akun yang dipilih logout atau dihapus, bilah atas menampilkan agent pertama yang tersedia. Ini bukan rotasi (D35): job yang sedang berjalan tidak dipindah, dan akun yang sedang dipakai tidak bisa di-logout atau dihapus.
- MCP tidak punya bilah atas. Tanpa pilihan dari klien, `duplicate_job` dan proses ulang per bagian tetap memakai agent job itu.
- Generate gambar tidak ikut bilah atas karena hanya bisa lewat Codex. Akunnya diatur terpisah. Bila akun itu dihapus, Generate berhenti dan menampilkan alasannya; app tidak pindah ke akun lain.

## D37 — Foto outfit dan panduan pose terpisah di Composer (memperluas D7 dan D22)

Disetujui pemilik 2026-12-27 setelah uji gambar dengan satu karakter dan satu outfit. Bila outfit berasal dari foto orang lain, wajah dan bentuk tubuh orang itu ikut terbawa, dan mengubah kata-kata prompt saja tidak menghilangkannya. Karena itu Composer punya opsi **Pisahkan outfit dari orangnya**.

- **Opsi.** Mati secara default dan dipilih sebelum analisis. Hanya tampil bila outfit berasal dari gambar selain identitas. Job lama tidak berubah.
- **Tiga langkah dari satu analisis.** (1) **Foto outfit**: pakaian tanpa orang, hanya dari foto outfit. (2) **Panduan pose**, opsional: manekin abu-abu polos dengan pose yang sama, hanya dari foto pose. (3) **Gambar akhir**, 1–4 varian, dengan karakter, latar, dan hasil kedua langkah itu. Langkah 1 dan 2 tidak saling menunggu. Satu foto outfit dan satu panduan pose dipakai semua varian. Langkah 2 tidak ada bila pose berasal dari identitas.
- **Foto orang tidak dikirim di gambar akhir.** Bila latar atau cahaya memakai foto yang sama dengan outfit atau pose, bagian itu hanya lewat teks dan app memberi peringatan. Gambar yang dikirim diberi nomor ulang agar sesuai urutan lampiran di Flow.
- **Teks pose mengikuti panduan.** Tanpa panduan, pose dijelaskan lengkap lewat teks (batas D16). Dengan panduan, prompt menunjuk manekin dan teks hanya menyebut ekspresi, arah pandang, dan apa yang dipegang, karena analisis sering salah membaca arah badan dan kepala. Pergantian ini otomatis. Prompt yang sudah diedit pengguna tidak ditimpa; app memberi tahu bila panduan tidak ikut dikirim.
- **Gambar yang dipakai.** Hasil terbaru tiap langkah terpilih otomatis. Pengguna bisa memilih hasil lain, gambar dari Galeri, atau unggahan dari Google Flow. Gambar yang diminta setelah pilihan itu menggantikannya. Panduan pose bisa dilepas lagi.
- **Tetap manual.** Generate ditekan sendiri di tiap langkah (D22). Sebelum ada foto outfit, prompt gambar akhir bisa disalin tetapi Generate nonaktif.

Risiko yang diterima: detail pakaian dan pose bisa sedikit berbeda dari foto asli, dan perlu satu atau dua gambar tambahan.

Ditolak: selalu memakai langkah terpisah (menambah biaya saat tidak perlu), melampirkan foto pose asli di gambar akhir (membawa kembali wajah dan tubuh orang itu), dan generate semua langkah otomatis (bertentangan dengan D22).

## D38 — Prompt Karakter berupa narasi dengan peran foto; intensitas hanya mengatur bentuk tubuh (mengubah D15 dan D6 untuk format Karakter)

Disetujui pemilik 2026-12-27 setelah uji gambar di Google Flow dan Codex dengan karakter fiktif. Dengan blok `[Subject: …]` lama, Codex melebih-lebihkan tubuh dan mengetatkan pakaian, sedangkan Flow hampir selalu menyalin tubuh di foto.

- **Format.** Base dan Sheet dirakit sebagai kalimat, satu blok per baris, tanpa kurung siku. Baris pertama (setelah rasio) menyebut apa yang diambil dari foto dan apa yang tidak boleh disalin. Satu format dipakai untuk Flow dan Codex. Edit per blok dan batas 80 kata tetap. Prompt job lama tidak berubah sampai bloknya disimpan lagi.
- **Intensitas.** Level 0 mengikuti tubuh di foto. Level 1–3 makin berlekuk dengan proporsi alami. Default tetap level 2, dan tetap hanya untuk subjek perempuan.
- **Pakaian.** Potongan dan kelonggaran selalu mengikuti foto; intensitas tidak lagi mengetatkan atasan. Istilah jahit di level 3 hanya mengganti frasa bentuk tubuh.
- **Pakaian yang tidak terlihat.** Keterangan seperti "not visible" dibuang. Bila bawahan atau alas kaki tidak ada di blok Pakaian, Base dan Sheet memakai celana gelap dan sneakers putih polos yang sama, dan app memberi tahu.
- **Framing.** Base selalu seluruh badan, walau fotonya terpotong.
- **Cahaya.** Gaya `raw-mobile` tidak lagi menyebut flash, karena bertabrakan dengan cahaya latar di foto.
- **Saran dua tahap.** Di level 1–3 app menyarankan membuat Base di Codex dulu, lalu memakainya sebagai referensi di Flow.

Risiko yang diterima: Flow dengan foto asli masih cenderung mempertahankan bentuk tubuh. Deteksi bawahan dan alas kaki memakai daftar kata, jadi nama pakaian yang tidak dikenal bisa membuat app menambah celana; pengguna bisa memperbaikinya di blok Pakaian.

Ditolak: Base mengikuti framing foto, opsi terpisah "Ikuti foto" (level 0 sudah cukup), format berbeda per model, dan alat potong wajah (tidak terbukti membantu).

## D39 — Subjek berambut tertutup tetap tertutup di prompt Karakter (pengecualian sempit dari D8)

Diputuskan pemilik 2026-12-27. Dengan "Sheet sebagai anchor identitas", semua perempuan mendapat tank top dan celana pendek, termasuk yang berhijab.

- **Outfit anchor.** Bila rambut subjek tertutup, Sheet memakai hijab abu-abu yang melilit rapat di kepala dan leher dengan ujung diselipkan, atasan kompresi abu-abu lengan panjang yang mengikuti bentuk badan dan diselipkan rata, dan legging abu-abu ketat semata kaki dengan pinggang tinggi di garis pinggang yang menutupi ujung atasan, tanpa alas kaki. Kata "base-layer", "jersey", dan "straight hem" tidak dipakai untuk atasan karena Flow membuatnya seperti kaus longgar. Perut tetap tertutup. Cara pakai hijab di foto sengaja tidak diikuti, supaya kain panjang tidak menutupi bentuk outfit. Hanya di Sheet ini teks Subjek berbeda dari Base, supaya warna asli penutup kepala tidak ikut. Subjek lain tetap memakai outfit netral lama.
- **Rambut.** Base dan Sheet tidak lagi meminta helai rambut lepas atau panjang rambut, dan baris referensi menyebut penutup kepala, bukan rambut.
- **Deteksi.** App membaca blok Rambut / penutup kepala: nama seperti hijab, jilbab, kerudung, atau headscarf, atau frasa "covering all hair". D8 tetap berlaku untuk aturan gaya hijab.

## D40 — Gaya Base punya latar dan cahaya yang jelas berbeda (mengubah D20 untuk Karakter)

Disetujui pemilik 2026-12-27. Sebelumnya tiap gaya hanya mengganti lensa dan jenis lampu, sehingga Studio bersih tetap berlatar tempat di foto dan hampir sama dengan Editorial.

- **Studio bersih** memakai latar studio abu-abu polos. Blok Latar tidak masuk ke prompt, dan Edit blok memberi tahu hal itu.
- **Sinematik** memakai latar foto yang lebih gelap dan blur, cahaya samping hangat, dan bayangan dingin. Rasio 2.39:1 dihapus karena karakter seluruh badan menjadi terlalu kecil; rasio hanya datang dari pilihan pengguna.
- **Editorial** memakai latar foto dengan satu cahaya keras dari atas samping, kontras tinggi, dan warna tegas.
- **Cahaya pengganti.** Di Sinematik dan Editorial, cahaya ditulis sebagai kalimat sendiri di awal prompt, cahaya foto dilarang disalin, dan keterangan cahaya di blok Latar dibuang. Saat cahaya hanya disebut di baris kamera, Flow tetap memakai cahaya foto.
- **Raw mobile** tidak berubah. Gaya di Composer dan Motion juga tidak berubah (Composer berubah di D46).

## D41 — Layout Sheet dinamai menurut isinya dan punya rasio sendiri; kacamata tetap di anchor (mengubah D28 untuk Sheet Karakter)

Disetujui pemilik 2026-12-27.

- **Lengkap** (dulu 4 panel): prompt menyebut arah hadap tiap tampak badan, karena dua profil sering menghadap arah yang sama. Rasio bawaan 3:4.
- **Turnaround + wajah** (dulu 3 panel): depan, samping, belakang, ditambah close-up wajah sebagai Panel D. Rasio bawaan 3:2.
- **Depan + close-up** (dulu Gaya foto): isi tidak berubah. Rasio bawaan 1:1.
- **2 panel dihapus** karena sudah tercakup di Turnaround + wajah. Prompt job lama tidak berubah; bila bloknya disimpan lagi, Sheet dirakit dengan Turnaround + wajah.
- **Rasio.** Untuk Sheet manusia, "auto" kini berarti rasio layout, bukan "tidak disebut". Pilihan pengguna tetap menang. Base dan Sheet hewan tidak berubah.
- **Kacamata.** Di Sheet anchor identitas, kacamata dari blok Aksesori tetap dipakai karena bagian dari wajah. Kacamata hitam dan aksesori lain tetap dilepas.

## D42 — Catatan Karakter diutamakan di atas foto

Diminta pemilik 2026-12-28. Sebelumnya permintaan latar dan pose di Catatan diabaikan agent, dan pakaian atau rambut yang diganti tetap diminta "diambil dari foto" di prompt akhir.

- **Analisis.** Catatan ditulis paling akhir dan menang atas foto serta aturan lain, kecuali aturan keselamatan. Hal yang tidak disebut tetap mengikuti foto.
- **Prompt.** Perubahan pada orang dan pakaian ditulis tepat setelah baris referensi sebagai perubahan yang menang atas foto. Edit blok menampilkannya agar bisa disesuaikan. Sheet anchor identitas hanya memakai perubahan pada orangnya.
- **Bentuk tubuh.** Bila Catatan mengatur bentuk tubuh, Intensitas tidak dipakai dan app memberi tahu.
- **Yang tetap menang.** Pilihan eksplisit di app tetap berlaku: Base seluruh badan (D38), serta latar dan cahaya dari Gaya Base (D40).
- **Job lama** tidak berubah. Composer, Motion, dan Reverse punya penanganan Catatan sendiri dan tidak ikut berubah.

## D43 — Sheet hewan cocok untuk semua spesies (mengubah template D dari skill sumber)

Dibuat 2026-12-28 setelah uji lumba-lumba, buaya, kuda, dan kucing di Google Flow dan Codex. Template lama ditulis untuk kucing dan anjing: Codex membuat kuda duduk seperti anjing, dan lumba-lumba berdiri di atas siripnya.

- **Posisi.** Hewan berkaki empat berdiri alami di keempat kakinya. Hewan lain memakai posisi alami spesiesnya, dan hewan yang berenang melayang tanpa menyentuh lantai. Anatomi disebut "four legs", bukan "four paws".
- **Panel.** Ekspresi ditulis sebagai keadaan mata dan mulut, tanpa tulisan nama ekspresi. Makro menunjukkan permukaan tubuh, mata, dan moncong.
- **Analisis.** Tanda permanen seperti bekas luka, takik, atau gigi patah ikut dicatat beserta letaknya. Hal yang tidak terlihat atau tidak pasti tidak ditulis.

## D44 — Pemeriksaan update tidak bergantung pada API GitHub saja (memperluas D18)

Disetujui pemilik 2026-12-28 setelah laporan pengguna yang gagal memeriksa update. API GitHub tanpa login dibatasi 60 permintaan per jam per alamat IP, sehingga jaringan yang dipakai bersama bisa mendapat HTTP 403.

- **Jalur cadangan.** Bila API menolak atau tidak bisa dihubungi, app membaca feed Atom rilis yang publik. Bila pra-rilis dimatikan, app hanya membaca manifest rilis stabil terbaru. Tag yang belum diterbitkan dilewati.
- **Keamanan tetap.** Update dari jalur cadangan melewati pemeriksaan tanda tangan, ukuran, dan SHA-256 yang sama. Catatan rilis tidak tersedia di jalur ini.
- **Pesan.** Batas permintaan, koneksi gagal, dan unduhan gagal punya pesan sendiri, dengan tautan ke halaman unduhan di situs (D30). Tautan itu tidak muncul bila verifikasi rilis gagal.

## D45 — ComfyUI sebagai pilihan mesin Generate gambar, Codex tetap bawaan (mengubah D22)
*Bagian "mesin hanya dipilih di Pengaturan" digantikan oleh D48.*

Disetujui pemilik 2026-12-28 setelah uji di RTX 3060 12 GB dengan satu job Composer berisi tiga foto. Belum dibangun saat keputusan ini dicatat.

- **Mesin.** User memilih mesin Generate di Pengaturan: Codex (bawaan) atau ComfyUI milik user lewat URL. App tidak pernah berpindah mesin sendiri bila yang dipilih gagal. Aturan lain di D22, D25, dan D28 tetap: dipicu manual, prompt dikirim persis seperti teks panel, lampiran berurutan, dan hasil masuk job serta Galeri. Motion tetap tanpa Generate.
- **Workflow bawaan.** App membawa workflow FLUX.2 Klein 4B untuk 0 sampai 4 foto, dengan node bawaan ComfyUI saja. Model tidak ikut dibagikan dan tidak diunduh oleh app; app menyebutkan file yang belum terpasang.
- **Workflow sendiri.** User memasukkan ekspor format API, lalu memasangkan node prompt, foto berurutan, ukuran, seed, dan hasil. Prompt dan hasil wajib; ukuran dan seed disarankan.
- **Batas foto.** Generate ditolak dengan alasan bila prompt membutuhkan lebih banyak foto daripada yang diterima workflow. Foto tidak pernah dibuang diam-diam.
- **Ukuran dan antrean.** Rasio job dikirim sebagai ukuran gambar. ComfyUI mengerjakan satu gambar pada satu waktu. Pembatalan hanya menghentikan pekerjaan milik app.
- **Keamanan.** ComfyUI tidak punya login bawaan. Panduan menyarankan alamat lokal atau jaringan privat, bukan membuka port ke semua jaringan. App memberi tahu bahwa foto dikirim ke alamat itu dan bisa tersimpan di sana.
- **Hasil uji.** Klein 4B menghasilkan gambar 768 × 1360 dalam 35–53 detik. Pakaian dan latarnya dekat dengan referensi, tetapi wajahnya belum mirip, sehingga Codex tetap bawaan dan batas ini disebut di Pengaturan. Token `@image_N` dan `image N` memberi hasil hampir sama, jadi tidak ada varian prompt per model. MOSS kehabisan VRAM untuk tiga foto di 1 megapiksel; pada setengah ukuran hasilnya tidak mengikuti referensi. MOSS bisa dipakai lewat workflow sendiri.
- **Mesin lain.** Batas antara Generate dan mesinnya dibuat umum agar API seperti OpenAI Images, Kling, MiniMax, dan Higgsfield bisa menyusul lewat keputusan tersendiri. Larangan integrasi Google Flow (D11) tetap berlaku.

## D46 — Gaya Composer mengatur latar dan cahaya (mengubah D20 dan D40 untuk Composer)

Disetujui pemilik 2026-12-28. Sebelumnya gaya hanya mengganti kalimat kamera dan akhir prompt, sedangkan latar, cahaya, dan warna tetap disalin dari foto. Pada uji lima gambar, perbedaan antargaya tidak lebih besar daripada perbedaan dua hasil Raw mobile.

- **Raw mobile** (bawaan) tidak berubah: latar dan cahaya mengikuti foto.
- **Studio bersih** memakai latar abu-abu polos dan cahaya softbox. Foto di slot Background dan Cahaya tidak dipakai.
- **Sinematik** dan **Editorial** memakai latar dari foto dengan cahaya yang sama seperti D40. Foto di slot Cahaya tidak dipakai, dan keterangan cahaya di daftar objek latar dibuang.
- **Aturan bersama.** Kalimat cahaya dan latar studio dipakai bersama Karakter lewat `src/core/prompt/look.ts`.
- **Lampiran.** Foto yang hanya mengisi slot yang diganti gaya tidak dikirim, dan gambar sisanya dinomori ulang seperti di D37. Foto itu tetap dikirim bila disebut di Catatan.
- **Pemberitahuan.** Composer menandai slot itu dengan label GAYA dan menjelaskannya di bawah pilihan gaya. Edit blok dan Riwayat juga menunjukkannya.
- **Job lama** tidak berubah sampai bloknya disimpan lagi atau dianalisis ulang.
- **Hasil uji.** Tiga gambar dari job yang sama menunjukkan latar dan cahaya yang jelas berbeda; wajah, pose, dan pakaian tetap terjaga.

## D47 — Reverse mengambil gaya gambar dan mengganti isinya (menggantikan D19 dan bagian keluaran Reverse di D17)

Disetujui pemilik 2026-12-29. Reverse sebelumnya memberi tiga prompt dan puluhan bagian dengan empat mode, sehingga tujuannya tidak jelas. Dari 43 job Reverse milik pemilik, Template gaya disalin di 30 job, Replika di 4 job, dan Instruksi edit tidak pernah disalin. Tujuan Reverse sekarang satu: gaya dari gambar referensi, isi dari user.

- **Alur.** Satu gambar masuk, user mengganti 1–5 isi utama, dan mendapat satu prompt siap pakai. Tidak ada placeholder. Prompt sebelum ada yang diganti membuat ulang gambar aslinya, jadi Replika tidak lagi terpisah.
- **Isi utama.** Runner memilihnya sesuai gambar: orang, pakaian, objek, tempat, tulisan, atau tema. Gambar tanpa orang tidak dipaksa punya subjek. Bangunan yang mendominasi dihitung sebagai objek. Gaya ditulis tanpa menyebut isi.
- **Rincian.** Tulisan, properti, latar, dan merek lain bisa diganti atau dibuang, tetapi dilipat secara default.
- **Penyesuaian.** Saat isi utama diganti, runner dipanggil sekali lagi tanpa gambar untuk menerjemahkan isi ke bahasa Inggris dan menyesuaikan atau membuang bagian yang bergantung padanya. Isi yang ditulis runner ditandai, dan tulisan yang belum diperiksa user ditampilkan sebagai peringatan. App tetap merakit prompt (D5).
- **Merek.** Merek dibuang dari prompt kecuali user menandainya sebagai milik sendiri atau mengetik penggantinya.
- **Yang dilepas.** Mode per bagian, pilih bagian dengan klik di gambar, Instruksi edit, arahan template, regenerasi per slot, dan Karakter Tersimpan di Reverse.
- **Job lama** tetap bisa dibuka, disalin, disunting teksnya, dan dipakai Generate. Isinya tidak bisa diganti sampai gambarnya dianalisis ulang.
- **MCP.** `get_reverse_content` dan `set_reverse_content` menggantikan `get_reverse_parts`, `set_reverse_parts`, dan `refine_reverse_part`.
- **Hasil uji.** Enam gambar (dua ilustrasi bangunan, poster makanan, kolase karakter, foto jalanan, poster kutipan) dibuat ulang dengan isi baru, satu hasil per gambar. Isi utama terbaca benar di semuanya dan gayanya terbawa. Kekurangan yang terlihat: ketebalan garis dan huruf serta warna latar bisa bergeser.

## D48 — Mesin Generate bisa dipilih per job; Pengaturan menentukan bawaannya (mengubah D45)

Disetujui pemilik 2026-12-29. Sebelumnya mesin hanya bisa diganti di Pengaturan untuk semua job, dan terkunci selama masih ada gambar yang dibuat.

- **Tombol.** Bila alamat ComfyUI terisi, menu di samping **Generate gambar** memuat pilihan mesin di Karakter, Composer, dan Reverse. Nama mesin yang dipakai selalu terlihat di tombol. Tanpa alamat ComfyUI, pilihannya tidak muncul. Rasio tetap khusus Reverse (D28).
- **Lingkup.** Pilihan berlaku untuk semua prompt di job itu sampai halaman dimuat ulang, lalu kembali ke mesin bawaan. Dengan begitu kuota Codex tidak terpakai karena pilihan lama.
- **Kesiapan.** Mesin lain diperiksa saat menu dibuka. Mesin yang belum siap tidak bisa dipilih dan alasannya ditampilkan. App tetap tidak pernah berpindah mesin sendiri.
- **Antrean.** Setiap permintaan menyimpan mesinnya, dan tiap mesin punya antrean sendiri (Codex dua, ComfyUI satu). Mesin bawaan boleh diganti kapan saja; alamat ComfyUI tetap terkunci selama masih ada gambar untuk ComfyUI.
- **Hasil uji** disimpan per mesin.
- **MCP.** `generate_image` dan `get_imagegen_status` menerima `engine` opsional. Dialog persetujuan menyebut mesinnya, dan permintaan yang disetujui tetap memakai mesin itu.

## D49 — Motion dipakai lewat edit video di Flow, dan objek di video dipertahankan (mengubah D20)

Disetujui pemilik 2026-12-31. Panduan lama meminta foto dan video dilampirkan sebagai dua referensi. Di uji coba, prompt Motion bekerja saat videonya dibuka sebagai video yang diedit dan foto karakter ditambahkan sebagai referensi.

- **Panduan.** Urutannya video dulu (`@video_1`), lalu foto karakter (`@image_1`), di app maupun MCP. Panduan menyebut batas durasi edit video di Flow.
- **Salinan tanpa suara.** App menyediakan unduhan video tanpa suara, dan `export_media` di MCP menerima `variant: "silent"`. Gambarnya tidak di-encode ulang. Flow pernah menolak video bersuara dengan `PUBLIC_ERROR_SPEECH_EDIT`; video yang sama diterima setelah suaranya dibuang.
- **Objek di video.** Opsi baru: **Pertahankan objek** (default) atau **Buang objek**. Default menyebut objeknya di gerakan. Bila foto karakter memuat objek sejenis, tampilannya mengikuti foto dan posisinya mengikuti video; objek lain tetap seperti di video. Buang objek menyebut apa yang harus dihapus, dan app memperingatkan bahwa objeknya bisa tetap muncul. Tempat duduk atau sandaran yang menopang tubuh tidak ikut dibuang. Peringatan lama yang menyatakan objek pasti dibuang tidak dipakai lagi. Properti lain, pakaian, dan latar di video tetap tidak dibawa.
- **Teks dan grafik di video.** Prompt meminta Flow menghapus teks dan grafik yang menempel di video, di kedua pilihan objek.
- **Latar baru.** Runner menulis latar dari user dalam bahasa Inggris beserta cahayanya; prompt memakai tulisan itu, bukan teks asli user.
- **Kamera diam.** Raw mobile tidak lagi menyebut kamera genggam dan getaran bila kamera di video diam.
- **Gerak kain.** Prompt hanya menyebut benda yang bergerak, karena kata kerjanya sudah ada di template.
- **Tidak berubah.** Runner tetap membaca sembilan frame (D9).
- **Job lama** tidak berubah sampai analisisnya disimpan lagi atau diulang. Job tanpa pilihan objek dianggap Pertahankan.
- **Hasil uji.** Empat video diuji di Flow. Dua yang pertama memakai prompt versi sebelumnya. Di klip 5 detik, gerakan, identitas, pakaian, dan ruangan terjaga. Di klip gitar 15 detik, gitar tetap ada walau prompt tidak menyebutnya, gerakan kepala cocok, tetapi gerak tangan kiri berkurang. Dengan prompt versi baru dan objek dipertahankan, klip gitar 15 detik kedua menjaga gitar, gerakan kepala, posisi tangan, dan latar; di kasus itu foto karakter sudah memegang gitar serupa di ruangan yang sama. Di klip gitar ketiga, gitar mengikuti foto dan teks di video hilang setelah kalimatnya ditulis manual; sekarang app menulis kalimat serupa. Buang objek dan pilihan Latar baru belum diuji di Flow.
- **Batas yang sudah diketahui.** Saat ruangan diganti lewat foto karakter (satu uji 15 detik, dua uji 5 detik), ruangannya terganti, tetapi petikan gitar yang cepat lebih meleset daripada di ruangan asli.

## D50 — Kelompok Identitas, Outfit, dan Pose di Galeri, dan frame video dari picker (memperluas D21)
Disetujui pemilik 2026-12-31. Pemilik ingin gambar di Galeri terpisah menurut perannya, dan bisa mengambil frame dari video Galeri saat mengisi slot gambar. Rinciannya di [PRD](PRD.md#kelompok-gambar).

- **Otomatis plus manual.** Kelompok gambar dihitung dari pemakaiannya di job, tanpa analisis AI. Perubahan manual mengunci pilihan gambar itu, dan bisa dikembalikan ke otomatis.
- **Penyimpanan.** Hanya pilihan manual yang disimpan. Kelompok otomatis dihitung dari job saat dibaca, sehingga gambar lama ikut terkelompok tanpa migrasi, dan kelompok dari job yang dihapus permanen ikut hilang.
- **MCP.** Agent bisa melihat, menyaring, dan mengubah kelompok.
- **Ditolak:** dikenali AI saat diunggah (memakai kuota tiap unggahan dan bisa salah); otomatis tanpa manual (gambar yang belum dipakai tidak bisa dikelompokkan); kelompok Latar dan Cahaya; mengelompokkan video.

## D51 — Trial 30 hari sejak hasil pertama, dan paket langganan (mengubah bagian trial dan pembelian D29)

Disetujui pemilik 2026-12-31 setelah sesi grilling. Bagian D29 yang lain (server, kunci token, perangkat, update) tetap berlaku.

**Paket.** Bulanan (30 hari), Tahunan (365 hari), dan Permanen (update sampai sebelum 2.0). Semua paket membuka semua fitur di maksimal 3 komputer, tanpa refund kecuali salah administrasi. Harga diatur di admin dan dikirim server; app tidak memuat angkanya. Pelanggan aktif mendapat semua versi termasuk 2.0. Pembeli permanen tidak berubah, juga bila mereka berlangganan lalu berhenti. Perpanjangan memakai harga saat itu, tanpa tagihan otomatis, dan tidak ada potongan saat pindah ke Permanen.

**Masa aktif.** Pembayaran tetap manual lewat WhatsApp. Bayar saat trial, langganan, atau tenggang disambung dari tanggal habis lama; setelah itu dihitung dari hari aktivasi. Langganan punya tenggang 3 hari dengan fitur penuh dan peringatan, lalu baca saja. App mengingatkan 3 hari (Bulanan) atau 14 hari (Tahunan) sebelum habis, tanpa email.

**Trial.** 30 hari, mulai saat job analisis atau Generate gambar pertama yang berhasil. App versi lama tetap memulainya saat login.

**Token.** `plan` tetap hanya `trial` atau `purchased`, karena app lama menolak nilai lain; langganan adalah `trial`. Claim tambahan `term`, `subscriptionEndsAt`, `graceEndsAt`, dan `trialNotStarted` semuanya opsional, jadi token lama tetap terbaca. Pada token `trial`, `trialEndsAt` adalah akhir semua akses; claim lain tidak memperpanjangnya.

**Memulai dan menahan trial.** Selama `trialNotStarted`, pekerjaan baru hanya jalan setelah server akun menjawab dengan sesi yang sah. Sesudah hasil pertama berhasil, app menulis `<data>/account/trial-pending` lalu memanggil `/api/trial/start`. Bila gagal, hasil tetap diberikan, dan job baru serta Generate ditolak sampai trial tercatat, juga setelah app dimulai ulang. App mencoba lagi saat start, setiap menit, dan sebelum pekerjaan baru. Refinement Reverse dan buat ulang slot diperlakukan sama dengan job. Trial yang sedang berjalan dan paket berbayar tidak menunggu jaringan.

**Worker dan main process.** Sesi hanya dipegang main process: di Windows dan Linux cookie-nya dienkripsi `safeStorage`, yang tidak bisa dibuka backend worker. Worker karena itu meminta main process (`sync_trial`) lewat jembatan desktop yang sudah dipakai MCP (D24): instance yang berjalan menerimanya, dan bila jendela tidak terbuka app dijalankan tanpa jendela. Ditolak: worker membaca sesi sendiri (hanya bisa di macOS), dan socket kedua ke main process (tidak ada saat app tertutup dan MCP dipakai).

**Batas yang diterima.** Job yang sudah berjalan bersamaan sebelum hasil pertama tetap diselesaikan. Gambar yang masih antre tidak dimulai selama trial belum tercatat. Seperti D29, gerbang ini bukan proteksi anti-crack: jam komputer dan berkas di folder data dipercaya.
