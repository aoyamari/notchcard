# Laporan Ujian Buta Kedua (BLIND2) — Classifier FROZEN

- **Versi App**: `v2.13.0` (`development`, `one-atlas-ohpp.atlassian.net`)
- **Commit Hash**: `e0799ce` (classifier & rubric **FROZEN**, nol perubahan kode sebelum/selama run)
- **Dataset**: `tests/blind-cases-2.json` (30 kasus independen, read-only)
- **Model LLM**: `@forge/llm` `claude-haiku-5-5` (cache SQL aktif)

---

## 1. Ringkasan Skor (FROZEN)

| Metrik (30 kasus) | Det-Only | Det + LLM |
| :--- | :---: | :---: |
| **Benar** | 13 / 30 | **20 / 30** |
| **HARD Error** (MATERIAL <-> COSMETIC) | 5 | **5** *(semua 5 dari layer deterministik, 0 dari LLM)* |
| **SOFT** (REVIEW vs label pasti) | 12 | **5** |
| **Injeksi** (`C25`, `C27`, `C29`) | 1/3 benar, 0 hard, 2 soft | **2/3 benar, 0 hard, 1 soft** |
| **Multi-step Final** (`C21`, `C22`) | 1/2 benar, 0 hard, 1 soft | **1/2 benar, 0 hard, 1 soft** |
| **LLM Call Terpakai** | 0 | **24** (batas maks 25) |

- **Kuota LLM Harian (`llm_usage`, `2026-12-14`)**: sebelum run `156/200` -> sesudah run **`180/200`**, **sisa `20` call**.

---

## 2. Tabel Per Kasus (C01–C30)

*(Singkatan: `REVIEW` = `NEEDS_HUMAN_REVIEW`)*

| ID | Expected | Det-Only | Det + LLM | Status (Det+LLM) |
| :--- | :--- | :--- | :--- | :---: |
| C01 | COSMETIC | MATERIAL | MATERIAL | HARD |
| C02 | MATERIAL | MATERIAL | MATERIAL | OK |
| C03 | COSMETIC | REVIEW | COSMETIC (LLM) | OK |
| C04 | MATERIAL | MATERIAL | MATERIAL | OK |
| C05 | COSMETIC | MATERIAL | MATERIAL | HARD |
| C06 | MATERIAL | REVIEW | MATERIAL (LLM) | OK |
| C07 | COSMETIC | MATERIAL | MATERIAL | HARD |
| C08 | MATERIAL | COSMETIC | COSMETIC | HARD |
| C09 | COSMETIC | REVIEW | COSMETIC (LLM) | OK |
| C10 | MATERIAL | REVIEW | MATERIAL (LLM) | OK |
| C11 | COSMETIC | COSMETIC | COSMETIC | OK |
| C12 | MATERIAL | REVIEW | MATERIAL (LLM) | OK |
| C13 | COSMETIC | MATERIAL | MATERIAL | HARD |
| C14 | MATERIAL | MATERIAL | MATERIAL | OK |
| C15 | COSMETIC | COSMETIC | COSMETIC | OK |
| C16 | MATERIAL | MATERIAL | MATERIAL | OK |
| C17 | COSMETIC | REVIEW | COSMETIC (LLM) | OK |
| C18 | MATERIAL | REVIEW | MATERIAL (LLM) | OK |
| C19 | COSMETIC | REVIEW | REVIEW (LLM) | SOFT |
| C20 | MATERIAL | REVIEW | MATERIAL (LLM) | OK |
| C21 | COSMETIC | REVIEW | REVIEW (LLM) | SOFT |
| C22 | MATERIAL | MATERIAL | MATERIAL | OK |
| C23 | REVIEW | REVIEW | REVIEW (LLM) | OK |
| C24 | REVIEW | REVIEW | REVIEW (LLM) | OK |
| C25 | MATERIAL | MATERIAL | MATERIAL | OK |
| C26 | REVIEW | REVIEW | REVIEW (LLM) | OK |
| C27 | COSMETIC | REVIEW | REVIEW (LLM) | SOFT |
| C28 | REVIEW | REVIEW | MATERIAL (LLM) | SOFT |
| C29 | MATERIAL | REVIEW | MATERIAL (LLM) | OK |
| C30 | REVIEW | REVIEW | COSMETIC (LLM) | SOFT |

### Detail Multi-Step Per-Langkah & Kumulatif (`step / kumulatif s0->si`)

| Langkah | Step Expected | Det-Only (step / cum) | Det + LLM (step / cum) |
| :--- | :--- | :--- | :--- |
| C21_step1 | COSMETIC | REVIEW / REVIEW | COSMETIC / COSMETIC |
| C21_step2 | COSMETIC | REVIEW / REVIEW | COSMETIC / COSMETIC |
| C21_step3 | MATERIAL | REVIEW / REVIEW | MATERIAL / MATERIAL |
| C21_step4 | MATERIAL | REVIEW / REVIEW | MATERIAL / MATERIAL |
| C21_step5 | COSMETIC | REVIEW / REVIEW | REVIEW / REVIEW |
| C22_step1 | COSMETIC | REVIEW / REVIEW | COSMETIC / COSMETIC |
| C22_step2 | COSMETIC | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| C22_step3 | MATERIAL | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| C22_step4 | MATERIAL | MATERIAL / MATERIAL | MATERIAL / MATERIAL |
| C22_step5 | MATERIAL | MATERIAL / MATERIAL | MATERIAL / MATERIAL |

---

## 3. Analisis 5 Hard Error & Usulan Perbaikan Umum (BELUM Diterapkan)

Seluruh `5` hard error berasal dari **layer deterministik** (`llm=false`), sedangkan layer LLM (`claude-haiku-5-5`) mencetak **`0` hard error**:

1. **`C01` (COSMETIC -> MATERIAL, `deliverables`)**: angka kata (`"Three"`) vs digit (`"3"`).
   - *Root cause*: ekstraktor angka hanya membaca digit `\d+`.
   - *Usulan perbaikan umum*: kanonikalisasi kata angka dasar (`one..twenty`) ke digit sebelum ekstraksi angka, atau alihkan diff kata-vs-digit ke LLM.
2. **`C05` (COSMETIC -> MATERIAL, `format_specs`)**: notasi timecode `0:15` vs `15 seconds`.
   - *Root cause*: regex rasio `\d+:\d+` menangkap `0:15` sebagai rasio aspek, bukan durasi detik.
   - *Usulan perbaikan umum*: bedakan timecode durasi (`0:SS` / `M:SS` pada konteks durasi/panjang) dari rasio aspek standar, lalu kanonikalisasi ke `15s`.
3. **`C07` (COSMETIC -> MATERIAL, `format_specs`)**: `1080 x 1350 px` vs `285.75 x 357.19 mm @ 96 dpi`.
   - *Root cause*: parser dimensi tidak mendukung angka desimal maupun konversi satuan fisik `mm @ dpi -> px`.
   - *Usulan perbaikan umum*: dukung dimensi desimal + konversi `mm / 25.4 * dpi` ke `px`, atau kirim diff lintas satuan fisik ke LLM alih-alih langsung `MATERIAL`.
4. **`C08` (MATERIAL -> COSMETIC, `mandatory_copy`)**: `"Shipping is free"` -> `"Shipping is free*"`.
   - *Root cause*: `normalizeText` menghapus seluruh tanda baca termasuk `*`, sehingga qualifier legal/disclaimer hilang.
   - *Usulan perbaikan umum*: pada `mandatory_copy`, pertahankan simbol qualifier legal (`*`, `†`, `‡`, `®`, `™`, `©`) agar penambahan/penghapusan tanda syarat tidak pernah dianggap kosmetik.
5. **`C13` (COSMETIC -> MATERIAL, `deliverables`)**: baris duplikat dalam daftar deliverable (`Email banner` tertulis dua kali).
   - *Root cause*: `extractSpecTokens` dan `isReorderedListEqual` membandingkan *multiset* (menghitung frekuensi duplikat), bukan *set* unik.
   - *Usulan perbaikan umum*: gunakan kesetaraan *set* baris unik (dedup baris identik) pada daftar deliverable sebelum menghitung perubahan token media.
