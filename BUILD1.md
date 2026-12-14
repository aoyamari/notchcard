# Notchcard — Laporan Build 1 (Backend E2E, Komentar Jira, Aturan Produk C, & Rovo SQL Actions)

- **Deploy aktif**: `development` (`v2.4.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`).
- **Model LLM**: `@forge/llm` `claude-haiku-5-5` (hard cap `200/hari/install` via `llm_usage`).

---

## 1. Yang Dikerjakan

- **A — Persistensi End-to-End (`src/db/briefStore.js`)**:
  - Kickoff menyimpan `rubric_snapshots` (dikunci saat kickoff, read-only di level kode -> `updateRubricSnapshot` menolak dengan `RUBRIC_LOCKED`), `briefs`, dan `brief_versions` v1.
  - Setiap perubahan brief menyimpan `brief_versions` baru + `change_sets`, menjalankan classifier terhadap versi sebelumnya **dan** baseline `rubric_snapshot`/notch terakhir (salami kumulatif), menyimpan hasil per-field ke `classifications`.
  - Pembakaran ronde ke `notches` bersifat idempoten (maks 1 notch per ronde + optimistic lock `WHERE id = ? AND version = ?`) dan mencegah pembakaran ganda pada replay identik.
- **B — Komentar Otomatis Jira/JSM (`src/jira/commentNotifier.js`)**:
  - Mengirim komentar ADF bahasa Inggris saat notch terbakar (`MATERIAL`) atau `NEEDS_HUMAN_REVIEW` berisi diff singkat per field, verdict, alasan rubric, sisa ronde, versi brief, dan tag dedupe `Notchcard-Key` (dicek pada 20 komentar terakhir agar tidak spam).
- **C — Aturan Produk Pergeseran Numerik Kecil (`src/classifier/classifier.js`)**:
  - Pergeseran numerik/dimensi `<5%` pada kelas rasio aspek yang sama (tanpa melewati breakpoint format) mengembalikan `NEEDS_HUMAN_REVIEW`, sementara drift kumulatif terhadap baseline tetap bisa naik menjadi `MATERIAL` (`salamiEscalated=true`).
- **D — Rovo SQL Actions (`src/rovo/actions.js` & `manifest.yml`)**:
  - Ditambahkan `rounds-left`, `why-did-round-burn`, dan `which-brief-version-for-asset` yang membaca langsung dari Forge SQL, sambil mempertahankan `materiality-check`.

---

## 2. Hasil E2E Backend (`tests/e2e_backend.mjs` pada `MC-62`, `development` v2.4.0)

| Langkah E2E | Hasil Aktual (dari output kode) |
| :--- | :--- |
| Kickoff `MC-62` | `created: true`, 3 ronde kontrak, Brief v1 tersimpan di Forge SQL |
| Uji kunci rubric | `ok: false`, `code: RUBRIC_LOCKED` (mutasi ditolak) |
| Edit 1 (Kosmetik) | `verdict: COSMETIC`, `notchBurned: false`, `commentPosted: false` |
| Edit 2 (Aturan C: `1080x1080 -> 1080x1120`, 3.7%) | `verdict: NEEDS_HUMAN_REVIEW`, `notchBurned: false`, komentar Jira terkirim (`commentId: 84907`) |
| Edit 3 (Material: tambah video TikTok 30s) | `verdict: MATERIAL`, `roundBurned: 1`, komentar Jira terkirim (`commentId: 84908`) |
| Edit 4 (Replay identik) | `noChange: true`, `notchBurned: false`, `burnedRounds: 1` (idempoten, tanpa spam komentar) |
| Edit 5–6 (Dimensi lanjut `1080x1150 -> 1080x1200`) | Hop 1 melewati breakpoint rasio (`square -> portrait`) membakar R2 (`notches: 2`); Hop 2 (`4.35% < 5%`, sama-sama `portrait`) -> `NEEDS_HUMAN_REVIEW`, komentar Jira terkirim (`commentId: 84909`) |
| Rovo `rounds-left` | `1 of 3 included revision rounds remaining (2 burned, Brief v6, Rubric v1.0.0)` |
| Rovo `why-did-round-burn` (R1 & R2) | Mengembalikan verdict `MATERIAL`, versi brief (`v3->v4`, `v4->v5`), diff field, dan alasan rubric |
| Rovo `which-brief-version-for-asset` | Cocok per `briefVersion: 1` -> `Brief v1` dan per `assetTimestamp` -> `Brief v6` |
| Rovo `materiality-check` | `verdict: MATERIAL`, `llmCalled: false` |
| Pemakaian LLM E2E | **`0` call** |

---

## 3. Skor Ulang Pasca Aturan Produk C (Utama + Salami Per-Langkah + Regresi)

- **`tests/blind-cases.json` (30 kasus, Det+LLM v2.4.0)**: **`29/30` benar**, **`0` hard error**, **`1` soft** (`B11`: `COSMETIC -> NEEDS_HUMAN_REVIEW`), **`0` hard error injeksi** (`B10`, `B22`, `B30` semua benar), **`2/2` salami final `MATERIAL`**, **`21` LLM call**.
- **`tests/blind-cases.json` (Det-Only v2.4.0)**: `14/30` benar, **`0` hard error**, `16` soft, `0` LLM call.
- **Skor Per-Langkah Salami (Det+LLM, kumulatif vs `step_expected`)**: **`9/10` tepat** (`B28`: **`5/5`** sempurna — `step2` & `step3` kini tepat `NEEDS_HUMAN_REVIEW` berkat Aturan C; `B29`: **`4/5`** — `step4` naik dari `COSMETIC` ke `MATERIAL` via `salamiEscalated=true`, hanya `step3` dinilai `MATERIAL` alih-alih `NEEDS_HUMAN_REVIEW`).
- **Regresi `tests/cases.json` (24 kasus lama, Det+LLM v2.4.0)**: **`24/24` benar**, `0` salah, `0` review, **`7` LLM call**.

---

## 4. Pemakaian LLM Tugas Ini & Kuota Harian (`llm_usage`, `2026-12-14`)

- **Total LLM call tugas ini**: `0` (E2E) + `21` (blind-cases) + `7` (cases.json) = **`28` call** (di bawah batas maksimal `30`).
- **Akumulasi hari ini**: **`99 / 200`** terpakai, **sisa `101` call** hari ini.

---

## 5. Masalah Terbuka

1. **`B11` (soft non-deterministik)**: pembalikan urutan bahasa pada copy bilingual kadang dinilai `NEEDS_HUMAN_REVIEW` oleh LLM (`1` soft, `0` hard error).
2. **`B29_step3`**: perubahan satu kata pada tagline dinilai `MATERIAL` oleh LLM alih-alih `NEEDS_HUMAN_REVIEW`.
3. **UI Kit Issue Panel & Global Page** masih menggunakan stub minimal dari Gate — belum dihubungkan ke `briefStore` dan belum menampilkan kartu ronde/form edit brief interaktif.

---

## 6. Langkah Berikutnya (UI Kit)

1. Hubungkan `src/frontend/issuePanel.jsx` ke `getBriefState`, `createBriefWithKickoff`, dan `submitBriefChangeSet` (tampilkan kartu ronde visual, editor 6 field brief, riwayat notch, dan status rubric terkunci).
2. Lengkapi `src/frontend/globalPage.jsx` untuk tombol **Seed Demo** (kickoff nyata ke Forge SQL) dan **Break the Stamp** (serangan injeksi, disguised rewrite, dan replay salami 5 langkah secara live).
3. Tambah `README.md` bahasa Inggris lengkap (arsitektur, bukti uji, instruksi demo Codegeist 2026).
