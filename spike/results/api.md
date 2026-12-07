# Spike: runner API kompatibel OpenAI

**Hasil: PASS** di ketiga jalur output terstruktur.

- Endpoint: `POST {PROMPT_STUDIO_API_BASE_URL}/chat/completions` (router 9router milik user).
- Model diminta `cx/gpt-6.1-terra`; respons melaporkan `gpt-6.1-terra`.
- Gambar: `content` array berisi `{type:"text"}` + `{type:"image_url", image_url:{url:"data:image/png;base64,..."}}`.
- Script: `node spike/api.mjs`. `SPIKE_MODES=json_object,prompt` memaksa jalur tertentu.

| Jalur | `response_format` | Status | Waktu | Token (in/out) | check.mjs |
|---|---|---|---|---|---|
| json_schema | `{type:"json_schema", json_schema:{name, strict:true, schema}}` | 200 | 4,2 dtk | 417 / 58 | PASS |
| json_object | `{type:"json_object"}` | 200 | 4,1 dtk | 417 / 58 | PASS |
| prompt | tidak dikirim | 200 | 2,7 dtk | 417 / 54 | PASS |

`usage` tersedia (`prompt_tokens`, `completion_tokens`, `total_tokens`).

## Belum teruji / risiko adapter

- **Pemicu fallback belum teruji.** Router ini menerima `json_schema`, jadi jalur "provider menolak `json_schema` → turun ke `json_object`" belum pernah dipicu oleh error sungguhan. Bentuk error penolakan berbeda per provider (400 dengan pesan, atau 200 dengan `response_format` diabaikan diam-diam). Adapter jangan mengandalkan status saja: selalu validasi isi.
- Tidak bisa dipastikan dari sini apakah router meneruskan `response_format` ke model atau mengabaikannya; model tetap patuh karena prompt juga meminta JSON.
- Timeout 180 dtk lewat `AbortSignal.timeout`; tidak diuji sampai habis.
- Key hanya dibaca dari `.env`/env dan dikirim di header `Authorization`; script tidak pernah mencetaknya.
