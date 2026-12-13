# Rencana MCP untuk Prompt Studio

Status **Tahap 2 menghubungkan operasi media dan job ke backend lokal bersama.** [Hasil tahap 1](../spike/mcp/README.md) dan [pengujian tahap 2](#pengujian-tahap-2). Target produk memakai Codex dan Prompt Studio di komputer dan akun OS yang sama, termasuk saat jendela desktop ditutup. Generate gambar hanya berjalan atas permintaan eksplisit pengguna. Tindakan administratif menunggu konfirmasi pengguna.

Rujukan produk dan arsitektur ada di [PRD](PRD.md), [Keputusan](DECISIONS.md), [Rencana desktop](DESKTOP-PLAN.md), dan [Rencana Generate gambar](IMAGEGEN-PLAN.md).

## Arsitektur

- **Satu backend lokal untuk setiap folder data.** Desktop dan server MCP memulai atau menyambung ke proses backend yang sama melalui IPC lokal khusus akun pengguna. Backend menjadi pemilik `Service`, `Store`, antrean Generate, dan kontrol pembatalan. SQLite, konfigurasi, dan media tetap di folder data yang digunakan sekarang. Kunci proses per folder data mencegah dua backend aktif ketika desktop dan Codex mulai bersamaan.
- **Backend berjalan terpisah dari jendela.** Backend dimulai saat dibutuhkan dari desktop atau Codex, termasuk setelah proses Electron benar-benar ditutup. Menutup desktop atau memutus sesi MCP hanya melepas koneksi. Backend menyelesaikan job aktif sebelum boleh berhenti saat menganggur. Sesi baru bisa mengambil status dengan ID yang sama. Saat backend mati mendadak, job yang terputus diberi status akhir yang jelas. Generate yang terputus tidak dikirim ulang otomatis karena permintaan sebelumnya mungkin sudah memakai kuota.
- **UI dan MCP memakai operasi server yang sama.** Desktop tetap menyajikan UI melalui `app://`. Server function dan handler media mendelegasikan operasi melalui IPC ke backend. Server MCP memakai `stdio` dengan Codex dan memanggil operasi yang sama. Komunikasi antarproses tetap lokal. `src/core` tetap bebas dari MCP, Electron, dan TanStack. Adapter MCP memanggil lapisan server dan mempertahankan batas impor `src/core`.
- **Pisahkan Codex sebagai client dari Codex sebagai runner.** Codex interaktif dapat memanggil Prompt Studio melalui MCP. Proses runner yang diluncurkan Prompt Studio tetap memakai pembatasan D14 dan D22. Uji bahwa runner tidak memuat kembali MCP Prompt Studio dari konfigurasi Codex pengguna, sehingga job analisis dan Generate tidak dapat memanggil diri sendiri.
- **Jalankan dari instalasi yang sama.** Sediakan satu entry point MCP untuk Codex yang memakai artefak backend terpasang, dengan jalur pengembangan yang bisa diuji di repo. Verifikasi dukungan SQLite, `sharp`, ffmpeg/ffprobe bawaan, dan penemuan runner ketika backend dimulai dari Codex dan dari desktop. Gunakan direktori data yang sama dari kedua jalur dan laporkan ketidakcocokan versi protokol saat startup.

Rujukan implementasi saat ini ada di [proses desktop](../desktop/main.ts), [server function](../src/server/api.ts), [Service](../src/server/service.server.ts), dan [antrean Generate](../src/server/imagegen.server.ts). Rujukan transport lokal ada di [dokumentasi MCP stdio](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/serving/stdio.md).

## Cakupan tool

Nama di bawah adalah usulan kontrak. Gunakan skema input yang eksplisit, respons terstruktur, dan ID yang konsisten dengan data aplikasi. Pesan status, peringatan, dan penolakan berbahasa Indonesia. Teks prompt tetap berbahasa Inggris.

| Area | Operasi untuk Codex |
| --- | --- |
| Media, Galeri, dan Sampah | Unggah gambar atau video, cari dan filter Galeri, ambil detail dan pratinjau, ekspor media, lihat referensi pemakaian, pakai ulang media melalui `mediaId`, pindahkan ke Sampah, pulihkan, serta hapus permanen atau kosongkan Sampah dengan konfirmasi. Pertahankan deduplikasi dan perlindungan media yang dirujuk sesuai D21. |
| Impor dari URL | Jalankan sesi impor, baca progres, pilih item carousel, dan batalkan. Minta pilihan titik mulai untuk potongan video 15 detik atau waktu frame untuk slot gambar. Gunakan hasil sebagai `mediaId` dan pertahankan batas, verifikasi binary, serta persetujuan unduhan awal yt-dlp sesuai D23. |
| Job dan Riwayat | Mulai Karakter, Composer dengan semua preset, Motion, atau Reverse. Cek status dan hasil, batalkan, cari di Riwayat, duplikasi, ganti nama, arsipkan, dan pulihkan. Hasil memuat panel prompt, peringatan, dan urutan lampiran. |
| Penyuntingan | Edit teks prompt dan blok, pratinjau draft Composer, regenerasi slot, serta baca, ubah, dan perhalus bagian Reverse sesuai mode yang didukung aplikasi. |
| Karakter Tersimpan | Cari, lihat, simpan dari job, ganti nama, gunakan sebagai referensi, dan hapus dengan konfirmasi. |
| Generate gambar | Lihat kesiapan, uji Generate dengan permintaan eksplisit, buat gambar dari panel Karakter, Composer, atau Reverse, pilih rasio, cek antrean, batalkan, dan ambil hasil dari Galeri. Gunakan teks panel saat ini dan urutan lampiran yang sama dengan desktop. |
| Pengaturan | Lihat runner, model, koneksi tersamarkan, dan kesiapan ffmpeg. Jalankan uji vision. Perubahan jalur runner, koneksi, pengaturan Generate, dan pengaturan update memerlukan konfirmasi. |
| Operasi desktop | Tampilkan info dan status update, buka hasil atau folder log di aplikasi OS, dan jalankan updater yang sudah ada. Saat proses desktop belum berjalan, mulai penghubung desktop sesuai kebutuhan. Laporkan dukungan platform dan batas instalasi dari updater. |

- `start_job` dan `generate_image` segera mengembalikan ID. `get_job`, `get_generation`, dan operasi pembatalan memakai ID tersebut. Gunakan identitas permintaan untuk pengulangan operasi mulai ketika respons terputus. Permintaan baru yang memang bertujuan membuat varian atau Generate ulang tetap menghasilkan ID baru.
- Untuk unggah awal, Codex memberikan path file lokal yang dipilih pengguna. Validasi jenis, ukuran, dan batas durasi lewat jalur unggah yang sama dengan UI. Setelah itu, referensikan lampiran dengan ID Galeri dan gunakan operasi ekspor untuk mengambil hasil. Operasi desktop membuka hasil atau folder yang dikelola aplikasi.
- Pertahankan kontrak di [tipe server](../src/server/contract.ts), validasi runner, batas Motion, dan aturan prompt. Lampirkan panduan urutan gambar dalam hasil untuk pengguna Google Flow.

## Izin Generate dan tindakan administratif

**Generate.** Permintaan untuk menganalisis, menyunting, atau mengambil prompt berhenti setelah operasi itu selesai. Untuk `generate_image` atau uji Generate yang memakai kuota, pelaksanaan memerlukan permintaan pengguna yang jelas untuk tindakan tersebut. Validasi pada spike apakah Codex dapat meneruskan persetujuan pengguna secara tepercaya untuk operasi dan argumen tertentu. Jika tool hanya menerima argumen buatan model, gunakan konfirmasi lokal sebelum memasukkan permintaan ke antrean. Pemeriksaan status Generate tetap dapat dilakukan langsung.

**Administrasi.** Tindakan dari MCP seperti hapus permanen, hapus Karakter Tersimpan, ubah pengaturan runner atau koneksi, dan pasang update dibuat sebagai permintaan tertunda. Tampilkan target dan dampak, misalnya daftar media yang akan dihapus atau versi update yang akan dipasang. Pengguna menyetujui melalui antarmuka lokal tepercaya yang dapat muncul walaupun jendela utama tertutup. Backend mengikat persetujuan sekali pakai dan berumur pendek ke tindakan dan target yang ditampilkan, lalu memvalidasi ulang keadaan sebelum mengeksekusi. Penolakan, kedaluwarsa, perubahan target, atau ketiadaan antarmuka persetujuan membuat operasi tetap belum dijalankan. Untuk pasang update, backend menuntaskan atau menjadwalkan penghentian job aktif sebelum updater mengganti instalasi.

**Koneksi API.** API key dimasukkan lewat antarmuka lokal yang disediakan aplikasi atau lewat env sesuai D10. Hasil tool hanya memuat status dan nilai tersamarkan. Permintaan konfirmasi dan log tidak memuat key, token, atau isi unggahan.

**Catatan keputusan.** D24 menggantikan bagian D17 tentang lokasi backend. Catat perubahan pemicu Generate sebagai entri baru yang menggantikan bagian D22 saat jalur MCP untuk Generate dibangun. Gunakan updater D18 dan penyimpanan lokal D10.

## Tahapan implementasi

1. **Buktikan startup dan koneksi.** Uji satu backend dari Codex `stdio` saat desktop belum berjalan. Uji start bersamaan, sambung ulang, kompatibilitas build desktop, serta jalur konfirmasi pengguna di Codex dan saat desktop ditutup. Putuskan mekanisme IPC dan kemasan entry point berdasarkan hasil uji.
2. **Satukan eksekusi job dan media.** Pindahkan kepemilikan `Service` dan `Store` ke backend bersama. Hubungkan UI dan tool unggah, mulai job, cek hasil, serta batal. Buktikan Reverse dari Codex sampai hasilnya terlihat di desktop, lalu aktifkan ketiga menu lainnya.
3. **Lengkapi alur kerja.** Tambahkan penyuntingan, Karakter Tersimpan, Galeri, Impor dari URL, Riwayat, Arsip, Sampah, pengaturan yang dapat dibaca, dan Generate dengan izin eksplisit. Buktikan pemilihan frame dan potongan sesuai D23 saat desktop tertutup, karena jalur yang ada memakai WebCodecs di UI. Pastikan job lama tetap bisa diakses dan diedit dari kedua klien.
4. **Tambahkan operasi administratif dan desktop.** Hubungkan konfirmasi lokal, pengelolaan runner serta koneksi, hapus permanen, dan updater. Uji build terpasang dan dokumentasikan cara mendaftarkan entry point di Codex serta cara memeriksa status backend.

## Kriteria penerimaan

- Dari Codex lokal, jalankan keempat menu pada saat proses desktop tidak berjalan. Buka desktop setelahnya dan temukan job, prompt, media, peringatan, dan urutan lampiran yang sama. Uji juga akses ke job dari sebelum perubahan.
- Ubah prompt dan kelola media dari kedua klien. Cek bahwa perubahan terlihat setelah pemuatan ulang, bahwa pembatalan dapat dimulai dari kedua sisi, dan bahwa media yang masih dirujuk tetap terlindungi saat penghapusan sudah dikonfirmasi.
- Uji impor URL, pemilihan item carousel, potongan Motion, dan pemilihan frame saat desktop tertutup. Hasil masuk Galeri dengan metadata sumber yang sama dan unduhan awal yt-dlp menunggu persetujuan pengguna.
- Tutup desktop dan putuskan MCP ketika job aktif. Hubungkan kembali dan ambil status berdasarkan ID. Putuskan backend di tengah job dan pastikan status pulih tanpa tertinggal sebagai `running` atau mengulang Generate yang terputus.
- Uji startup bersamaan dan retry setelah respons hilang. Hanya ada satu backend per folder data dan satu job per permintaan mulai yang diulang. Batas antrean Generate berlaku lintas desktop dan MCP.
- Buktikan bahwa analisis dan edit biasa tidak menjalankan Generate. Permintaan Generate yang disetujui memakai panel dan lampiran yang tepat, tampil di Galeri, dan bisa dibatalkan.
- Uji tindakan administratif saat desktop tertutup. Pengguna dapat menolak atau menyetujui target yang ditampilkan. Persetujuan kedaluwarsa, dipakai ulang, atau diberikan untuk target lain tidak menjalankan operasi. Cek bahwa respons dan log tidak membocorkan kredensial.
- Jalankan tes unit, typecheck, lint, dan smoke test instalasi pada platform yang didukung. Gunakan runner palsu untuk pengujian berulang dan lakukan smoke test dengan Codex asli setelah konfigurasi lokal siap.

## Pengujian tahap 2

Entry point MCP hasil build ada di `dist-desktop/mcp.mjs`. Pada macOS, paket desktop bisa menjalankannya memakai binary Electron dari instalasi yang sama dengan `ELECTRON_RUN_AS_NODE=1` dan path ke `Contents/Resources/app.asar/dist-desktop/mcp.mjs`. Untuk pengembangan dengan Node 24, jalankan `pnpm desktop:build` lalu `node scripts/smoke-mcp.mjs`. Untuk menguji paket macOS dan tampilan desktop, tambahkan `--app "/path/to/Character Prompt Studio.app"`.

Smoke test menggunakan Codex app-server dengan konfigurasi dan data sementara serta runner API tiruan. Tes mencakup unggah, deduplikasi, keempat menu, percobaan ulang `start_job`, pembatalan, dan pengambilan hasil setelah worker dimulai ulang. Uji paket macOS arm64 juga membuka Riwayat dan hasil Reverse, membaca sebagian byte video lewat HTTP Range, serta membatalkan job MCP dari tombol **Batalkan**. Dukungan paket Linux dan Windows masih memerlukan verifikasi pada platform masing-masing.
