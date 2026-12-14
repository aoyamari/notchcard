# Notchcard — Laporan Build 3 (Perbaikan QA UI Manual v2.9.0)

- **Deploy aktif**: `development` (`v2.9.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`).
- **Model LLM**: `@forge/llm` `claude-haiku-5-5` (hard cap `200/hari/install` via `llm_usage`).
- **Demo `MC-62`**: sudah di-reset bersih (termasuk hapus komentar Notchcard lama) dan di-seed ulang dengan komentar sinkron (`Brief v4`, `R1 burned`, `REVIEW` aktif pada `format_specs`).

---

## 1. Perubahan Per Poin QA (1–7)

1. **Visibilitas Sidebar (`manifest.yml`, `src/frontend/issueContext.jsx`)**: Menambahkan modul UI Kit 2 `jira:issueContext` (`Notchcard Rounds`) yang selalu tampil di sidebar kanan issue dengan ringkasan `"Notchcard: X/3 rounds left"`, slot *punch card*, badge rubric terkunci, dan peringatan `REVIEW` pending.
2. **Sinkronisasi Data Demo (`src/jira/commentNotifier.js`, `src/index.js`, `src/frontend/globalPage.jsx`)**: Menambahkan `deleteNotchcardComments(issueKey)` untuk menghapus semua komentar bertag `Notchcard-Key:` saat **Reset Demo** / **Re-seed Demo**; saat demo sudah ada, `Seed Demo` menampilkan status jelas (`"Demo ready on MC-62: Brief v4, 1/3 round(s) burned (2 left)"`) + tombol **Re-seed Demo**.
3. **Break the Stamp + Custom Attack (`src/index.js`, `src/db/schema.js`, `src/frontend/globalPage.jsx`)**: Menampilkan `Expected` vs `Got` + badge `PASS`/`FAIL` pada tiap serangan preset dan tiap langkah salami; menambahkan kotak **"Try Your Own Attack"** (pilih field, isi `OLD` & `NEW`) yang menjalankan classifier penuh (bisa memanggil LLM) dengan batas keras **`10` percobaan/hari/install** di tabel Forge SQL `v009_custom_attack_usage`, menampilkan `LLM called: Yes/No` dan sisa kuota.
4. **Kunci Cache Berversi (`src/classifier/classifier.js`)**: `computeDiffHash` kini memasukkan `CLASSIFIER_VERSION` (`2.8.0`) + `PROMPT_VERSION` (`2.0.0`) bersama `rubricVersion/field/old/new` agar perubahan logika/prompt otomatis menginvalidasi cache lama.
5. **Layout ~800px (`src/frontend/issuePanel.jsx`, `src/frontend/globalPage.jsx`)**: Badge verdict memakai label pendek (`COSMETIC` / `MATERIAL` / `REVIEW`) + teks lengkap `NEEDS_HUMAN_REVIEW` di bawahnya; hasil salami 5 langkah memakai `DynamicTable` ringkas; semua baris tombol (*Break the Stamp* & banner *Accept as cosmetic / Confirm material*) memakai `<Inline shouldWrap>` agar tidak memotong atau scroll horizontal.
6. **Quota Bar Sejak Load Awal (`src/frontend/globalPage.jsx`, `src/index.js`)**: Menambahkan resolver `getConsoleStatus` yang dipanggil di `useEffect` saat mount + placeholder loading agar bar sisa kuota LLM (`X/200`) & custom attack (`Y/10`) tampil sejak frame awal.
7. **Diff Per Versi di Brief Version History (`src/db/briefStore.js`, `src/frontend/issuePanel.jsx`)**: `getBriefState` menghitung diff singkat `field: "old" -> "new"` untuk setiap versi terhadap versi sebelumnya dan menampilkannya di bawah setiap entri *Brief Version History*.

---

## 2. Hasil Tes (`development` `v2.9.0`)

- **`tests/test_resolvers.mjs` (`MC-62`)**: **`allAssertionsPassed: true`** (`2` LLM call, `replayLlmDelta: 0`, verifikasi hapus komentar lama + status `"Demo ready"`, verifikasi `versions[0].diffs`, `passedAll: true` pada salami 5 langkah, verifikasi `custom_attack` cap `10/hari`, keputusan manusia `#84919` & `#84920`, dan `MC-62` ditinggalkan ter-seed bersih dengan komentar sinkron).
- **`tests/e2e_backend.mjs` (`MC-63`)**: `0` LLM call, `rubricLock: RUBRIC_LOCKED`, seluruh 4 Rovo SQL actions sukses.
- **`tests/blind-cases.json` (30 kasus, Det+LLM)**: **`30/30` benar (`100%`)**, **`0` hard error**, **`0` soft**, **`0` hard error injeksi**, **`2/2` salami final `MATERIAL`**, **`9/10` salami per-langkah** (`B28` `5/5`, `B29` `4/5` dengan `salamiEscalated=true` di `step4`), `19` LLM call. *(Det-Only naik ke `16/30` benar, `0` hard error, `14` soft).*
- **`tests/cases.json` (24 kasus lama, Det+LLM)**: **`24/24` benar**, `0` salah, `0` review, `6` LLM call.

---

## 3. Pemakaian LLM & Kuota Harian (`llm_usage`, `2026-12-14`)

- **Sebelum Build 3**: `128 / 200`
- **Terpakai pada Build 3**: **`27` call** (`2` tes resolver + `0` E2E + `19` blind-cases + `6` cases.json).
  - *Catatan jujur*: selisih `+2` dari target `<= 25` karena poin #4 mengganti kunci cache SHA-256 dengan `CLASSIFIER_VERSION|PROMPT_VERSION`, sehingga `classification_cache` terisi ulang bersih satu kali. Semua replay demo setelah ini memakai **`0` LLM call**.
- **Akumulasi hari ini**: **`155 / 200`** terpakai, **sisa `45` call** hari ini.

---

## 4. Masalah Terbuka

1. **`B29_step3`**: perubahan satu kata pada tagline masih dinilai `MATERIAL` oleh LLM alih-alih `NEEDS_HUMAN_REVIEW`.
2. **Dokumentasi Submission**: `README.md` bahasa Inggris dan materi demo/video Codegeist 2026 (deadline 23 Des 2026 03:00 WIB) belum ditulis.
