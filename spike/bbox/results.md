# Hasil Spike Bounding Box (`spike/bbox/`)

Tanggal uji: 2026-12-11.  
Ambang lolos sesuai [docs/REVERSE-PARTS-PLAN.md](../../docs/REVERSE-PARTS-PLAN.md): **median IoU ≥ 0,50** DAN **≥ 70% elemen ground truth ditemukan dengan IoU ≥ 0,50**.

## Ringkasan per runner

| Runner | Model | Status | Ditemukan (IoU ≥ 0,5) | % Ditemukan | Median IoU (matched / all) | Rata-rata waktu / gambar | Keputusan ambang |
|---|---|---|---:|---:|---:|---:|---|
| `claude-code` | `claude-sonnet-5-5` | OK (4/4 gambar) | 38 / 41 | 92,7% | 0,808 | 19,4 dtk | **PASS** |
| `codex` | `gpt-6.2-sol` | OK (4/4 gambar) | 34 / 41 | 82,9% | 0,813 | 36,1 dtk | **PASS** |
| `opencode` | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b` | ERROR (4/4 gambar) | — | — | — | 92,1 dtk (gagal 503) | **ERROR** (upstream 503) |
| `antigravity` | `gemini-4-hydrogen-low` (`agy` ACP) | SKIPPED | — | — | — | — | **SKIPPED** (belum login) |
| `openai-compatible` | — | SKIPPED | — | — | — | — | **SKIPPED** (env API kosong) |

Catatan kelayakan fitur **"klik bagian di gambar referensi"**:
- **Layak dibangun secara bertahap (gated per runner)** seperti rencana D19: `claude-code` dan `codex` sama-sama jauh melampaui ambang (median IoU > 0,80 dan ≥ 82,9% elemen ditemukan), tanpa kesalahan skala koordinat maupun pemakaian tool terlarang.
- Karena baru 2 dari 5 runner yang berhasil diuji penuh pada sesi ini, overlay klik di UI tetap aman jika hanya aktif ketika analisis menghasilkan koordinat `box` yang valid (dan fallback tetap ke daftar bagian).

---

## Rincian per runner per gambar

### 1. `claude-code` (`claude-sonnet-5-5`) — **PASS**

| Gambar | Prediksi | Cocok deskripsi | IoU ≥ 0,5 | % Ditemukan | Median IoU | Waktu |
|---|---:|---:|---:|---:|---:|---:|
| `collage` (12 truth) | 64 | 12 / 12 | 12 / 12 | 100,0% | 0,850 | 32,7 dtk |
| `city` (9 truth) | 20 | 9 / 9 | 7 / 9 | 77,8% | 0,655 | 16,6 dtk |
| `alley` (10 truth) | 16 | 10 / 10 | 10 / 10 | 100,0% | 0,891 | 13,4 dtk |
| `pov` (10 truth) | 23 | 10 / 10 | 9 / 10 | 90,0% | 0,741 | 14,8 dtk |
| **Total** | **123** | **41 / 41** | **38 / 41** | **92,7%** | **0,808** | **19,4 dtk/gbr** |

### 2. `codex` (`gpt-6.2-sol`) — **PASS**

| Gambar | Prediksi | Cocok deskripsi | IoU ≥ 0,5 | % Ditemukan | Median IoU | Waktu |
|---|---:|---:|---:|---:|---:|---:|
| `collage` (12 truth) | 117 | 12 / 12 | 12 / 12 | 100,0% | 0,885 | 69,9 dtk |
| `city` (9 truth) | 35 | 9 / 9 | 6 / 9 | 66,7% | 0,785 | 25,8 dtk |
| `alley` (10 truth) | 25 | 10 / 10 | 10 / 10 | 100,0% | 0,817 | 19,0 dtk |
| `pov` (10 truth) | 44 | 10 / 10 | 6 / 10 | 60,0% | 0,624 | 29,7 dtk |
| **Total** | **221** | **41 / 41** | **34 / 41** | **82,9%** | **0,813** | **36,1 dtk/gbr** |

### 3. `opencode` — **ERROR (tidak teruji akibat gangguan upstream)**

| Gambar | Status | Alasan | Waktu |
|---|---|---|---:|
| `collage` | `error` | HTTP 503 `content safety screening is temporarily unavailable` | 95,3 dtk |
| `city` | `error` | HTTP 503 `content safety screening is temporarily unavailable` | 95,4 dtk |
| `alley` | `error` | HTTP 503 `content safety screening is temporarily unavailable` | 88,5 dtk |
| `pov` | `error` | HTTP 503 `content safety screening is temporarily unavailable` | 89,3 dtk |

Probe tambahan ke model vision OpenCode lain yang terdaftar di lingkungan lokal juga terhalang kredensial/kuota saat pengujian (`opencode/nemotron-3.5-super-vl-free` limit kuota gratis tercapai, `9router/ag/gemini-4-hydrogen-sonar` tanpa kredensial Antigravity, `ollama/gemma4:12b-mlx` server Ollama tidak berjalan, `opencode-go/*` API key kedaluwarsa, `zai-coding-plan/glm-5.4` saldo habis, `openai/gpt-6.2-sol` sesi ChatGPT kedaluwarsa).

### 4. `antigravity` — **SKIPPED**

CLI `agy` (`Antigravity ACP Server` v1.5.29) terpasang, handshake `initialize` berhasil dan mengiklankan `promptCapabilities.image: true`, tetapi `session/new` gagal dengan JSON-RPC `-32000: Authentication required`. Keempat gambar dilewati dan dicatat di `spike/bbox/out/antigravity-*.json`.

### 5. `openai-compatible` — **SKIPPED**

Variabel `PROMPT_STUDIO_API_BASE_URL`, `PROMPT_STUDIO_API_MODEL`, dan `PROMPT_STUDIO_API_KEY` tidak disetel di environment maupun `.env`, sehingga dilewati sesuai aturan spike.

---

## Mode kegagalan yang diamati

1. **Tidak ada kesalahan skala koordinat maupun sumbu terbalik.**  
   Baik `claude-code` maupun `codex` konsisten mengembalikan `[x0, y0, x1, y1]` pada skala `0–1000` dengan asal kiri-atas (0 temuan skala `0..1`, 0 temuan koordinat piksel, 0 kotak terbalik).
2. **Tidak ada penggabungan panel kolase (`collage.png`).**  
   Kedua runner lolos `12/12` pada kolase padat. Keduanya memisahkan panel foto sobekan, catatan checklist, logo, prop (tas, skateboard, es kopi), dan teks kapur besar. Namun pada `codex`, granularitasnya sangat rinci hingga 117 elemen (memecah tiap baris teks checklist, selotip, dan stiker bintang kecil), membuat waktu eksekusi kolase melonjak ke 69,9 detik.
3. **Perbedaan granularitas (memecah vs menggabungkan objek berdekatan) — penyebab utama skor < 0,5.**
   - `city.png` (`right_silhouettes`, IoU 0,444 di Claude / 0,426 di Codex) dan `center_silhouettes` (IoU 0,201 di Codex) serta `pov.png` (`center_commuters`, IoU 0,335 di Codex): ground truth menggabungkan dua pejalan kaki yang berdempetan, sedangkan model mengkotakkan satu figur individu secara presisi. Untuk UX "klik bagian", perilaku memecah figur justru menguntungkan, hanya saja menurunkan IoU terhadap ground truth gabungan.
   - `pov.png` (`time_text`, IoU 0,232 di Claude / 0,243 di Codex): ground truth hanya mengkotakkan `"09:15"`, sedangkan kedua model menggabungkan seluruh daftar teks jadwal (`"09:15 MEETING FOCUS PLAN EXECUTE"`) menjadi satu elemen `text`.
4. **Batas objek kabur / transparan di lukisan dan kolase tumpang-tindih.**
   - `city.png` (`mid_left_tree`, IoU 0,484 di Claude / 0,485 di Codex): ranting pohon gundul tipis yang memudar ke latar berkabut membuat batas atas/samping bergeser sedikit di bawah ambang 0,5.
   - `pov.png` (`schedule_panel`, IoU 0,481 di Codex; `left_commuter`, IoU 0,429 di Codex): lapisan kolase semi-transparan membuat Codex memperluas panel jadwal ke potongan kertas putih di atasnya (`y0=94` alih-alih `190`) dan hanya mengkotakkan tubuh atas komuter yang lebih gelap.
5. **Kepatuhan skema & larangan tool.**
   - `claude-code` mematuhi `--json-schema` (`StructuredOutput`) di seluruh 4 gambar tanpa memanggil tool sistem apa pun.
   - `codex` mematuhi `--output-schema` dan katalog bebas-tool (`toolCalls=[]`) di seluruh 4 gambar.

---

## Rekomendasi per runner

| Runner | Rekomendasi | Alasan |
|---|---|---|
| `claude-code` | **Aktifkan overlay klik** | Paling konsisten dan cepat: 92,7% ditemukan (≥ 77,8% di tiap gambar), median IoU 0,808, rata-rata 19,4 dtk/gambar, dan jumlah elemen wajar (16–64). |
| `codex` | **Aktifkan dengan batasan jumlah elemen** | Akurasi kotak sangat tinggi (median IoU 0,813, 82,9% ditemukan) dan unggul di kolase (`12/12`, IoU 0,885). Namun di kolase padat sangat lambat (69,9 dtk) dan memecah terlalu banyak elemen kecil (117 item); perlu batas maksimal elemen (mis. `≤ 40` sesuai D19) agar latensi tetap terkendali dan tidak memecah panel over-detail pada gambar `pov`/`city`. |
| `opencode` | **Tahan / jangan aktifkan dulu** | Belum terverifikasi karena endpoint default NVIDIA mengalami error 503 sepanjang uji. Karena OpenCode membungkus beragam model vision pihak ketiga dengan kualitas sangat bervariasi, jangan aktifkan overlay sebelum diuji ulang dengan model vision aktif. |
| `antigravity` | **Tahan / uji ulang setelah autentikasi** | Klien ACP belum terautentikasi di mesin ini (`-32000 Authentication required`). Secara protokol (`promptCapabilities.image: true`) mendukung gambar, tetapi kualitas bounding box model `gemini-4-hydrogen-*` masih perlu diukur setelah login. |
| `openai-compatible` | **Tahan / bergantung model pilihan user** | Belum teruji karena tidak ada API key yang dikonfigurasi; kemampuan bounding box sangat bergantung pada model vision di endpoint milik user. Sebaiknya nonaktif secara default kecuali model yang dikonfirmasi mendukung bbox, atau jadikan `box` opsional yang dirender hanya bila valid. |

## Catatan setelah implementasi (2026-12-11)

Overlay di app diaktifkan per **runner** (`claude-code`, `codex`), bukan per model. Spike ini hanya menguji `claude-sonnet-5-5` (Claude Code) dan `gpt-6.2-sol` (Codex); job dengan model lain di runner yang sama tetap mendapat overlay tanpa bukti akurasi. Bila hasil uji banding menunjukkan kotak meleset pada model lain, gating perlu dipersempit ke pasangan runner + model.
