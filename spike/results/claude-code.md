# Spike runner: Claude Code

**Hasil: PASS** — `claude` 2.1.337, macOS, 2026-12-07. Ulangi: `node spike/claude.mjs [model]` (default `haiku`).

## Perintah

Dijalankan dengan `cwd` = folder sementara baru (`mkdtemp`), dihapus setelah selesai.

```
claude -p \
  --input-format stream-json \
  --output-format stream-json \
  --verbose \
  --json-schema '<isi schema.json, inline>' \
  --model haiku \
  --tools "" \
  --strict-mcp-config \
  --safe-mode \
  --disable-slash-commands \
  --permission-mode dontAsk \
  --permission-prompts none \
  --no-session-persistence \
  --system-prompt 'You analyze reference images and answer with structured data.'
```

| Flag | Guna |
|---|---|
| `--output-format stream-json` | Wajib bila input `stream-json` (`json` ditolak). |
| `--verbose` | Wajib bila output `stream-json` di mode `-p`. |
| `--tools ""` | Tanpa tool bawaan: tidak ada shell, baca, atau edit file. |
| `--strict-mcp-config` | Tanpa server MCP milik user. |
| `--safe-mode` | CLAUDE.md, hooks, skills, plugin user dimatikan; login tetap jalan. |
| `--disable-slash-commands` | Skill/command mati. |
| `--permission-mode dontAsk`, `--permission-prompts none` | Apa pun yang butuh izin otomatis ditolak. |
| `--no-session-persistence` | Sesi tidak disimpan ke disk. |
| `--system-prompt` | Mengganti system prompt default Claude Code. |

## Cara gambar dikirim

Satu baris JSON ke stdin, lalu stdin ditutup. Tidak ada file gambar di folder job.

```json
{"type":"user","message":{"role":"user","content":[
  {"type":"image","source":{"type":"base64","media_type":"image/png","data":"<base64>"}},
  {"type":"text","text":"<prompt>"}
]}}
```

## Cara JSON dipaksakan

`--json-schema` menerima **JSON inline**, bukan path file. CLI mendaftarkan tool sintetis `StructuredOutput`; event `init` menampilkan `tools: ["StructuredOutput"]` dan `mcp_servers: []`. Hasilnya ada di event terakhir `type: "result"`, field `structured_output` (sudah berupa objek). Field `result` berisi teks JSON yang sama pada run ini.

## Hasil run

| | |
|---|---|
| `check.mjs` | `PASS` |
| Exit code | 0 |
| Durasi | 2,6 s total proses; `duration_ms` 1393; `duration_api_ms` 1148 |
| Model | `--model haiku` → `claude-haiku-5-5` |
| Turn | `num_turns` 2, `stop_reason` `tool_use` (normal untuk structured output) |
| Token | input 2, cache write 1728 (1 jam), cache read 0, output 171, thinking 0 |
| File di folder job | 0 |

CLI juga melaporkan `total_cost_usd` / `modelUsage[..].costUSD` (0,00043, basis harga daftar). PRD tidak menampilkan estimasi biaya, jadi abaikan.

Jalur gagal yang diuji (model tidak ada): exit 1, event `result` dengan `subtype: "success"`, `is_error: true`, `api_error_status: 404`, pesan di `result`, 0 token.

## Risiko dan catatan untuk adapter

- **Sukses ditentukan oleh** exit 0 **dan** `is_error === false` **dan** ada `structured_output`. `subtype: "success"` saja menipu (muncul juga saat error API).
- **Tetap validasi di app.** Bila model menolak (aturan keamanan), `structured_output` kemungkinan tidak ada; tampilkan teks `result` sebagai alasan. Jalur ini belum diuji.
- **Token input = `input_tokens` + `cache_creation_input_tokens` + `cache_read_input_tokens`.** `input_tokens` saja (2) menyesatkan. `modelUsage` bisa memuat lebih dari satu model.
- **Jangan pakai `--bare`**: ia mematikan login OAuth/keychain (hanya `ANTHROPIC_API_KEY`), sehingga langganan user tidak terpakai.
- **`--safe-mode` tidak mematikan semuanya**: kebijakan admin (managed settings) tetap berlaku, dan menurut `--help` izin dari settings tetap berjalan. Yang menjamin tanpa tool adalah `--tools ""` + `--strict-mcp-config`. Adapter sebaiknya memeriksa `init.tools` hanya berisi `StructuredOutput`.
- **"Read-only sandbox" (D4)**: CLI ini tidak punya flag sandbox seperti itu. Jaminannya adalah tidak adanya tool, bukan sandbox OS.
- **Timeout/batal**: tidak ada flag timeout; app harus membunuh process group (`detached: true`, `kill(-pid)`). Jalur timeout 180 s belum diuji.
- **Env induk**: spike membuang `CLAUDECODE` dan variabel sesi `CLAUDE_CODE_*` karena dijalankan dari dalam Claude Code. Lakukan hal sama bila server dev bisa dijalankan dari terminal agent. Pengaruhnya bila tidak dibuang belum diuji.
- **PATH**: `claude` ada di `~/.local/bin`; server harus mewarisi PATH itu.
- **Versi**: beberapa flag (`--safe-mode`, `--permission-prompts`, `--tools`) bisa tidak ada di versi lama. Deteksi versi saat startup; minimum versi belum diketahui.
- **Ukuran**: hanya diuji dengan PNG 512×512. Gambar 2048 px dan banyak gambar (Composer, 4 blok) belum diuji; set `media_type` sesuai file asli.
- **Model**: hanya `haiku` yang diuji.
