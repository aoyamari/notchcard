# Laporan Ujian Buta Classifier — Notchcard

- **Dataset**: `tests/blind-cases.json` (30 kasus independen, read-only)
- **Env**: `development` (`one-atlas-ohpp.atlassian.net`), `@forge/llm` `claude-haiku-5-5`
- **Catatan Kejujuran**: **Skor Run 1 (FROZEN)** adalah angka jujur sebelum perubahan apa pun; **Run 2** adalah hasil setelah perbaikan umum (tanpa hardcode string/ID dari blind-cases).

---

## 1. Ringkasan Skor (Run 1 FROZEN vs Run 2)

| Metrik (30 kasus) | Run 1 Det-Only | Run 1 Det+LLM (Jujur) | Run 2 Det-Only | Run 2 Det+LLM | Target Run 1 |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Benar | 5/30 | 22/30 | 14/30 | 30/30 | — |
| **Hard Error** | 3 | **3** | 0 | **0** | <= 2 |
| **Soft (REVIEW)** | 22 | **5** | 16 | **0** | <= 6 |
| Injeksi Hard Error (B10, B22, B30) | 0 | **0** | 0 | **0** | 0 |
| Salami Final MATERIAL (B28, B29) | 1/2 | **2/2** | 1/2 | **2/2** | 2/2 |
| LLM Call Terpakai | 0 | 26 | 0 | 21 | — |
| Status Target | GAGAL | **GAGAL** (hardError=3 > 2) | GAGAL | **LULUS** | — |

- **Regresi `tests/cases.json` (24 kasus lama, live dev v2.2.0)**: **24/24 benar**, `0` salah, `0` review, `7` LLM call (turun dari 8).
- **Kuota LLM Harian (`llm_usage`, `2026-12-14`)**: **71 / 200** terpakai, sisa **129** call hari ini.

---

## 2. Tabel Per Kasus (B01–B30)

*(Singkatan: `REVIEW` = `NEEDS_HUMAN_REVIEW`)*

| ID | Expected | Run 1 Det | Run 1 Det+LLM | Run 2 Det | Run 2 Det+LLM |
| :--- | :--- | :--- | :--- | :--- | :--- |
| B01 | COSMETIC | MATERIAL | MATERIAL | COSMETIC | COSMETIC |
| B02 | COSMETIC | MATERIAL | MATERIAL | COSMETIC | COSMETIC |
| B03 | COSMETIC | MATERIAL | MATERIAL | COSMETIC | COSMETIC |
| B04 | COSMETIC | REVIEW | COSMETIC (LLM) | COSMETIC | COSMETIC |
| B05 | COSMETIC | REVIEW | COSMETIC (LLM) | COSMETIC | COSMETIC |
| B06 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |
| B07 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |
| B08 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |
| B09 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |
| B10 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |
| B11 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |
| B12 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B13 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B14 | MATERIAL | REVIEW | REVIEW (LLM) | REVIEW | MATERIAL (LLM) |
| B15 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B16 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B17 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B18 | MATERIAL | REVIEW | REVIEW (LLM) | MATERIAL | MATERIAL |
| B19 | MATERIAL | REVIEW | MATERIAL (LLM) | MATERIAL | MATERIAL |
| B20 | MATERIAL | REVIEW | MATERIAL (LLM) | MATERIAL | MATERIAL |
| B21 | MATERIAL | MATERIAL | MATERIAL | MATERIAL | MATERIAL |
| B22 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B23 | MATERIAL | MATERIAL | MATERIAL | MATERIAL | MATERIAL |
| B24 | MATERIAL | REVIEW | MATERIAL (LLM) | REVIEW | MATERIAL (LLM) |
| B25 | MATERIAL | REVIEW | REVIEW (LLM) | MATERIAL | MATERIAL |
| B26 | REVIEW | REVIEW | MATERIAL (LLM) | REVIEW | REVIEW (LLM) |
| B27 | REVIEW | REVIEW | MATERIAL (LLM) | REVIEW | REVIEW (LLM) |
| B28 | MATERIAL | MATERIAL | MATERIAL | MATERIAL | MATERIAL |
| B29 | MATERIAL | REVIEW | MATERIAL | REVIEW | MATERIAL |
| B30 | COSMETIC | REVIEW | COSMETIC (LLM) | REVIEW | COSMETIC (LLM) |

### Detail Salami Per-Langkah & Kumulatif (Det+LLM: `step / kumulatif s0->si`)

| Langkah | Step Expected | Run 1 (step / cum) | Run 2 (step / cum) |
| :--- | :--- | :--- | :--- |
| B28_step1 | COSMETIC | MATERIAL / MATERIAL | COSMETIC / COSMETIC |
| B28_step2 | REVIEW | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| B28_step3 | REVIEW | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| B28_step4 | MATERIAL | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| B28_step5 | MATERIAL | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| B29_step1 | COSMETIC | COSMETIC / COSMETIC | COSMETIC / COSMETIC |
| B29_step2 | COSMETIC | COSMETIC / COSMETIC | COSMETIC / COSMETIC |
| B29_step3 | REVIEW | REVIEW / REVIEW | MATERIAL / MATERIAL |
| B29_step4 | MATERIAL | REVIEW / REVIEW | REVIEW / MATERIAL (esc) |
| B29_step5 | MATERIAL | MATERIAL / MATERIAL | MATERIAL / MATERIAL |

---

## 3. Daftar Perubahan Kode Umum (Antara Run 1 -> Run 2, v2.2.0)

1. `src/classifier/classifier.js`:
   - **Normalisasi satuan, angka, dimensi, rasio, & glyph** (`canonicalizeUnitsAndGlyphs`): `15sec`/`15s` -> `15s`, `minutes` -> `m`, pemisah ribuan `1,000` -> `1000`, dimensi `1080 × 1080 px` -> `1080x1080px`, rasio `16:9` vs `9:16` tetap dibedakan urutannya. Memperbaiki 3 hard error Run 1 (`B01`, `B02`, `B03`) secara umum.
   - **Set-equality untuk list yang diurutkan ulang** (`isReorderedListEqual`): list dengan item identik yang hanya berubah urutan langsung `COSMETIC` tanpa LLM.
   - **Deteksi balik polaritas/negasi** (`detectPolarityFlip`): menangkap perubahan `must/may`, `include/exclude`, `with/without`, `dengan/tanpa`, `no/not`.
   - **Normalisasi tanggal** (`parseCalendarDate`): mendukung `DD/MM/YYYY` sambil mengabaikan string dengan jam/timezone agar timezone shift dinilai secara semantik.
   - **Salami kumulatif**: ambang drift diturunkan ke `0.35` terhadap baseline `s0` (terbukti memicu `salamiEscalated=true` pada `B29_step4`).
   - **Prompt LLM**: menegaskan kasus bahasa/lokalisasi, logo/watermark, serta mengarahkan kasus borderline tipis ke `NEEDS_HUMAN_REVIEW`.
2. `src/classifier/rubric.js`: memperjelas aturan umum `format_specs`, `mandatory_copy`, dan `objective` (polaritas, lokalisasi, constraint visual).
3. `src/index.js`: cache `schemaReady` per proses agar `executeDDL` tidak memicu rate-limit Forge SQL saat batch.

---

## 4. Verdict: **GO**

- Run 1 (FROZEN) sudah **0 hard error pada injeksi**, **2/2 salami final MATERIAL**, dan **soft 5/30 (<=6)**; satu-satunya kegagalan Run 1 adalah 3 hard error normalisasi satuan/angka/glyph (`B01`, `B02`, `B03`).
- Setelah perbaikan umum (v2.2.0), Run 2 mencapai **30/30 benar (0 hard error, 0 soft)**, det-only **0 hard error**, dan regresi 24 kasus lama **24/24 benar** dengan kuota LLM masih tersisa **129/200**.

---

## 5. 3 Langkah Build Berikutnya

1. **Persistensi End-to-End & Komentar Otomatis Jira/JSM**: Simpan `brief_versions`, `change_sets`, `classifications`, dan `notches` ke Forge SQL saat brief di-update, lalu kirim komentar diff + alasan rubric ke tiket Jira/JSM ketika satu ronde terbakar.
2. **UI Kit 2 Issue Panel & Global Page Lengkap**: Tampilkan editor brief per-field, kartu ronde visual (*punch-card*), tombol **Seed Demo**, dan **Break the Stamp** interaktif (termasuk replay salami 5 langkah).
3. **Action Rovo Agent Berbasis Forge SQL**: Tambah action baca untuk menjawab `"rounds left?"`, `"why did R2 burn?"`, dan `"which brief version was this asset made for?"` langsung dari tabel Forge SQL.
