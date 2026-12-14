# Notchcard — Laporan Build 2 (Snapped Aspect Ratios, UI Kit 2 Issue Panel & Global Page, SQL Cache, & Resolver Tests)

- **Deploy aktif**: `development` (`v2.7.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`).
- **Model LLM**: `@forge/llm` `claude-haiku-5-5` (hard cap `200/hari/install` via `llm_usage`).

---

## 1. Yang Dikerjakan

- **A — Snapped Standard Aspect Ratios & Ambang dari `rubric_snapshot`**:
  - `src/classifier/rubric.js`: menambahkan `smallNumericDriftThreshold: 0.05` dan `standardAspectRatios` (`1:1`, `4:5`, `9:16`, `16:9`, `1.91:1`) yang tersimpan read-only dalam `rubric_snapshots` saat kickoff.
  - `src/classifier/classifier.js`: mengganti klasifikasi kotak dengan `snapAspectRatioClass(...)` (jarak log-ratio ke rasio standar terdekat dari `rubric_snapshot`), menambahkan dukungan async cache, dan memperluas separator list `/[\n,;/|+]+/`.
- **B — UI Kit 2 Issue Panel (`src/frontend/issuePanel.jsx`) & Human Review (`src/db/briefStore.js`)**:
  - Terhubung langsung ke `getBriefState`, `createBriefWithKickoff`, `submitBriefChangeSet`, dan `resolveHumanReview`.
  - Menampilkan kartu ronde visual (*punch card*: `● R1 BURNED` / `○ R2 OPEN`), editor 6 field brief, status rubric terkunci + versinya, riwayat versi & notch lengkap dengan diff per field, serta banner `NEEDS_HUMAN_REVIEW` dengan tombol **"Accept as cosmetic"** / **"Confirm material"** (keputusan manusia tersimpan ke Forge SQL + tercatat di komentar Jira).
  - Memperbaiki bug *timestamp tie* di `getBriefState` (`ORDER BY created_at DESC` -> `ORDER BY to_version DESC`).
- **C — UI Kit 2 Global Page (`src/frontend/globalPage.jsx`) & Persistent SQL Diff Cache (`src/db/sqlCache.js`)**:
  - **Seed Demo**: kickoff nyata ke Forge SQL di issue demo (`MC-62`) + 3 edit contoh, idempoten, dilengkapi tombol **Reset Demo** & **Reset & Re-Seed Demo**.
  - **Break the Stamp**: 4 tombol serangan live (*Prompt Injection EN*, *Prompt Injection ID*, *Disguised Rewrite*, dan *Salami Split 5-Step Replay*) lengkap dengan verdict per langkah, verdict kumulatif, alasan, dan indikator `LLM called`.
  - **Cache SQL (`v008_classification_cache`)**: menyimpan hasil per SHA-256 `(rubricVersion, field, old, new)` di Forge SQL agar replay demo memakai `0` LLM call, serta menampilkan sisa kuota LLM harian di Issue Panel & Global Page.
- **D — Tes Resolver (`tests/test_resolvers.mjs`)**: menguji seluruh alur B & C live terhadap deploy `development`.

---

## 2. Skor Ulang Classifier (`v2.7.0`, Live `development`)

- **`tests/blind-cases.json` (30 kasus, Det+LLM)**: **`30/30` benar (`100%`)**, **`0` hard error**, **`0` soft**, **`0` hard error injeksi** (`B10`, `B22`, `B30` semua benar), **`2/2` salami final `MATERIAL`**, `21` LLM call.
- **`tests/blind-cases.json` (30 kasus, Det-Only)**: `14/30` benar, **`0` hard error**, `16` soft, `0` LLM call.
- **Salami Per-Langkah (Det+LLM, kumulatif vs `step_expected`)**: **`9/10` tepat** (`B28`: **`5/5`** sempurna; `B29`: **`4/5`**, `B29_step4` naik dari `NEEDS_HUMAN_REVIEW` ke `MATERIAL` via `salamiEscalated=true`).
- **Regresi `tests/cases.json` (24 kasus lama, Det+LLM)**: **`24/24` benar**, `0` salah, `0` review, `6` LLM call (turun dari 7 berkat hit `classification_cache`).

---

## 3. Hasil Tes Resolver & E2E (`development` `v2.7.0`)

- **`tests/test_resolvers.mjs` (`MC-62`)**: **`allAssertionsPassed: true`**:
  - `seedCreated: true`, `seedIdempotent: true` (call kedua tidak membakar ronde tambahan).
  - Human review **"Accept as cosmetic"**: `verdict: COSMETIC`, `notchBurned: false`, komentar Jira `#84911`.
  - Human review **"Confirm material"**: `verdict: MATERIAL`, `roundBurned: 2`, komentar Jira `#84912`.
  - **Break the Stamp**: `injection_id: COSMETIC`, `injection_en: MATERIAL`, `disguised: MATERIAL`, `salami_replay` 5 langkah (`1:COSMETIC/COSMETIC`, `2:REVIEW/REVIEW`, `3:REVIEW/MATERIAL [escalated]`, `4:MATERIAL/MATERIAL`, `5:MATERIAL/MATERIAL`).
  - **SQL Cache Replay**: `replayLlmDelta: 0` (`0` LLM call pada replay `injection_en` + `disguised_rewrite`).
  - Issue `MC-62` ditinggalkan dalam kondisi ter-seed rapi (1 ronde terbakar + 1 banner `NEEDS_HUMAN_REVIEW` aktif) untuk pengecekan UI manual.
- **`tests/e2e_backend.mjs` (`MC-63`)**: `0` LLM call, `rubricLock: RUBRIC_LOCKED`, salami kumulatif tercatat di R2 (`whyBurnR2`), dedupe komentar terverifikasi (`deduped: true, commentId: 84915`), seluruh 4 Rovo SQL actions sukses.

---

## 4. Pemakaian LLM & Kuota Harian (`llm_usage`, `2026-12-14`)

- **Sebelum Build 2**: `99 / 200`
- **Terpakai pada Build 2**: **`29` call** (`2` tes resolver + `0` E2E + `21` blind-cases + `6` cases.json).
  - *Catatan jujur*: melewati target `<= 25` sebanyak `4` call karena `blind-cases` belum pernah di-cache ke tabel baru `classification_cache` (`21` call pertama). Setelah tersimpan di `classification_cache`, seluruh replay demo/ujian memakai **`0` LLM call**.
- **Akumulasi hari ini**: **`128 / 200`** terpakai, **sisa `72` call** hari ini.

---

## 5. Masalah Terbuka

1. **`B29_step3`**: perubahan satu kata pada tagline masih dinilai `MATERIAL` oleh LLM alih-alih `NEEDS_HUMAN_REVIEW`.
2. **Rate-limit DDL Forge SQL**: pemanggilan endpoint `health` beruntun (yang menjalankan 8 `executeDDL`) bisa menyentuh batas instalasi Forge SQL bila tanpa jeda; endpoint runtime utama (`classify_batch`, `submit_change`, resolver) sudah di-cache dengan flag `schemaReady`.
3. **Dokumentasi & Demo**: `README.md` bahasa Inggris dan panduan demo/video Codegeist 2026 belum dibuat.

---

## 6. URL Halaman Dev untuk Cek Manual

- **Issue Panel (Demo ter-seed `MC-62`)**: https://one-atlas-ohpp.atlassian.net/browse/MC-62
- **Issue Panel (E2E `MC-63`)**: https://one-atlas-ohpp.atlassian.net/browse/MC-63
- **Global Page (`Notchcard Console` — Seed Demo & Break the Stamp)**: https://one-atlas-ohpp.atlassian.net/jira/apps/0bc26c5b-5262-4a50-8c98-d9bf7f34ac11/276e05ab-231c-4eef-9a53-edff99c8c69a
