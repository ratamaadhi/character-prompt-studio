# Rencana: setup agent dan multi-akun

Status: **disetujui pemilik 2026-12-26**, langkah 1 lolos di Windows; login di Linux belum diuji. Bukti: [spike/results/agent-accounts.md](../spike/results/agent-accounts.md).

Keputusan: D35 dan D36 di [DECISIONS.md](DECISIONS.md).

## Urutan kerja

1. Uji isolasi di Windows dan Linux. Hasilnya menentukan apakah Antigravity bisa dirilis di sana.
2. **Selesai:** installer agent di `src/core/agents`, memakai ulang bagian unduh yt-dlp. Belum ada tampilannya. Antigravity di Linux ditolak sampai tes loginnya lolos.
3. **Selesai, login sungguhan lolos di macOS (2026-12-26):** akun, login, status, logout, dan hapus di `src/core/agents/account.ts` dan `src/server/agents.server.ts`. Login ditolak bila token tidak ada di folder akun. API key dari shell tidak ikut dipakai. Belum ada tampilannya.
4. **Selesai:** akun di pemilih runner, job, daftar model, tes vision, dan Generate. Logout dan hapus akun yang sedang dipakai ditolak. Proses ulang memakai agent di bilah atas (D36).
5. **Selesai:** layar "Siapkan agent" (`/setup`, dibuka dari bilah atas saat belum ada agent), bagian "Agent & akun" di Pengaturan, dan pilihan akun Codex untuk Generate. Lewat MCP, akun terlihat di `list_runners` dan akun Generate dipilih dengan `set_imagegen_account`. Login lewat tampilan ini belum diuji dengan akun sungguhan.
6. **Selesai:** paket ChatGPT ditanyakan ke `codex app-server` sebelum Generate ditampilkan siap; paket Free ditandai tidak tersedia. Kuota habis punya pesan sendiri dan tidak lagi tercatat sebagai gagal tes vision atau gagal uji Generate. Pola pesannya diambil dari teks di dalam `codex` 0.180 dan `agy` 1.6.4; kuota habis dan akun Free belum diuji dengan akun sungguhan.
7. Tes dengan CLI palsu dan smoke test di tiga OS.
