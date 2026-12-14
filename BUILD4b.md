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

## 2. Akar Masalah & Bukti Dokumentasi / Schema

1. **Format property `com.atlassian.jira.issue:<addonKey>:<moduleKey>:status` adalah mekanisme Connect**, bukan Forge. Jira REST API tetap mengembalikan `HTTP 200` untuk key property apa pun dan menyimpannya, tetapi UI Jira tidak membacanya untuk modul Forge `jira:issueContext` (terlihat dari key resmi Forge di `MC-62` yang memakai format `ari:cloud:ecosystem::extension/...`).
2. **Schema Forge CLI `16.1.0` (`manifest-schema.json`)**: properti `dynamicProperties` hanya ada pada `confluence:contentBylineItem` (2 kemunculan), **tidak ada** pada `jira:issueContext` maupun `jira:issueGlance` (*deprecated*).
3. **Atlassian Issue Tracker `FRGE-1948`**: mengonfirmasi status dinamis (`dynamicProperties`/lozenge) pada `jira:issueContext` Forge tidak berjalan/tidak didukung di UI Jira.

---

## 3. Perubahan yang Diterapkan (`v2.12.0`)

- `manifest.yml`: mengganti label statis yang menyesatkan `"Setup"` (`default`) pada `jira:issueContext` (`notchcard-issue-context`) menjadi label statis netral **`"Rounds"`** (`type: inprogress`). Saat panel dibuka, `issueContext.jsx` menampilkan status live (`"Notchcard: 2/3 rounds left"`, punch-card lozenge, dan banner `REVIEW`).
- `src/jira/glanceStatus.js`: menghentikan `PUT` property Connect yang tidak dipakai UI Jira (menjadi no-op terdokumentasi) dan menambahkan `inspectIssueProperties` untuk diagnostik REST.
- `README.md`: disesuaikan agar jujur menjelaskan label statis `"Rounds"` + alasan keterbatasan Forge `FRGE-1948`.
