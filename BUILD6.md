# Notchcard — Laporan Build 6 (Perbaikan Halusinasi Agen Rovo, `v2.15.0`)

- **Deploy aktif**: `development` (`v2.15.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`).
- **Status `MC-62`**: **tidak disentuh** (tanpa Seed/Reset Demo — data demo tetap utuh: Brief v4, Baseline v3, R1 burned, REVIEW pending).
- **Pemakaian LLM pada Build 6**: **`0` call** (batas maks `2`; kuota harian di `llm_usage` = **`181 / 200`**, **sisa `19` call**).

---

## 1. Akar Masalah

Sebelumnya, action `rounds-left` hanya mengembalikan angka ringkasan (`includedRounds`, `burnedRounds`, `roundsRemaining`, `currentBriefVersion`) **tanpa riwayat change-set per versi**. Saat ditanya *"What changed in the brief on MC-62 and does it burn a round?"*, agen Rovo memanggil `rounds-left`, mendapatkan angka ronde yang benar (`1 burned, 2 left, v4`), lalu mengarang sendiri detail perubahan field `Objective`.

---

## 2. Perubahan yang Diterapkan (`v2.15.0`)

1. **Perluasan Action `rounds-left` (`src/rovo/actions.js`, tetap 4 action)**:
   - Membaca `brief_versions`, `change_sets`, `classifications`, dan `notches` dari Forge SQL untuk mengembalikan:
     - `burnedRoundsDetail`: daftar perubahan `MATERIAL` yang benar-benar membakar ronde (`roundBurned != null`).
     - `pendingReview`: objek perubahan `NEEDS_HUMAN_REVIEW` terbaru yang masih menunggu konfirmasi manusia (belum membakar ronde).
     - `changeHistory`: riwayat kronologis lengkap per versi (`fromVersion`, `toVersion`, `field`, `oldText`, `newText`, `verdict`, `reason`, `roundBurned`, `pendingHumanReview`).
2. **Pengetatan Prompt Agen Rovo (`manifest.yml`)**:
   - Mewajibkan pemanggilan `rounds-left` terlebih dahulu untuk setiap pertanyaan soal perubahan brief, ronde terbakar, atau pending review.
   - Menambahkan **STRICT GROUNDING RULE**: agen hanya boleh menyebut field, teks lama/baru, verdict, dan alasan yang persis dikembalikan oleh tool; jika kosong/gagal, wajib menyatakan data tidak tersedia tanpa menebak.
   - Membedakan secara eksplisit antara ronde yang sudah terbakar (`burnedRoundsDetail`), review pending (`pendingReview` — belum terbakar), dan edit kosmetik (`COSMETIC` — tidak membakar ronde).
   - Memperbarui deskripsi `rounds-left` agar agen tahu action ini mengembalikan riwayat perubahan per versi.

---

## 3. Hasil Tes (`development` `v2.15.0`, `0` LLM Call)

- **Uji langsung handler `rounds-left` pada `MC-62` (read-only, tanpa Rovo, `0` LLM call)**:
  - `burnedRoundsDetail`: memuat **hanya** `deliverables` `v2->v3` (`"3 static Instagram posts and 1 hero banner."` -> `"3 static Instagram posts, 1 hero banner, and 1 30s TikTok video."`, `verdict: MATERIAL`, `roundBurned: 1`) — **tidak memuat `Objective`**.
  - `pendingReview`: memuat `format_specs` `v3->v4` (`"1080x1080px square PNG, max 2MB."` -> `"1080x1120px square PNG, max 2MB."`, `verdict: NEEDS_HUMAN_REVIEW`, `pendingHumanReview: true`) — **tidak memuat `Objective`**.
  - `changeHistory`: mencatat 3 entri nyata dari Forge SQL (`v1->v2` kosmetik tanda seru pada `objective` dengan `verdict: COSMETIC`, `roundBurned: null`; `v2->v3` material `deliverables` R1; `v3->v4` review pending `format_specs`).
- **`tests/test_resolvers.mjs` (`MC-61`, agar `MC-62` tetap utuh)**: **`allAssertionsPassed: true`**, `totalResolverTestLlmCalls: 0`, `replayLlmDelta: 0`.
- **`tests/e2e_backend.mjs` (`MC-63`)**: **`e2eLlmCallsDelta: 0`**, `rubricLock: RUBRIC_LOCKED`, seluruh 4 Rovo SQL actions lolos.
