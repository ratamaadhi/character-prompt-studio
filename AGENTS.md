# Prompt Studio

Web app lokal yang menganalisis foto/video referensi lewat agent AI milik user dan menghasilkan prompt terstruktur untuk Google Flow. Spesifikasi: [docs/PRD.md](docs/PRD.md).

## Sebelum mengubah arsitektur

Baca [docs/DECISIONS.md](docs/DECISIONS.md) sebelum menyentuh runner, stack, penyimpanan, atau aturan prompt. Keputusan di sana final; bila sebuah tugas tampak menuntut kebalikannya, berhenti dan tanyakan pemilik proyek, lalu catat keputusan baru sebagai entri yang menggantikan entri lama.

## Batas modul

- `src/core` adalah TypeScript murni: adapter runner, modul prompt, skema JSON, ekstraksi frame. Ia hanya diimpor oleh lapisan TanStack Start, tidak pernah sebaliknya.
- Modul prompt diturunkan dari skill sumber di `docs/reference/source-skills/`. Folder itu adalah arsip acuan; biarkan isinya sama dengan aslinya.

## Bahasa

Teks UI dalam bahasa Indonesia, termasuk peringatan dan alasan penolakan yang dikembalikan `src/core` (yang ditulis model pun diminta berbahasa Indonesia). Prompt yang dihasilkan, kode, dan nama identifier dalam bahasa Inggris.
