# Rencana Reverse: ubah per bagian

Status: **digantikan oleh D47 (2026-12-29)**; disimpan sebagai catatan. Semula disetujui pemilik 2026-12-11, dicatat sebagai **D19** di [DECISIONS.md](DECISIONS.md) (mengubah bagian Reverse di D17 dan [PRD §4](PRD.md#4-reverse)). Branch `feat/reverse-parts`; bila hasilnya tidak cocok, branch tidak di-merge dan `main` tetap memakai toggle.

## Tujuan

Setelah prompt Reverse jadi, user bisa mengubah bagian mana pun dari gambar referensi, satu per satu: subjek, pose, tiap item outfit, tiap panel/props/elemen latar, tiap teks, dan arahan global. Setiap perubahan langsung merakit ulang prompt Template gaya, dan app juga menulis instruksi edit pendek untuk tombol Edit di Google Flow.

Contoh acuan: kolase "SOLO DEV LIFE" (sekitar 35 bagian), sketsa kota tanpa subjek, gang berdaun tanpa orang, dan gambar POV tangan memegang kopi.

## Keputusan hasil grilling (2026-12-11)

| # | Keputusan |
|---|---|
| Cakupan | Hanya Reverse; tipe dan komponen khusus Reverse. |
| Prompt | Hanya Template gaya yang terpengaruh. Replika tetap salinan persis. |
| Toggle | Toggle Outfit/Latar/Teks dan dropdown karakter tersimpan dihapus dari UI di branch ini. "Merek di gambar milik saya" tetap. `savedCharacter` di core dibiarkan, tidak dipakai UI. |
| Mode | Pertahankan, Placeholder, Tulis sendiri, Hapus. Mode Gambar (`@image_N`) ditunda. |
| Mode awal | Meniru default lama: subjek, outfit, dan teks sebagai Placeholder; sisanya Pertahankan. |
| Tulis sendiri | Untuk Teks: masuk apa adanya. Untuk bagian deskriptif: runner merapikannya menjadi frasa Inggris (hibrida, D5 tetap). Ada opsi "Pakai apa adanya". |
| Style DNA | Elemen `graphic` hanya Pertahankan/Hapus. Cahaya, tekstur, dan garis sketsa tidak muncul di panel. |
| Lokasi ganda | Satu bagian bisa muncul di beberapa lokasi (outfit dipakai subjek dan di flat-lay), dan satu perubahan berlaku di semua lokasi. |
| Pose | Per kemunculan subjek. Mode Pertahankan, Placeholder, Tulis sendiri (tanpa Hapus). |
| Subjek | Bisa tidak ada. Mode Pertahankan (ciri non-identitas), Placeholder, Tulis sendiri. Karakter tersimpan ditunda. |
| POV | Tangan/kaki POV adalah elemen `figure`, bukan subjek. Sudut POV tetap style kamera yang dikunci. |
| Arahan | **Arahan untuk agent** (baru): instruksi analisis, tidak masuk prompt. **Arahan untuk template** (tetap): masuk ke prompt sebagai `Direction: …` dan muncul di panel sebagai "Arahan global". |
| Output | Prompt Template lengkap (bagian yang diubah ditandai), ditambah instruksi edit bila ada perubahan. Placeholder boleh muncul di instruksi edit. |
| Edit manual | Bila panel sudah diedit manual, perubahan bagian menimpanya setelah konfirmasi. |
| Penyimpanan | Pengaturan bagian disimpan di job. |
| Job lama | Panel tetap muncul dengan bagian yang tersedia, ditambah catatan "Analisis ulang untuk memecah panel dan props". |
| Kolase besar | Bila melewati anggaran, bagian yang tidak diubah diringkas dan muncul peringatan. Bagian yang diubah selalu lengkap. |
| Klik di gambar | Ada spike bounding box di 5 runner, paralel. Daftar bagian tetap jalur utama; overlay hanya aktif untuk runner yang lolos spike. |

**Koreksi atas rangkuman grilling:** di rangkuman tertulis field `direction` dihapus dari skema. Ternyata field itu tetap diperlukan, karena "Arahan untuk template" ditulis user dalam bahasa Indonesia dan perlu diterjemahkan runner saat analisis. Yang berubah: `direction` hanya berasal dari Arahan untuk template, sedangkan Arahan untuk agent dikirim sebagai instruksi terpisah.

## Model data

### Skema analisis `reverse` v2.0.0 (`src/core/prompt/reverse.ts`)

Perubahan dari v1. Field lain (`kind`, `format`, `medium`, `anchors`, `style`, `text`, `layout`, `avoid`, `direction`, `warnings`, `refusal`) tetap.

```ts
subject: null | {
  description: string;                 // ciri non-identitas, ≤25 kata
  appearances: Array<{                 // ≥1; kolase bisa 3
    location: string;                  // "full-body cutout, center", ≤10 kata
    pose: string;                      // ≤30 kata
    expression: string;                // ≤12 kata
  }>;
};
outfit: Array<{
  description: string;                 // ≤12 kata
  locations: string[];                 // ["worn by the subject", "flat-lay, lower right"]
}>;
scene: string;                         // latar utama, satu kalimat, ≤40 kata
elements: Array<{                      // menggantikan `graphics`
  kind: "panel" | "prop" | "figure" | "scenery" | "graphic";
  description: string;                 // ≤15 kata
  locations: string[];
}>;
```

- Instruksi sistem ditambah aturan: subjek `null` bila tidak ada orang/hewan/produk utama; siluet kecil dan tangan POV adalah `figure`; tiap panel foto di kolase adalah `panel`; cahaya, tekstur, dan gaya garis tidak pernah menjadi elemen.
- Batas jumlah: `elements` ≤ 40, `outfit` ≤ 12. Ikon kecil yang sejenis tetap boleh digabung.
- `buildSlotRequest` ikut diperbarui. Slot `graphics` diganti `elements`.

### Bagian (part) dan pengaturan

```ts
type PartId = "subject" | "scene" | "direction"
  | `pose:${number}` | `outfit:${number}` | `element:${number}` | `text:${number}`;
type PartMode = "keep" | "placeholder" | "custom" | "remove";
interface PartSetting { mode: PartMode; text?: string }   // text wajib untuk "custom"

interface Part {                     // diturunkan dari analisis, tidak disimpan
  id: PartId; group: "subject" | "pose" | "outfit" | "element" | "text" | "scene" | "direction";
  kind?: Element["kind"]; label: string; original: string; locations: string[];
  modes: PartMode[]; defaultMode: PartMode;
}
```

- `parts(analysis, input)` di core menurunkan daftar bagian beserta mode yang diizinkan dan mode awalnya. Teks watermark tidak muncul. Teks brand mengikuti `ownBrand`.
- `Input` mendapat `parts?: Record<PartId, PartSetting>` (hanya bagian yang disentuh user) dan `agentNotes?: string`. `replace` dan `savedCharacter` tetap diterima untuk job lama.
- Pengaturan disimpan di `job.input.options.parts`, sehingga ikut ke Riwayat, ikut saat job diduplikasi, dan tidak perlu tabel baru.
- "Diubah" berarti pengaturan efektif berbeda dari mode awal, atau mode `custom`.

### Job lama (analisis v1)

`upgradeAnalysis(v1) → v2`:
- `subject` → `{description, appearances:[{location:"", pose, expression}]}`, atau `null` bila deskripsi, pose, dan ekspresi kosong.
- `outfit[]` string → `{description, locations:[]}`
- `graphics[]` → `elements` jenis `graphic`

Mode awal job lama mengikuti `replace` yang tersimpan, sehingga output job lama tidak berubah sampai user menyentuh panel. `savedIdentity` job lama tetap mengisi subjek. Service memakai `analysisSchema` v2 dan jatuh ke v1 + upgrade bila parse gagal.

## Perakitan (`assemble`)

Replika: sama seperti sekarang, plus kalimat subjek dilewati bila `subject` null, dan elemen dirender setelah latar.

Template gaya, urutan kalimat:
1. Pembuka, Key features (tetap)
2. Subjek: dilewati bila `subject` null. Mode Pertahankan memakai `description`, Placeholder memakai `[SUBJECT]`, Tulis sendiri memakai teks user.
3. Pose per kemunculan. Satu kemunculan: digabung ke kalimat subjek seperti sekarang. Lebih dari satu: `Shown N times: <location>, <pose>; …`
4. Outfit: semua Placeholder → `Wearing [OUTFIT].` (sama dengan `main`). Campuran → per item: Pertahankan memakai deskripsi, Placeholder memakai `[OUTFIT 2]`, Tulis sendiri memakai teks user, Hapus dilewati. Lokasi ganda ditulis sekali: `…, also shown as a flat-lay lower right`.
5. Setting: `scene` (Pertahankan / `[SCENE]` / teks user / Hapus)
6. Elemen per jenis, dalam urutan `panel`, `prop`, `figure`, `scenery`. Placeholder: `[PANEL 1]`, `[PROP 2]`. Elemen `graphic` masuk ke kalimat `Graphic elements:` di blok style.
7. Kalimat style (tetap)
8. Teks: aturan placeholder yang sekarang (`[HEADLINE]`, `[BRAND]`, bernomor). Tulis sendiri → teks persis user. Hapus → kalimat dilewati.
9. `Direction:` dari bagian `direction`
10. `Avoid:`

**Anggaran:** bila Template melewati sekitar 320 kata, elemen `panel`/`prop`/`scenery` yang **tidak diubah** diringkas menjadi satu kalimat (`Also shown: seven torn photo panels — night city, desk setup, rainy alley…`, tiap item dipotong ke frasa kata benda pertamanya). Lalu muncul peringatan "Beberapa bagian diringkas agar prompt tidak terlalu panjang." Bagian yang diubah tidak pernah diringkas.

**Penanda perubahan:** `PromptResult` mendapat `changes?: Array<{ panel: number; start: number; end: number; part: PartId }>`, yaitu rentang karakter hasil bagian yang diubah. UI memakainya untuk highlight dan, bila diklik, membuka bagian itu di panel.

## Instruksi edit (`editInstruction`)

Muncul sebagai panel ketiga (`prompts[2]`, judul "INSTRUKSI EDIT") hanya bila ada bagian yang diubah, sehingga tombol salin, edit manual, dan tanda disalin langsung berfungsi. Dirakit deterministik dari perubahan saja:

| Perubahan | Kalimat |
|---|---|
| Deskriptif → nilai baru | `Replace <original> (<locations>) with <baru>.` |
| Teks → nilai baru | `Change the text "<lama>" to "<baru>", keeping its lettering and position.` |
| Hapus | `Remove <original> (<locations>).` |
| Pose | `Change the pose of the subject in <location> to <baru>.` |
| Arahan global | `<arahan>.` |
| Penutup | `Keep everything else unchanged: composition, lighting, colors, style and all other elements.` |

Bila mode awal bagian itu Placeholder (misalnya outfit), isi lamanya tidak diketahui app karena user sendiri yang mengisinya di Flow. Kalimatnya lalu merujuk ke peran bagian itu, bukan deskripsinya: `Replace the subject's outfit with …`, `Change the headline to …`.

## Perapian oleh runner (Tulis sendiri)

- Core: `buildRefineRequest(part, userText, analysis, agentNotes?)` → skema `{ text: string; warnings: string[] }`. Instruksinya: tulis ulang menjadi frasa Inggris ringkas dalam anggaran kata bagian itu, ikuti gaya penulisan analisis, jangan mengubah maksud user, dan tulis `warnings` dalam bahasa Indonesia. Untuk bagian Teks, perapian tidak dipanggil.
- Tanpa gambar: konteksnya cukup dari JSON analisis, supaya cepat. **Cek di tahap 3:** apakah kelima adapter menerima `images: []`. Bila ada yang menolak, gambar referensi tetap dikirim untuk adapter itu.
- Dipanggil saat user menekan **Simpan** di bagian itu, bukan setiap kali mengetik. Hasilnya diperlihatkan dulu ("Disimpan sebagai: light-wash ripped straight-leg jeans"), dan user bisa memilih "Pakai teks saya apa adanya".

## Server (`src/server`)

- `contract.ts`
  - `ReverseJobInput.options` mendapat `parts` dan `agentNotes`.
  - Tipe `ReversePart` diekspor untuk UI, sehingga UI tidak mengimpor runtime core.
  - `Job` tetap.
- `api.ts` + `service.server.ts`:
  - `reverseParts(jobId)` → `Part[]` + pengaturan efektif + `upgraded: boolean` (untuk catatan job lama).
  - `setReverseParts(jobId, parts)` → validasi id dan mode di core, simpan ke `job.input.options.parts`, lalu rakit ulang seperti `update()`: panel `edited=false`, `rawEdited=false`, `copiedAt` dipertahankan.
  - `refineReversePart(jobId, partId, text)` → panggil runner, kembalikan `{text, warnings}` tanpa menyimpan.
- `regenerate()` untuk Reverse: setelah slot dibuat ulang, pengaturan bagian di grup itu dibuang bila jumlah itemnya berubah, karena indeksnya tidak lagi cocok. User diberi peringatan.
- Test di `service.test.ts`: simpan pengaturan → panel terakit ulang; job v1 → upgrade; id bagian tidak valid ditolak.

## UI (`src/routes/reverse.tsx`, `src/components/reverse/`)

- **Input:**
  - Hapus toggle Outfit/Latar/Teks dan dropdown subjek.
  - Tambah textarea **Arahan untuk agent** (contoh: "fokus ke outfit, abaikan teks kecil di koran").
  - **Arahan untuk template** tetap, dengan contoh yang sama seperti sekarang.
- **Hasil:**
  - Panel Replika dan Template seperti sekarang. Template menampilkan highlight `changes`.
  - Panel **INSTRUKSI EDIT** muncul bila ada perubahan.
  - Komponen baru **`parts-panel.tsx`** (Bagian):
    - Kelompok yang bisa dilipat: Subjek & pose, Outfit, Elemen (sub-label per jenis), Teks, Latar, Arahan global. Kelompok besar terlipat secara default.
    - Tiap baris berisi label, deskripsi asli, lokasi (bila lebih dari satu), dan pemilih mode berupa segmented control yang hanya menampilkan mode yang diizinkan. Mode Tulis sendiri membuka input, tombol Simpan (dengan perapian), dan "Pakai apa adanya".
    - Badge "diubah" dan tombol "Kembalikan semua".
    - Bila panel prompt sudah diedit manual, muncul konfirmasi sebelum perubahan pertama: "Edit manual akan diganti hasil rakitan."
    - Job lama memunculkan catatan "Analisis ulang untuk memecah panel dan props."
- Panduan lampiran tetap ("Isi setiap [PLACEHOLDER]…"), juga untuk instruksi edit.
- Overlay klik di gambar referensi **tidak** dibangun di branch ini sebelum spike selesai (lihat di bawah).

## Spike bounding box (paralel)

- Folder `spike/bbox/` mengikuti pola `spike/` yang sudah ada. Satu skrip memanggil kelima runner dengan prompt pendek: "list the visible elements with kind, description, box [x0,y0,x1,y1] normalized 0–1000".
- Fixture: empat gambar contoh dari pemilik. Gambar disimpan di luar git (`spike/bbox/fixtures/` di-`.gitignore`), karena itu milik pemilik.
- Kebenaran dasar: kotak manual untuk 8–12 elemen per gambar.
- Ukuran: IoU median per runner dan persentase elemen dengan IoU ≥ 0,5. Usulan ambang lolos: median IoU ≥ 0,5 dan ≥ 70% elemen ditemukan.
- Hasil ditulis ke `spike/bbox/results.md`. Bila ada runner yang lolos, overlay dibangun di tahap lanjutan dengan field opsional `box` di `elements`, `outfit`, dan `appearances`.

## Tahapan

| Tahap | Isi | Selesai bila |
|---|---|---|
| 0 | Rencana ini disetujui; entri D19 ditulis; PRD §4 dan `docs/prompt-modules/reverse.md` diperbarui | Pemilik menyetujui |
| 1 | Skema v2, `upgradeAnalysis`, `parts()`, `assemble` dengan pengaturan, perbaikan bug tanpa subjek, anggaran, `changes` | Test: gambar tanpa subjek tidak punya `[SUBJECT]`; default v2 = output `main` untuk analisis yang setara; tiap mode per grup; lokasi ganda; peringkasan; job v1 tidak berubah |
| 2 | `editInstruction` | Test per baris tabel, termasuk rujukan peran untuk awal Placeholder |
| 3 | `buildRefineRequest`, endpoint server, cek adapter dengan `images: []` | Test service; smoke manual dengan satu runner CLI dan satu API |
| 4 | UI input, panel Bagian, highlight, panel instruksi edit, konfirmasi edit manual | `pnpm typecheck`, `pnpm test`, lalu dicoba di app dengan keempat gambar contoh |
| 5 | Spike bbox (paralel dengan 1–4) | `spike/bbox/results.md` dengan keputusan per runner |
| 6 | Uji banding: gambar yang sama di `main` dan di branch; pemilik menilai | Pemilik memutuskan merge atau buang |

## Risiko dan hal yang belum pasti

- **Kepatuhan model pada skema baru.** Runner bisa jadi menaruh panel di `scene` atau melewatkan `null` untuk subjek. Ini diuji dengan keempat gambar di tahap 6. Instruksi sistem diperketat bila perlu.
- **Kolase sangat besar** bisa membuat output analisis panjang dan lambat di runner CLI. Batas `elements` ≤ 40 adalah tebakan awal.
- **Instruksi edit tidak menjamin hasil Flow.** Edit di Flow bisa tetap mengubah bagian lain. Tidak ada yang bisa dilakukan app soal ini, selain kalimat penutup "Keep everything else unchanged".
- **Indeks bagian bergeser** setelah regenerate slot. Ditangani dengan membuang pengaturan grup itu disertai peringatan, bukan dengan mencocokkan isi.
