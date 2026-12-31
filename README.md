# Character Prompt Studio

Aplikasi desktop lokal yang mengubah foto atau video referensi menjadi prompt terstruktur untuk Google Flow. Analisisnya dikerjakan agent AI milik Anda sendiri, di komputer Anda.

Prompt berbahasa Inggris, bisa disunting per bagian, dan disertai urutan lampiran gambar untuk Flow.

![Halaman Karakter: foto maskot di kiri, prompt Base per bagian di kanan](docs/images/karakter.webp)

## Yang bisa dilakukan

| Menu | Masukan | Hasil |
|---|---|---|
| **Karakter** | 1 foto orang dewasa atau hewan | Prompt Base dan Sheet yang konsisten; bisa disimpan sebagai Karakter Tersimpan |
| **Composer** | Sampai 4 gambar | Matching, Ganti Outfit, Ganti Background, atau Ganti Pose |
| **Motion** | 1 foto dan 1 video (15 detik) | Prompt gerakan yang meniru video referensi |
| **Reverse** | 1 gambar | Satu prompt dengan gaya gambar itu dan isi yang Anda ganti sendiri |

Selain itu:

- **Galeri, Riwayat, dan Arsip** untuk memakai ulang media dan membuka lagi hasil lama.
- **Impor dari URL** postingan (Instagram, TikTok, Pinterest, YouTube, dan lainnya) lewat yt-dlp.
- **Generate gambar** langsung dari prompt lewat Codex atau ComfyUI milik Anda, sebagai pilihan selain Google Flow.
- **MCP** supaya agent Anda bisa menjalankan semua itu dari percakapan.

**Composer**, mode Ganti Outfit:

![Halaman Composer: dua gambar referensi dan prompt Ganti Outfit dengan urutan lampiran](docs/images/composer.webp)

**Galeri**:

![Halaman Galeri berisi gambar referensi yang pernah dipakai](docs/images/galeri.webp)

## Unduh dan pasang

Unduh dari [halaman Releases](https://github.com/ratamaadhi/character-prompt-studio/releases), pilih rilis teratas.

| Sistem | File |
|---|---|
| Mac Apple Silicon (M1 dan seterusnya) | `…-mac-arm64.dmg` |
| Mac Intel | `…-mac-x64.dmg` |
| Windows 10/11 64-bit | `…-win-x64-setup.exe` |
| Linux | `…-linux-x64.AppImage` |
| Ubuntu/Debian | `…-linux-x64.deb` |

Installer belum ditandatangani secara digital, jadi sistem operasi memperingatkan saat pertama dibuka:

- **macOS:** seret aplikasi ke **Applications**, coba buka, klik **Done** (jangan **Move to Trash**), lalu buka **System Settings → Privacy & Security → Open Anyway**.
- **Windows:** di layar "Windows protected your PC", klik **More info → Run anyway**.
- **Linux AppImage:** `chmod +x` filenya, lalu jalankan. Sebagian distro memerlukan `libfuse2`.
- **Linux `.deb`:** `sudo apt install ./<nama-file>.deb`.

## Yang dibutuhkan

Salah satu dari berikut:

- Langganan untuk salah satu agent AI: **Claude Code**, **Codex**, **OpenCode**, atau **Antigravity**. Mulai versi 0.9.0, Codex dan Antigravity bisa dipasang dari app bila belum ada, masing-masing dengan beberapa akun.
- Koneksi API kompatibel OpenAI dengan key milik Anda, diisi di **Pengaturan**.

FFmpeg untuk mengolah video sudah disertakan di installer. Bila agent tidak terdeteksi, isi path-nya di **Pengaturan → Runner & tes vision**.

Generate gambar punya syarat tambahan. Atur mesin bawaannya di **Pengaturan → Generate gambar**. Bila alamat ComfyUI juga diisi, mesin bisa dipilih per job di tombol Generate.

- **Codex** (bawaan): versi 0.175.0 atau lebih baru dengan login ChatGPT berpaket berbayar.
- **ComfyUI**: server ComfyUI yang sedang berjalan dengan model FLUX.2 Klein 4B. File yang belum ada disebutkan di Pengaturan. Prompt dan foto referensi dikirim ke alamat yang Anda isi dan fotonya tersimpan di sana. ComfyUI tidak punya login, jadi pakai alamat di komputer sendiri atau jaringan pribadi.

## Pakai lewat agent (MCP)

Tersedia mulai versi 0.5.0, untuk Codex, Claude Code, Antigravity, dan OpenCode. Tempel pesan ini ke agent Anda setelah aplikasi terpasang:

```text
Pasang MCP Character Prompt Studio di agent ini. Ikuti panduan di
https://raw.githubusercontent.com/ratamaadhi/character-prompt-studio/main/docs/MCP-SETUP.md
untuk sistem operasi saya, lalu beri tahu cara mengeceknya.
```

Mulai versi 0.5.1, pesan ini dan perintah per agent juga ada di **Pengaturan › MCP**, sudah berisi lokasi aplikasi Anda. Perintah manual, contoh pemakaian, dan daftar tool ada di [panduan MCP](docs/MCP-SETUP.md).

## Data dan privasi

Riwayat, karakter, dan media disimpan di `~/.prompt-studio` (Windows: `C:\Users\<nama>\.prompt-studio`). Foto, video, prompt, Riwayat, dan Galeri tidak pernah dikirim ke server kami. Gambar dan video referensi hanya dikirim ke agent atau API yang Anda pilih.

App desktop meminta masuk dengan akun Google (sejak 0.8.0). Mulai 0.15.0, trial 30 hari dengan fitur penuh dihitung sejak job analisis atau Generate gambar pertama yang berhasil, dan sambungan internet diperlukan untuk memulainya. Sesudah itu tersedia langganan bulanan, langganan tahunan, atau lisensi sekali beli; harga tampil di halaman Akun. Server akun hanya menerima nama, email, serta nama dan sistem operasi komputer ([Kebijakan Privasi](https://cps.tamaspace.web.id/privacy)). Mode web lokal dari source tidak memakai akun.

## Untuk pengembang

Butuh Node.js 24 atau lebih baru dan pnpm 11.

```sh
pnpm install
pnpm dev            # versi web di http://127.0.0.1:3000 (memakai ffmpeg sistem)
pnpm test
pnpm typecheck
pnpm ffmpeg:fetch   # sekali saja, sebelum membuat installer
pnpm desktop        # build lalu jalankan versi desktop
pnpm desktop:preview # sama, tetapi berdampingan dengan app terpasang
pnpm desktop:dist   # buat installer
```

Pull request tidak dites otomatis, jadi jalankan `pnpm typecheck` dan `pnpm test` secara lokal sebelum merge. CI menjalankannya setelah merge ke `main` dan saat build tag rilis.

`pnpm desktop:preview` menyimpan datanya di `~/.prompt-studio-dev`, terpisah dari app terpasang, dan data itu tetap ada setelah app ditutup. Hapus folder itu untuk mulai dari kosong. Tautan login tetap milik app terpasang, jadi masuk di app preview dengan menempel kode dari halaman browser. Keluar dari app preview (Cmd+Q) sebelum menjalankan perintahnya lagi.

Logika inti ada di `src/core` (TypeScript murni), UI dan server di `src`, kulit Electron di `desktop`. Spesifikasi ada di [PRD](docs/PRD.md) dan alasan tiap pilihan di [Keputusan](docs/DECISIONS.md).

## Lisensi

Hak cipta dilindungi. Kode ini belum berlisensi open source, jadi tidak boleh disalin, diubah, atau disebarkan ulang tanpa izin pemilik. Komponen pihak ketiga, termasuk FFmpeg yang disertakan, mengikuti lisensinya masing-masing; daftarnya tampil di dalam aplikasi.
