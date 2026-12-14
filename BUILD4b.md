# Notchcard — Laporan Build 4b (Investigasi & Fix Lozenge `jira:issueContext`)

- **Deploy aktif**: `development` (`v2.12.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`).
- **Pemakaian LLM**: **`0` call**.

---

## 1. Hasil Inspeksi REST `MC-62` (`GET /rest/api/3/issue/MC-62/properties`)

- **Daftar `propertyKeys` di `MC-62`**:
  1. `ari:cloud:ecosystem::extension/0bc26c5b-5262-4a50-8c98-d9bf7f34ac11/276e05ab-231c-4eef-9a53-edff99c8c69a/static/notchcard-issue-panel`
  2. `com.atlassian.jira.issue:0bc26c5b-5262-4a50-8c98-d9bf7f34ac11:notchcard-issue-context:status`
  3. `issue.content.panel.customised.flag`
- **Hasil `GET` property `com.atlassian.jira.issue:0bc26c5b-5262-4a50-8c98-d9bf7f34ac11:notchcard-issue-context:status`** (`HTTP 200`):
  ```json
  {
    "key": "com.atlassian.jira.issue:0bc26c5b-5262-4a50-8c98-d9bf7f34ac11:notchcard-issue-context:status",
    "value": {
      "type": "lozenge",
      "value": {
        "label": "REVIEW",
        "type": "moved"
      }
    }
  }
  ```

---

## 2. Akar Masalah & Bukti Schema / REST

1. **Format property `com.atlassian.jira.issue:<appId>:<moduleKey>:status` tersimpan tapi tidak mengubah UI Jira**: Jira REST API mengembalikan `HTTP 200` dan menyimpan payload-nya, tetapi UI Jira tetap menampilkan label statis manifest untuk modul Forge `jira:issueContext` (terlihat di `MC-62` bahwa property resmi modul Forge memakai format ARI penuh `ari:cloud:ecosystem::extension/...`).
2. **Schema Forge CLI `16.1.0` (`manifest-schema.json`)**: properti `dynamicProperties` hanya ada pada `confluence:contentBylineItem` (2 kemunculan), **tidak ada** pada `jira:issueContext` maupun `jira:issueGlance`.
3. **Koreksi fakta `FRGE-1948`**: verifikasi langsung ke `https://ecosystem.atlassian.net/rest/api/2/issue/FRGE-1948` menunjukkan `FRGE-1948` (*"Issue context static and dynamic status property do not show"*) sudah berstatus **`Closed` / `Fixed`**, sehingga klaim sebelumnya yang mengutip `FRGE-1948` sebagai blocker aktif dihapus dan hanya menyisakan bukti langsung dari `manifest-schema.json` + REST `MC-62`.

---

## 3. Perubahan yang Diterapkan (`v2.12.0`)

- `manifest.yml`: mengganti label statis yang menyesatkan `"Setup"` (`default`) pada `jira:issueContext` (`notchcard-issue-context`) menjadi label statis netral **`"Rounds"`** (`type: inprogress`). Saat panel dibuka, `issueContext.jsx` menampilkan status live (`"Notchcard: 2/3 rounds left"`, punch-card lozenge, dan banner `REVIEW`).
- `src/jira/glanceStatus.js`: menghentikan `PUT` property Connect yang tidak dipakai UI Jira (menjadi no-op terdokumentasi) dan menambahkan `inspectIssueProperties` untuk diagnostik REST.
- `README.md`: disesuaikan agar jujur menjelaskan label statis `"Rounds"` berdasarkan bukti langsung `manifest-schema.json` dan REST `MC-62` (tanpa klaim `FRGE-1948` yang sudah `Closed/Fixed`).
