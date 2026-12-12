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
*Bagian ffmpeg sistem digantikan oleh D17 untuk app desktop.*
Tidak ada runner yang andal menerima video. ffmpeg mengambil 9 frame → grid 3×3. Video maks 15 detik; lebih panjang ditolak, tidak dipotong otomatis. v1 memakai ffmpeg sistem; bundling sidecar ditunda sampai distribusi.

## D10 — Penyimpanan lokal
SQLite + folder data app. API key di file `0600` atau env, tidak pernah ke browser, log, atau riwayat. macOS Keychain ditunda.

## D11 — Tanpa integrasi Google Flow
App berhenti di prompt yang bisa disalin plus panduan urutan lampiran. Tidak memakai `flowkit` atau API Flow.

## D12 — Arah mode hosted (belum dibangun)
Bila nanti di-host: hanya runner API yang aktif, runner CLI disembunyikan, key disimpan di browser user, bukan di server.

## D13 — Dokumentasi keputusan
Satu file ini, bukan folder ADR per keputusan.

## D14 — CLI dijalankan non-interaktif tanpa tool; Antigravity lewat ACP (menggantikan D4)
Spike runner (Desember 2026) membuktikan dua hal yang bertentangan dengan D4. Pertama, mode cetak `agy` menolak blok gambar, dan `@path` hanya jalan bila tool `read_file` diizinkan; satu-satunya jalur gambar tanpa tool adalah `agy acp`. Kedua, Claude Code, OpenCode, dan Antigravity tidak punya sandbox OS read-only. Maka: tiap runner CLI dijalankan non-interaktif dengan semua tool dimatikan, di folder sementara kosong per job yang dihapus setelahnya, dengan timeout. Sandbox OS dipakai bila runner menyediakannya. Antigravity memakai ACP (JSON-RPC lewat stdio) dan tanpa skema native, jadi JSON-nya dijaga oleh prompt plus validasi app dengan 1× retry. Ditolak: menunda Antigravity dari v1. Bukti: `spike/results/`.

## D15 — Pilihan produk modul prompt v1
Diputuskan pemilik setelah modul prompt selesai (2026-12-07). Karakter: *intensity knob* memakai default skill sumber, level 2; level 0–3 tetap bisa dipilih. Karakter menerima hewan spesies apa pun memakai template hewan; field `animal.quadruped` memilih klausa anatomi supaya hewan bukan berkaki empat tidak diberi "four paws". Motion: foto karakter wajib di UI sesuai PRD; mode tanpa foto anchor di `src/core` tidak dipakai di v1. Ditolak: default level 0, dan menolak hewan bukan berkaki empat.


## D16 — Batas 80 kata per blok Composer dan Motion
Disetujui pemilik 2026-12-07. Composer dan Motion mengikuti batas 80 kata per blok: instruksi analisis meminta frasa ringkas dengan anggaran kata per field, dan perakitan memangkas detail sekunder secara deterministik serta memberi peringatan dalam bahasa Indonesia bila batas terlampaui. Referensi sumber dan atribusi kunci/salin dipertahankan.

## D17 — Menu Reverse dari dua skill sumber berlisensi MIT
Disetujui pemilik 2026-12-09. Menu Reverse membalik satu gambar menjadi prompt **Replika** dan **Template gaya**. Modulnya diturunkan dari `image-2-reverse-prompt` (lusouldepth-ai, MIT; pemisahan style DNA dan isi, placeholder, tipografi) dan `image-reverse-prompt` (Toshio0o, MIT; klasifikasi, metadata berlapis, gerbang verifikasi), diarsipkan apa adanya beserta LICENSE-nya. v1 mencakup foto, poster, dan kolase; storyboard menyusul, character sheet ditangani menu Karakter. Batas 80 kata per blok (D16) tidak berlaku untuk Reverse karena prompt poster memerlukan teks persis dan layout. Ditolak: `LunarXuan/image-prompt-reverse` (GPL-3.0; modul turunan bisa ikut terikat GPL bila app dibagikan) dan `sandmrk/aiartgallery-image-reverse-prompt` (terlalu besar dan berfokus pada gaya dinasti Tiongkok).

## D17 — Kulit desktop Electron; dibagikan lewat installer (menggantikan bagian desktop D2 dan bagian ffmpeg D9)
Disetujui pemilik 2026-12-10. App didistribusikan sebagai "Character Prompt Studio" untuk macOS, Windows, dan Linux. Electron dipilih karena seluruh backend sudah Node (spawn CLI, `node:sqlite`, `sharp`) dan Electron membawa Node sendiri; `src/core` tidak berubah kecuali penyesuaian lintas OS. Server TanStack Start dijalankan di proses utama Electron dan dilayani lewat skema `app://` tanpa membuka port. ffmpeg/ffprobe (build LGPL) dibundel per platform, menggantikan "ffmpeg sistem" di D9; mode web tetap memakai ffmpeg sistem. Agent CLI tetap milik user: app membaca `PATH` dari login shell, dan user bisa mengisi path CLI manual. Folder data tetap `~/.prompt-studio`. Build per OS lewat CI; installer macOS ditandatangani + dinotarisasi, installer Windows ditandatangani. Ditolak: Tauri (perlu Rust + sidecar Node, tiga webview berbeda), NW.js/Neutralino/Electrobun (tooling lebih lemah atau backend harus pindah ke Bun), launcher browser (tidak terasa seperti app). Rencana: [DESKTOP-PLAN.md](DESKTOP-PLAN.md).

## D18 — Auto-update tanpa tanda tangan Apple: updater macOS sendiri, manifest bertanda tangan Ed25519 (mengubah tahap 7 rencana desktop)
Disetujui pemilik 2026-12-10; asumsinya dibuktikan prototipe 2026-12-11. App desktop memperbarui diri dari GitHub Releases. Windows (NSIS) dan Linux AppImage memakai `electron-updater`. macOS memakai updater sendiri karena Squirrel.Mac menolak app tanpa Developer ID: app mengunduh `.zip`, mengekstraknya dengan `ditto` di volume yang sama, memeriksa bundle ID, versi, dan `codesign --verify`, lalu skrip pembantu menukar bundle setelah app keluar (dengan cadangan dan rollback) dan membuka ulang. Versi yang gagal dipasang diingat supaya tidak dicoba ulang terus. `.deb`, pengguna non-admin, dan app yang dijalankan dari luar folder yang bisa ditulis hanya mendapat notifikasi + tautan unduh. Setiap rilis membawa `update-manifest.json` (versi, nama file, ukuran, SHA-256 per platform; SHA-256 karena itu digest yang dilaporkan GitHub per aset, jadi yang dicek saat menandatangani sama dengan yang dicek app) yang ditandatangani Ed25519. Kunci privat hanya ada di Mac pemilik (Keychain, cadangan di password manager), tidak di repo atau GitHub Secrets; app menyimpan daftar kunci publik tepercaya supaya kunci bisa dirotasi. Pembaruan yang manifest-nya tidak bertanda tangan sah ditolak di semua platform, dan versi lebih rendah tidak pernah dipasang. Selama 0.x, pembaruan pra-rilis diikuti secara default. Syaratnya, bundle macOS ditandatangani ad-hoc utuh (`mac.identity: "-"`, tanpa hardened runtime): tanpa itu macOS menyebut app hasil unduhan "damaged" tanpa *Open Anyway*. Pemasangan pertama tetap butuh *Open Anyway*; pembaruan berikutnya tidak, karena file yang diunduh app tidak diberi karantina. Ditolak: menunggu Apple Developer ID (biaya tahunan; ditunda, bukan dibatalkan), mengandalkan identitas ad-hoc untuk Squirrel.Mac (identitas berubah tiap build sehingga ditolak), kunci di GitHub Secrets (siapa pun yang bisa mengubah workflow bisa ikut menandatangani), checksum saja tanpa tanda tangan (akun GitHub yang dibobol cukup untuk menyusupkan pembaruan). Rencana dan hasil prototipe: [AUTO-UPDATE-PLAN.md](AUTO-UPDATE-PLAN.md).

## D19 — Reverse: ubah per bagian menggantikan toggle placeholder (mengubah bagian Reverse di D17 dan PRD §4)
Disetujui pemilik 2026-12-11, untuk dicoba di branch `feat/reverse-parts`; di-merge hanya bila hasilnya lebih baik dari toggle. Setelah prompt jadi, user mengubah Template gaya per bagian: subjek, pose per kemunculan, tiap item outfit, latar, tiap elemen (`panel`, `prop`, `figure`, `scenery`, `graphic`), tiap teks, dan arahan template, masing-masing dengan mode Pertahankan, Placeholder, Tulis sendiri, atau Hapus. Mode yang tersedia bergantung pada jenis bagiannya: `graphic` hanya Pertahankan/Hapus, `figure` dan `scenery` tanpa Placeholder, pose tanpa Hapus, dan teks merek tanpa Pertahankan kecuali "Merek di gambar milik saya" aktif. Replika tidak terpengaruh. Toggle Outfit/Latar/Teks dan dropdown karakter tersimpan dihapus dari UI; "Merek di gambar milik saya" tetap karena memengaruhi Replika. Mode awal meniru default lama. Subjek boleh tidak ada (memperbaiki `[SUBJECT]` di gambar tanpa subjek). Satu bagian bisa punya beberapa lokasi, dan satu perubahan berlaku di semua lokasi. Prompt tetap dirakit app (D5): mengubah bagian tidak memanggil runner. Teks bebas bagian deskriptif dirapikan runner menjadi frasa Inggris lewat JSON satu field, dan teks poster masuk apa adanya. Selain Template, app menulis instruksi edit untuk tombol Edit di Flow, berisi perubahan saja. Instruksi edit dihitung terhadap gambar asli: bagian dengan mode Pertahankan tidak menghasilkan instruksi; sorotan Template tetap dibanding bawaan template. Instruksi edit baru muncul setelah user mengubah setidaknya satu bagian dari bawaannya. Input mendapat "Arahan untuk agent" (instruksi analisis, tidak masuk prompt), terpisah dari "Arahan template". Ditunda: mode Gambar (`@image_N`), dan karakter tersimpan sebagai mode subjek. Klik bagian di gambar dibangun setelah spike bounding box lolos, hanya untuk runner Claude Code dan Codex (lihat `spike/bbox/results.md`). Ditolak: runner merakit seluruh prompt (tidak deterministik, merusak instruksi edit), dan toggle hidup berdampingan dengan panel (dua kontrol untuk hal yang sama). Rencana: [REVERSE-PARTS-PLAN.md](REVERSE-PARTS-PLAN.md).

## D20 — Aturan realisme bersama menggantikan realism tail skill sumber (mengubah D6 untuk tail dan kamera sheet)
Disetujui pemilik 2026-12-12. Realism tail Karakter, Composer, dan Motion tidak lagi disalin kata per kata dari skill sumber, tetapi dirakit dari satu modul `src/core/prompt/realism.ts`: isyarat tekstur per permukaan (kulit, hewan, kain), isyarat tangkapan kamera per gaya dan media (foto/video), lalu daftar *Avoid* untuk kegagalan khas hasil generatif (kulit seperti lilin, kilap plastik, detail terlalu tajam, tampilan render CGI; video menambah wajah berubah bentuk, tungkai bergetar, gerak melayang). Alasannya: model generatif lebih patuh pada isyarat positif yang konkret daripada label abstrak seperti "no-AI look" dan kalimat negasi. Di Karakter, daftar Avoid masuk blok `[Negative: ...]` yang kini juga dipakai subjek manusia; di Composer dan Motion menjadi kalimat terakhir. Kamera sheet Karakter tidak lagi memakai "3D character turnaround photogrammetry … hyper-realistic … 8k" dan layout "digital human lookdev model sheet": sheet menjadi foto referensi studio berlampu datar, karena kata-kata itu mendorong kulit seperti render CG. Label panel dan susunan layout tetap. Swap kata untuk filter Flow (termasuk `skin surface with visible pores` → `high-resolution details` di Composer) sengaja dibiarkan apa adanya. Tujuannya kualitas hasil, bukan menyamarkan asal-usul: app tidak menyentuh watermark atau metadata provenance. Isyarat kulit ditambah sedikit asimetri wajah alami dan beberapa helai rambut lepas. Field `skinTexture` Karakter boleh null dan klausa yang meminta kulit rata atau halus dibuang, karena bertabrakan dengan tail. Celana outfit netral sheet disebut berbahan jersey halus agar tidak ikut di-render ber-rib. Uji awal job 089 (photo-style, intensitas 3): tekstur kain dan kulit membaik, wajah dan rambut masih terlalu rapi; uji A/B sheet 3/4-panel terhadap `main` belum dilakukan.
