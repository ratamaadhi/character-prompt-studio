<!-- Template for the desktop release notes. The release job in .github/workflows/desktop.yml replaces
     {{VERSION}} with the tag's version and puts the result on top of GitHub's generated change list.
     File names must match artifactName in electron-builder.yml.
     Rewrite "Yang baru di X.Y.Z" for every release: 3-5 points in Indonesian, written for users, no code
     names. The website shows only that section, and the release job fails if it names another version. -->
Character Prompt Studio {{VERSION}} untuk macOS, Windows, dan Linux.

## Yang baru di 0.15.0

- **Trial 30 hari sejak hasil pertama:** untuk akun baru, hitungan tidak lagi dimulai saat masuk, tetapi saat job analisis atau Generate gambar pertama berhasil. Perlu sambungan internet untuk memulainya. Trial yang masih berjalan pada hari rilis digenapkan menjadi 30 hari; trial yang sudah habis tidak ditambah.
- **Pilihan Bulanan, Tahunan, atau Permanen:** pilih paket di halaman **Akun**, lalu bayar lewat WhatsApp. Tidak ada tagihan otomatis. Harga ada di [situs kami](https://cps.tamaspace.web.id/#harga).
- **Status dan pengingat langganan:** halaman **Akun** menampilkan paket dan tanggal habisnya. Aplikasi mengingatkan 3 hari (Bulanan) atau 14 hari (Tahunan) sebelum habis. Setelah habis ada tenggang 3 hari dengan semua fitur, lalu aplikasi menjadi baca saja.
- **Sudah membeli Permanen?** Tidak ada yang berubah, dan Anda tidak perlu melakukan apa-apa.

## Unduh

| Sistem | File |
|---|---|
| Mac Apple Silicon (M1, M2, M3, dst.) | `Character-Prompt-Studio-{{VERSION}}-mac-arm64.dmg` |
| Mac Intel | `Character-Prompt-Studio-{{VERSION}}-mac-x64.dmg` |
| Windows 10/11 (64-bit) | `Character-Prompt-Studio-{{VERSION}}-win-x64-setup.exe` |
| Linux (semua distro) | `Character-Prompt-Studio-{{VERSION}}-linux-x64.AppImage` |
| Linux Ubuntu/Debian | `Character-Prompt-Studio-{{VERSION}}-linux-x64.deb` |

Tidak yakin Mac Anda jenis yang mana? Klik menu Apple → **About This Mac**. Jika tertulis "Chip Apple M…", pilih Apple Silicon. Jika tertulis "Processor Intel…", pilih Intel.

## Yang dibutuhkan

Aplikasi ini memakai agent AI dengan langganan Anda sendiri, terpisah dari paket Character Prompt Studio: Claude Code, Codex, OpenCode, atau Antigravity. Cukup satu. Jika sudah terpasang dan login di komputer Anda, agent itu langsung dipakai. Jika belum ada, pasang Codex atau Antigravity dari layar **Siapkan agent** di aplikasi (unduhan sekitar 100–335 MB). ffmpeg untuk mengolah video sudah disertakan, jadi tidak perlu dipasang sendiri.

Jika agent Anda tidak terdeteksi, buka **Pengaturan**, bagian **Runner & tes vision**, lalu isi path ke file agent-nya secara manual.

## Akun dan trial

Aplikasi meminta masuk dengan akun Google, dan akun dibuat otomatis saat pertama kali masuk. Trial 30 hari dengan semua fitur dimulai saat job analisis atau Generate gambar pertama berhasil. Perlu sambungan internet untuk memulainya: jika hasil pertama sudah jadi tetapi trial belum tercatat, job baru dan Generate menunggu sampai tercatat.

| Paket | Masa aktif |
|---|---|
| Bulanan | 30 hari |
| Tahunan | 365 hari |
| Permanen | Sekali bayar, update sampai sebelum versi 2.0 |

- Semua paket membuka semua fitur, dibayar lewat WhatsApp dari halaman **Akun**, tanpa tagihan otomatis.
- Satu akun untuk 3 komputer. Komputer lama bisa Anda lepas sendiri dari halaman **Akun**.
- Setelah trial habis, atau setelah langganan dan tenggang 3 harinya lewat, aplikasi menjadi baca saja. Riwayat, Galeri, dan prompt lama tetap bisa dibuka dan disalin. Job baru, Generate, dan alat MCP yang mengubah data terkunci sampai Anda membeli atau memperpanjang.
- Harga dan cara membeli ada di [cps.tamaspace.web.id](https://cps.tamaspace.web.id/#harga).

## Cara memasang

Installer versi ini belum ditandatangani secara digital. Karena itu sistem operasi akan menampilkan peringatan saat pertama kali aplikasi dibuka. Ini wajar dan cukup dilakukan sekali.

### macOS
1. Buka file `.dmg`, lalu seret **Character Prompt Studio** ke folder **Applications**.
2. Buka aplikasinya dari Applications. macOS akan menolak membukanya ("Not Opened" / "Apple could not verify…"). Klik **Done**. **Jangan klik Move to Trash**, karena tombol itu menghapus aplikasinya.
3. Buka **System Settings → Privacy & Security**, gulir ke bawah, lalu klik **Open Anyway** di samping pesan tentang Character Prompt Studio.
4. Masukkan password Mac Anda jika diminta, lalu klik **Open Anyway** sekali lagi.

### Windows
1. Jalankan `Character-Prompt-Studio-{{VERSION}}-win-x64-setup.exe`.
2. Jika muncul layar biru "Windows protected your PC", klik **More info**, lalu **Run anyway**.
3. Ikuti langkah instalasi. Aplikasi bisa dibuka dari Start Menu.

### Linux
- **AppImage:** jadikan file bisa dijalankan dengan `chmod +x Character-Prompt-Studio-{{VERSION}}-linux-x64.AppImage`, lalu jalankan. Beberapa distro memerlukan paket `libfuse2`.
- **.deb:** pasang dengan `sudo apt install ./Character-Prompt-Studio-{{VERSION}}-linux-x64.deb`, lalu buka dari menu aplikasi.

## Pakai lewat agent (MCP)

Mulai versi 0.5.0, Codex, Claude Code, Antigravity, dan OpenCode bisa menjalankan aplikasi ini lewat MCP. Tempel pesan ini ke agent Anda setelah aplikasi terpasang:

```text
Pasang MCP Character Prompt Studio di agent ini. Ikuti panduan di
https://raw.githubusercontent.com/ratamaadhi/character-prompt-studio/main/docs/MCP-SETUP.md
untuk sistem operasi saya, lalu beri tahu cara mengeceknya.
```

Mulai versi 0.5.1, pesan ini dan perintah per agent juga ada di **Pengaturan › MCP**, sudah berisi lokasi aplikasi Anda. Langkah manual dan daftar tool ada di [panduan MCP](https://github.com/ratamaadhi/character-prompt-studio/blob/v{{VERSION}}/docs/MCP-SETUP.md). Langkah untuk Windows dan Linux belum diuji.

## Pembaruan otomatis

Mulai versi 0.2.0, aplikasi memeriksa versi baru saat dibuka lalu sehari sekali, mengunduhnya di latar belakang, dan menawarkan **Mulai ulang & perbarui**. Hanya rilis yang tanda tangannya cocok yang dipasang. Pengaturannya ada di **Pengaturan › Pembaruan**.

- Jika pemeriksaan pembaruan gagal di versi 0.11.0 atau sebelumnya, coba jaringan lain atau pasang versi ini secara manual satu kali.
- Jika Anda masih memakai versi 0.1.x, pasang versi ini secara manual satu kali. Setelah itu pembaruan berjalan dari dalam aplikasi.
- **macOS:** aplikasi harus berada di folder **Applications**, dan akun Mac Anda harus akun admin. Pembaruan tidak meminta **Open Anyway** lagi.
- **Linux `.deb`:** aplikasi memberi tahu versi baru, tetapi pemasangannya tetap manual. Pakai AppImage jika ingin pembaruan otomatis.

## Data Anda

Riwayat, karakter, dan media disimpan di komputer Anda di folder `~/.prompt-studio` (Windows: `C:\Users\<nama>\.prompt-studio`). Folder ini sama dengan yang dipakai versi web, jadi riwayat lama Anda tetap terbaca. Foto, video, prompt, Riwayat, dan Galeri tidak pernah dikirim ke server kami. Gambar dan video hanya dikirim ke agent AI yang Anda pilih. Jika Anda memilih ComfyUI, foto dan prompt untuk Generate dikirim ke alamat ComfyUI Anda dan bisa tersimpan di sana.

Server akun hanya menerima data akun Google Anda (nama dan email) serta nama dan sistem operasi komputer, untuk trial, pembelian, dan batas perangkat. Rinciannya ada di [Kebijakan Privasi](https://cps.tamaspace.web.id/privacy).

## Keterbatasan yang diketahui

- Video berformat AV1 belum bisa diproses.
- Memasang Codex dari aplikasi bisa ditolak sementara di jaringan yang dipakai banyak orang, karena GitHub membatasi permintaan per jaringan. Coba lagi sekitar satu jam kemudian atau pakai jaringan lain.
- Linux: masuk ke Antigravity dari aplikasi tidak bisa dilakukan dalam sesi SSH, dan belum diuji di desktop dengan keyring (misalnya GNOME Keyring).
- Composer: tanpa panduan pose, arah badan dan kepala bisa berbeda dari foto referensi. Bentuk tubuh karakter juga bisa sedikit berubah saat memakai pakaian longgar.
- ComfyUI: wajah biasanya tidak sama dengan foto referensi, dan pose atau tangan bisa salah. Pakai Codex bila itu harus tepat. Workflow ComfyUI buatan sendiri belum bisa dipakai.
- Reverse: gaya hasil bisa sedikit berbeda dari gambar asli, misalnya tebal garis, bentuk huruf, atau warna latar.
- Karakter di Google Flow: perubahan bentuk tubuh dan panjang rambut sering kurang terlihat. Untuk bentuk tubuh, buat Base di Codex dulu, lalu pakai gambarnya sebagai referensi di Flow.
- Motion: jika latar diganti lewat foto karakter, gerakan tangan yang cepat bisa kurang mengikuti video asli.
