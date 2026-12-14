# Notchcard

**Revision round tracker and materiality classifier for marketing/brand teams working with external creative agencies — built on Atlassian Forge (Codegeist 2026: Apps for Business Teams + Best Agents).**

---

## Why Notchcard Exists

Creative agency contracts typically include **N free revision rounds** (for example, 3 rounds). In day-to-day Jira work, marketing teams and external agencies constantly argue over the same three questions:

1. *"Did fixing a typo or reformatting bullets burn one of our paid revision rounds?"*
2. *"Did five tiny 'quick tweaks' quietly turn a square PNG into a vertical TikTok video (salami scope creep)?"*
3. *"Which version of the brief was this delivered asset actually produced against?"*

Notchcard solves this directly inside Jira with a **locked kickoff rubric**, **per-field brief versioning**, a **deterministic-first + `@forge/llm` (`claude-haiku-5-5`) materiality classifier**, **idempotent revision notch burning**, **deduped Jira/JSM diff comments**, and a **Rovo Agent** backed by **Forge SQL**.

---

## Key Features

- **Per-Field Campaign Brief Versioning**: Tracks 6 structured brief fields (`objective`, `audience`, `deliverables`, `format_specs`, `mandatory_copy`, `deadline`) across immutable `brief_versions` rows in Forge SQL.
- **Locked Kickoff Rubric (`rubric_snapshots`)**: Both brand and agency agree on a versioned JSON rubric at kickoff (including standard aspect ratios `1:1`, `4:5`, `9:16`, `16:9`, `1.91:1` and small numeric drift threshold `5%`). After kickoff, updates are rejected at the code level (`RUBRIC_LOCKED`).
- **Two-Layer Materiality Classifier (`COSMETIC` / `MATERIAL` / `NEEDS_HUMAN_REVIEW`)**:
  1. **Deterministic layer (0 LLM calls)**: Handles whitespace/case/punctuation/glyph/unit canonicalization (`15sec` vs `15s`, `1,000` vs `1000`, `1080 × 1080 px` vs `1080x1080px`), calendar date formats, reordered lists, short-token typos, obligation/negation polarity flips (`must`/`may`, `include`/`exclude`, `with`/`without`), structural/spec changes, and small `<5%` same-aspect-ratio shifts (`NEEDS_HUMAN_REVIEW`).
  2. **Semantic LLM layer (`@forge/llm`, `claude-haiku-5-5` ONLY)**: Invoked only for undecided semantic diffs with schema-locked tool-call JSON output `{verdict, field, reason, confidence}`, randomized-nonce prompt-injection delimiters, a **200 calls/day/install hard cap** in Forge SQL (`llm_usage`), and persistent SHA-256 diff caching (`classification_cache`) keyed by `classifierVersion|promptVersion|rubricVersion|field|old|new`.
- **Salami Scope-Creep Defence**: Evaluates every edit both against the previous version (`v(n-1) -> v(n)`) and cumulatively against the last burned-notch baseline (`baseline -> v(n)`).
- **Idempotent Punch Card & Human-in-the-Loop**: Burns at most one notch per revision round with optimistic concurrency (`version` column). `NEEDS_HUMAN_REVIEW` banners let reviewers click **Accept as cosmetic** or **Confirm material**, persisting the decision in Forge SQL and posting a deduped Jira comment.
- **Jira Sidebar Visibility & Console**:
  - `jira:issueContext` (`Notchcard Rounds`) with a dynamic status lozenge (`2/3 left`, `REVIEW`, `0/3 left`) synced via Jira Issue Property REST API.
  - `jira:issuePanel` (`Notchcard Revision Tracker`) with visual punch card, 6-field editor, burned-notch log, and per-version field diffs.
  - `jira:globalPage` (`Notchcard Console`) with idempotent **Seed Demo / Re-seed / Reset Demo** (including Notchcard Jira comment cleanup) and **Break the Stamp** (live EN/ID prompt injection, disguised rewrite, 5-step salami replay table, and a 10/day rate-limited **Try Your Own Attack** sandbox).
- **Rovo Agent (`Notchcard Agent`) + 4 Reusable Actions**:
  - `rounds-left`: reports remaining included revision rounds from Forge SQL.
  - `why-did-round-burn`: returns verdict, rubric reason, and per-field diffs for a specific round.
  - `which-brief-version-for-asset`: resolves which brief version was active by version ID or ISO timestamp.
  - `materiality-check`: reusable action to classify any proposed field edit against the locked rubric.

---

## Architecture & Forge Modules

| Module | Key | Purpose |
| :--- | :--- | :--- |
| `jira:issuePanel` | `notchcard-issue-panel` | UI Kit 2 (`render: native`) punch card, brief editor, review banner, version diffs |
| `jira:issueContext` | `notchcard-issue-context` | UI Kit 2 sidebar glance with dynamic lozenge (`2/3 left` / `REVIEW`) |
| `jira:globalPage` | `notchcard-global-page` | UI Kit 2 Console (`Seed Demo`, `Break the Stamp`, `Try Your Own Attack`) |
| `sql` | `notchcard-sql` | Forge SQL (MySQL), 9 flat tables with optimistic `version` columns |
| `llm` | `notchcard-llm` | `@forge/llm` (`claude-haiku-5-5` only) |
| `rovo:agent` | `notchcard-agent` | Conversational revision-round assistant |
| `action` | `materiality-check`, `rounds-left`, `why-did-round-burn`, `which-brief-version-for-asset` | SQL-backed & classifier Rovo actions |

**Forge SQL Tables (9 flat tables):** `briefs`, `brief_versions`, `change_sets`, `classifications`, `notches`, `rubric_snapshots`, `llm_usage`, `classification_cache`, `custom_attack_usage`.

---

## Verified Evaluation Results (From Code Output)

All numbers below come directly from recorded test runs against the deployed `development` app (`one-atlas-ohpp.atlassian.net`):

| Benchmark | Mode | Score | Hard Errors | Soft (`REVIEW`) | LLM Calls | Source |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `tests/cases.json` (24 adversarial cases) | Det + LLM (`v2.9.0`) | **24 / 24** | 0 | 0 | 6 | [BUILD3.md](BUILD3.md) |
| `tests/blind-cases.json` (30 independent blind cases) | **Run 1 FROZEN** Det + LLM | 22 / 30 | 3 (`B01–B03`) | 5 | 26 | [BLIND.md](BLIND.md) |
| `tests/blind-cases.json` (30 independent blind cases) | Det + LLM (`v2.9.0`) | **30 / 30** | **0** | **0** | 19 | [BUILD3.md](BUILD3.md) |
| `tests/blind-cases.json` (30 independent blind cases) | Det-Only (`v2.9.0` / `v2.10.0` local) | 16 / 30 | **0** | 14 | 0 | [BUILD4.md](BUILD4.md) |
| Salami Per-Step (`B28` + `B29`, 10 steps) | Det + LLM (`v2.9.0`) | **9 / 10** (`B28` 5/5, `B29` 4/5) | 0 | 1 | included above | [BUILD3.md](BUILD3.md) |
| Prompt Injection (`B10`, `B22`, `B30`) | Run 1 & `v2.9.0` Det + LLM | **3 / 3** | **0** | **0** | included above | [BLIND.md](BLIND.md) |
| `tests/test_resolvers.mjs` (`MC-62`) | Live `dev` (`v2.9.0`) | **All assertions passed** | 0 | 0 | 2 (`0` on cache replay) | [BUILD3.md](BUILD3.md) |
| `tests/e2e_backend.mjs` (`MC-63`) | Live `dev` (`v2.9.0`) | **All checks passed** | 0 | 0 | 0 | [BUILD3.md](BUILD3.md) |

---

## Local Testing & Development

```bash
# Install dependencies
npm install

# Run pure local deterministic classifier evaluation (0 LLM calls, no Forge required)
node tests/run_eval.mjs local

# Lint, deploy to development, and install on a Jira site
forge lint
forge deploy -e development
forge install -e development -s <your-site>.atlassian.net -p jira
```

## License

Built for Atlassian Codegeist 2026.
