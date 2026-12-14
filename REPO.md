# Notchcard — Laporan Push & Verifikasi Repo Publik

- **URL Repo**: `https://github.com/aoyamari/notchcard`
- **Visibility**: `PUBLIC` (terverifikasi via `gh repo view aoyamari/notchcard --json url,visibility`)
- **Akun GitHub (`gh auth status`)**: `aoyamari` (`active: true`)
- **Pemakaian LLM**: `0` call (tanpa deploy, `MC-62` tidak disentuh)

---

## 1. Hasil Scan Secret (Working Tree & Seluruh History Git)

- **Tracked files dipindai**: `37` file (`Suspicious tracked filenames: []`)
- **Commit history dipindai**: `32` commit (`git rev-list --all`)
- **Temuan secret (token Atlassian/GitHub/AWS/OpenAI/Anthropic, private key PEM, Authorization header, webtrigger URL, cookie, env Forge)**: **`0` temuan** (bersih di working tree maupun seluruh history).

---

## 2. Aturan `.gitignore`

File/folder yang di-ignore (tidak ter-commit):
- `node_modules/`
- `.env`, `.env.*`
- `*.log`
- `.forge/`, `.forge-*`, `forge-logs*`
- `tests/*_results.json`, `tests/det_*.json`
