# Notchcard — Laporan Build 4 (Glance Status Lozenge, Placeholder Custom Attack, README English)

- **Versi kode**: `2.10.0` (`package.json`)
- **Status deploy dev**: **TERBLOKIR AUTH CLI** — `forge deploy -e development` dan `forge lint` / `forge whoami` gagal dengan error persis:
  `Error: Your API token is no longer valid. Run forge login to reset your login credentials.`
  Sesuai aturan (tanpa login browser interaktif, tanpa print/sentuh secret), eksekusi deploy & tes live dihentikan dan dilaporkan apa adanya.

---

## 1. Langkah 1 — Badge Sidebar Tanpa Dibuka (`jira:issueContext` Status Lozenge)

- **Temuan schema & dokumentasi Forge (CLI 16.1.0 `manifest-schema.json`)**:
  - `jira:issueGlance` sudah berstatus *deprecated* dan digantikan oleh `jira:issueContext`.
  - Properti `dynamicProperties` di `manifest-schema.json` CLI 16.1.0 **hanya tersedia pada `confluence:contentBylineItem`** (2 kemunculan) dan **tidak didukung pada `jira:issueContext` maupun `jira:issueGlance`**.
  - Namun `jira:issueContext` mendukung blok `status` (`type: lozenge`, `value: { label, type }`) di `manifest.yml` **dan** dapat di-override secara dinamis per issue lewat Jira REST API **Set Issue Property** (`PUT /rest/api/3/issue/{issueKey}/properties/com.atlassian.jira.issue:<appId>:<moduleKey>:status`).
- **Implementasi**:
  - `manifest.yml`: menambahkan default `status: { type: lozenge, value: { label: Setup, type: default } }` pada `jira:issueContext` (`notchcard-issue-context`), tanpa menghapus `jira:issuePanel` yang sudah jalan.
  - `src/jira/glanceStatus.js`: menambahkan `syncIssueGlanceStatus(issueKey, state)` yang menyetel lozenge dinamis (`REVIEW` kuning saat `pendingHumanReview`, `X/Y left` hijau/merah saat aktif, `Setup` abu-abu saat reset) dan dipanggil otomatis dari `kickoffBrief`, `saveBriefChanges`, `resolveReview`, `seedDemo`, dan `resetDemo` di `src/index.js`.

## 2. Langkah 2 — Kolom Custom Attack di Break the Stamp

- `src/frontend/globalPage.jsx`:
  - `customOld` dan `customNew` diubah menjadi kosong secara default (`''`) dengan `placeholder` contoh, sehingga ketikan user tidak tertimpa.
  - Menambahkan tombol kecil **"Load example"** di samping **"Run Custom Attack"** untuk mengisi contoh prompt injection hanya bila diklik.

## 3. Langkah 3 — Hasil Tes & Pemakaian LLM

- **Tes Lokal Deterministik (`node`, `0` LLM call, tanpa deploy)**:
  - `tests/cases.json` (24 kasus, det-only): **`17/24` benar**, `7` review, `0` hard error, **`0` LLM call**.
  - `tests/blind-cases.json` (30 kasus, det-only): **`16/30` benar**, **`0` hard error**, `14` soft, **`0` LLM call**.
- **Deploy `v2.10.0` & Tes Live (`test_resolvers.mjs`, `e2e_backend.mjs`, `cases.json` live)**: **belum dijalankan** karena token Forge CLI expired (`Error: Your API token is no longer valid`).
- **Pemakaian LLM pada Build 4**: **`0` call** (di bawah batas maksimal `5`; kuota tersisa tetap `~45/200` berdasarkan catatan terakhir `155/200` di `BUILD3.md`).

## 4. Langkah 4 — Dokumentasi (`README.md` English)

- `README.md` bahasa Inggris ditulis sesuai struktur yang diminta: one-liner + problem, cara kerja (termasuk Rule C & salami kumulatif), daftar modul Atlassian, tabel contoh pertanyaan Rovo Agent per action, bagian **Evaluation yang jujur** (Run 1 FROZEN `22/30` sebagai skor blind sejati dari `BLIND.md`, penjelasan tegas bahwa hasil pasca-perbaikan bukan blind lagi, serta angka det-only lokal `v2.10.0` dari Langkah 3), cost/safety (`200/hari`, `10/hari`, cache berversi, anti prompt-injection), panduan install & demo, serta keterbatasan & langkah berikutnya.

## 5. Aksi yang Dibutuhkan

- Refresh kredensial Forge CLI (`forge login`) di sisi host, lalu jalankan `forge deploy -e development` untuk `v2.10.0` dan verifikasi live `test_resolvers.mjs` + `e2e_backend.mjs` + `cases.json`.
