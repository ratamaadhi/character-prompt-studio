# Rencana: setup agent dan multi-akun

Status: **disetujui pemilik 2026-12-26**, langkah 1 lolos di Windows; login di Linux belum diuji. Bukti: [spike/results/agent-accounts.md](../spike/results/agent-accounts.md).

Keputusan: D35 di [DECISIONS.md](DECISIONS.md).

## Urutan kerja

1. Uji isolasi di Windows dan Linux. Hasilnya menentukan apakah Antigravity bisa dirilis di sana.
2. Installer agent di `src/core`, memakai ulang bagian unduh dan verifikasi yt-dlp yang sama.
3. Penyimpanan akun, login, status, logout, dan hapus.
4. Akun di pemilih runner, job, daftar model, tes vision, dan Generate.
5. Layar "Siapkan agent", bagian Agent di Pengaturan, dan MCP, dalam dua bahasa.
6. Cek paket ChatGPT sebelum menampilkan Generate sebagai siap, dan pesan khusus saat kuota habis.
7. Tes dengan CLI palsu dan smoke test di tiga OS.
