# Notchcard — Laporan Build 4c (`dynamicProperties` pada `jira:issueContext`)

- **Deploy aktif**: `development` (`v2.13.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`), validasi manifest server **LOLOS**.
- **Pemakaian LLM**: **`0` call** (kuota harian tetap `156 / 200`, sisa `44`).

---

## 1. Perubahan yang Diterapkan

1. **`manifest.yml`**: menambahkan `dynamicProperties: { function: issue-context-status-fn }` pada `jira:issueContext` (`notchcard-issue-context`) dengan fallback statis `status: { type: lozenge, value: { label: Rounds, type: inprogress } }` (mengikuti pola repo referensi `tbinna/issue-context-test`).
2. **`src/index.js`**: menambahkan handler `issueContextStatus(payload)` yang membaca state langsung dari **Forge SQL** (`getBriefState`, tanpa issue property, tanpa LLM) menggunakan `issue.key` (atau fallback `issue.id` -> `GET /rest/api/3/issue/{id}?fields=key`) dan mengembalikan lozenge:
   - `REVIEW` (`moved`) jika ada `pendingHumanReview`,
   - `X/Y left` (`success`, atau `removed` jika `0`) jika brief aktif tanpa pending review,
   - `Rounds` (`default`) jika belum kickoff.
3. **Cleanup**: menghapus file no-op `src/jira/glanceStatus.js` dan seluruh pemanggilan `PUT` issue property Connect.
4. **`README.md`**: diperbarui singkat untuk menjelaskan `jira:issueContext` `dynamicProperties` berbasis Forge SQL.

---

## 2. Verifikasi Live (`development` `v2.13.0`)

- **Seed Demo `MC-62`**: `ok: true`, menghapus `2` komentar lama (`84935`, `84936`), `"Demo seeded on MC-62: Brief v4, 1/3 round burned (2 left)."`.
- **Uji `issueContextStatus` (0 LLM call)**:
  - `MC-62` (ada pending review): `{"status":{"type":"lozenge","value":{"label":"REVIEW","type":"moved"}}}`
  - `MC-63` (ada pending review): `{"status":{"type":"lozenge","value":{"label":"REVIEW","type":"moved"}}}`
  - `MC-1` (belum kickoff): `{"status":{"type":"lozenge","value":{"label":"Rounds","type":"default"}}}`
- Cek manual di Jira UI: `https://one-atlas-ohpp.atlassian.net/browse/MC-62`.
