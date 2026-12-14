# Hasil tahap 1 MCP Prompt Studio

Prototipe ini menguji startup dan koneksi di macOS arm64. Gunakan folder data uji yang terpisah. Tool `backend_status` membaca status runtime, sedangkan `request_example_confirmation` hanya menampilkan dialog untuk tindakan contoh jika diaktifkan. Operasi job, Galeri, Generate, dan administrasi masuk tahap berikutnya dalam [rencana MCP](../../docs/MCP-PLAN.md).

## Temuan

- **IPC lokal.** MCP memakai `stdio` untuk Codex. Backend menerima HTTP internal lewat Unix domain socket di direktori privat `0700`. Path pendek diturunkan dari path kanonis folder data. Worker memegang transaksi SQLite di database kunci terpisah, sehingga hanya satu worker dapat memasang socket. Saat worker mati mendadak, OS melepas kunci dan worker berikutnya membersihkan socket yatim. Enam klien dengan dua ejaan path, sambung ulang, dan restart setelah penghentian paksa lulus. Implementasi ini memakai IPC berbasis Unix. Windows masih memerlukan transport dengan pembatasan akses yang setara.
- **Codex.** `mcpServerStatus/list` dan `mcpServer/tool/call` berhasil melalui Codex CLI 0.177.4. Tes memakai `CODEX_HOME` sementara, thread sementara, dan tanpa `turn/start`. Rujukan untuk [kontrak app-server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md).
- **Distribusi macOS.** Paket `.app` arm64 dengan tanda tangan ad hoc lulus `codesign --verify --deep --strict`. Binary Electron membuka entry point dari `app.asar` dengan `ELECTRON_RUN_AS_NODE=1`, lalu menjalankan backend yang memuat SQLite, `sharp`, dan ffmpeg/ffprobe dari `Resources/ffmpeg`. Build prototipe terpisah dari `desktop:build`. Hasil ini membuktikan jalur paket di macOS. Launcher instalasi dan verifikasi platform lain masih perlu diselesaikan.
- **Konfirmasi.** MCP `tools/call` tidak menyediakan bukti persetujuan pengguna yang bisa diikat ke argumen. Prompt dan izin yang disimpan oleh host Codex bergantung pada konfigurasi host. Pilihan tahap berikutnya adalah menyimpan permintaan dan persetujuan sekali pakai di backend, lalu meminta persetujuan melalui UI lokal. Prototipe membuktikan dialog native macOS tanpa jendela Prompt Studio. Tes otomatis juga memeriksa penolakan, waktu habis, dan dialog yang tidak tersedia. Rujukan untuk [konfigurasi persetujuan Codex](https://github.com/openai/codex/blob/main/codex-rs/config/src/mcp_types.rs) dan [konstruksi permintaan MCP](https://github.com/openai/codex/blob/main/codex-rs/rmcp-client/src/rmcp_client.rs).
- **Integrasi desktop.** `Service`, `Store`, dan startup aplikasi tetap berjalan melalui jalur yang ada selama prototipe. Saat backend produksi dipindahkan pada tahap berikutnya, desktop perlu menyambung ke worker yang sama. Updater juga perlu menghentikan worker dengan tertib sebelum mengganti paket yang masih dipakai worker.

## Uji lokal

```sh
pnpm test:mcp-spike
PROMPT_STUDIO_SPIKE_CODEX=1 pnpm test:mcp-spike
PROMPT_STUDIO_SPIKE_ELECTRON="$(node -p 'require("electron")')" pnpm test:mcp-spike
PROMPT_STUDIO_SPIKE_NATIVE=1 pnpm test:mcp-spike
```

Uji Electron membutuhkan Codex dan ffmpeg/ffprobe di `PATH` atau direktori ffmpeg yang ditunjukkan oleh `PROMPT_STUDIO_FFMPEG_DIR`. Baris terakhir membuka dialog contoh macOS dengan batas waktu 10 detik.

Untuk menguji paket macOS, siapkan [ffmpeg bawaan](../../desktop/resources/ffmpeg/README.md), jalankan `pnpm desktop:build`, lalu `pnpm exec vite build -c spike/mcp/vite.config.mjs`. Buat paket direktori dengan `pnpm exec electron-builder --mac --arm64 --dir --publish never`. Arahkan `PROMPT_STUDIO_SPIKE_ELECTRON` ke binary di `Contents/MacOS` dan `PROMPT_STUDIO_SPIKE_ENTRY` ke `Contents/Resources/app.asar/dist-desktop/mcp-spike/server.mjs`.

```sh
PROMPT_STUDIO_SPIKE_EXPECT_BUNDLED=1 PROMPT_STUDIO_SPIKE_CODEX=1 \
  node --test --test-name-pattern='runtime Electron|Codex app-server' spike/mcp/smoke.mjs
```
