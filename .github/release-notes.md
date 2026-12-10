<!-- Template for the desktop release notes. The release job in .github/workflows/desktop.yml replaces
     {{VERSION}} with the tag's version and puts the result on top of GitHub's generated change list.
     File names must match artifactName in electron-builder.yml. -->
Character Prompt Studio {{VERSION}} untuk macOS, Windows, dan Linux.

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

Aplikasi ini memakai agent AI yang sudah terpasang dan login di komputer Anda: Claude Code, Codex, OpenCode, atau Antigravity. Minimal satu harus terpasang. ffmpeg untuk mengolah video sudah disertakan, jadi tidak perlu dipasang sendiri.

Jika agent Anda tidak terdeteksi, buka **Pengaturan**, bagian **Runner & tes vision**, lalu isi path ke file agent-nya secara manual.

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

## Data Anda

Riwayat, karakter, dan media disimpan di komputer Anda di folder `~/.prompt-studio` (Windows: `C:\Users\<nama>\.prompt-studio`). Folder ini sama dengan yang dipakai versi web, jadi riwayat lama Anda tetap terbaca. Tidak ada data yang dikirim ke server kami. Gambar dan video hanya dikirim ke agent AI yang Anda pilih.

## Keterbatasan yang diketahui

- Video berformat AV1 belum bisa diproses.
- Belum ada pembaruan otomatis. Versi baru perlu diunduh dan dipasang ulang dari halaman ini.
