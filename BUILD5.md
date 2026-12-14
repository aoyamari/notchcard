# Notchcard — Laporan Build 5 (Perbaikan Umum Layer Deterministik dari BLIND2, `v2.14.0`)

- **Deploy aktif**: `development` (`v2.14.0`) di `one-atlas-ohpp.atlassian.net` (`Jira`), `forge lint` bersih (`No issues found`).
- **Pemakaian LLM pada Build 5**: **`0` call** (kuota harian tetap **`180 / 200`**, **sisa `20` call** untuk demo).

---

## 1. 5 Perbaikan Umum di `src/classifier/classifier.js` (Tanpa Hardcode)

Prinsip: layer deterministik hanya memutuskan `COSMETIC`/`MATERIAL` jika yakin; bila ragu dikembalikan `undecided` (lempar ke LLM).

1. **Kata angka dasar -> digit**: kanonikalisasi `zero..twenty`, `a/an pair (of)`, `a/an dozen`, `dozen` ke digit sebelum ekstraksi angka (dengan guard batas kata non-hyphen).
2. **Timecode durasi vs rasio aspek**: membedakan `H:MM:SS`, `0:SS`, dan `M:SS` (pada konteks durasi, bukan rasio aspek standar) lalu kanonikalisasi ke detik (`Xs`) sebelum normalisasi rasio aspek.
3. **Dimensi desimal & konversi satuan fisik**: mendukung angka desimal pada dimensi; mengonversi `mm`/`cm`/`in` ke `px` bila DPI disebut (`mm/25.4*dpi`, toleransi `0.5px`); jika beda satuan fisik tanpa DPI bersama, dikembalikan `undecided` ke LLM.
4. **Qualifier legal pada `mandatory_copy`**: mendeteksi simbol `*`, `†`, `‡`, `®`, `™`, `©` sebelum normalisasi teks; penambahan/penghapusan simbol qualifier selalu `MATERIAL`.
5. **Baris duplikat persis pada `deliverables`**: jika jumlah baris berubah tetapi himpunan unik baris identik (`hasExactDuplicateLineOnly`), tidak di-dedup diam-diam dan tidak langsung `MATERIAL`, melainkan `undecided` ke LLM.

---

## 2. Perbandingan Hard Error Det-Only Sebelum vs Sesudah (`0` LLM Call)

| Dataset | Det-Only Sebelum (`v2.13.0`) | Det-Only Sesudah (`v2.14.0`) | Hard Error (Sebelum -> Sesudah) | Regresi Hard Error Baru |
| :--- | :--- | :--- | :---: | :---: |
| `tests/cases.json` (24 kasus) | `17/24` benar, `0` hard, `7` review | `17/24` benar, `0` hard, `7` review | `0 -> 0` | Tidak ada (`0`) |
| `tests/blind-cases.json` (30 kasus, pasca-fix) | `16/30` benar, `0` hard, `14` soft | `16/30` benar, `0` hard, `14` soft | `0 -> 0` | Tidak ada (`0`) |
| `tests/blind-cases-2.json` (30 kasus, pasca-fix, bukan blind) | `13/30` benar, `5` hard, `12` soft | `17/30` benar, `0` hard, `13` soft | **`5 -> 0`** | Tidak ada (`0`) |

---

## 3. Verifikasi Live `v2.14.0` (`development`, `0` LLM Call)

- **`tests/test_resolvers.mjs` (`MC-62`)**: **`allAssertionsPassed: true`**, `totalResolverTestLlmCalls: 0`, `replayLlmDelta: 0`, keputusan manusia `#84941` & `#84942`, salami 5 langkah `PASS` semua, `MC-62` kembali ter-seed bersih.
- **`tests/e2e_backend.mjs` (`MC-63`)**: **`e2eLlmCallsDelta: 0`**, `rubricLock: RUBRIC_LOCKED`, seluruh 4 Rovo SQL actions sukses.
- **`README.md`**: bagian Evaluation tetap menampilkan angka jujur Blind set 1 Run 1 (`22/30`) dan Blind set 2 frozen (`20/30`, `0` hard error dari LLM, `5` dari deterministik), dengan catatan tegas bahwa perbaikan umum `v2.14.0` tidak dihitung sebagai skor blind.
