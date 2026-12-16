# Prompt Studio

Web app lokal yang menganalisis foto/video referensi lewat agent AI milik user dan menghasilkan prompt terstruktur untuk Google Flow. Spesifikasi: [docs/PRD.md](docs/PRD.md).

## Sebelum mengubah arsitektur

Baca [docs/DECISIONS.md](docs/DECISIONS.md) sebelum menyentuh runner, stack, penyimpanan, atau aturan prompt. Keputusan di sana final; bila sebuah tugas tampak menuntut kebalikannya, berhenti dan tanyakan pemilik proyek, lalu catat keputusan baru sebagai entri yang menggantikan entri lama.

## Batas modul

- `src/core` adalah TypeScript murni: adapter runner, modul prompt, skema JSON, ekstraksi frame. Ia hanya diimpor oleh lapisan TanStack Start, tidak pernah sebaliknya.
- Modul prompt diturunkan dari skill sumber di `docs/reference/source-skills/`. Folder itu adalah arsip acuan; biarkan isinya sama dengan aslinya.

## Bahasa

Antarmuka mendukung English (default) dan Bahasa Indonesia. Teks UI yang dikendalikan aplikasi mengikuti pilihan bahasa bersama. Peringatan dan alasan penolakan dari model memakai bahasa yang aktif saat operasi dimulai. Prompt yang dihasilkan, kode, dan nama identifier dalam bahasa Inggris. Pertahankan bahasa teks sumber dan teks buatan pengguna.
