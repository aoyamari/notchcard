# Notchcard

**Notchcard tracks included agency revision rounds directly inside Jira so marketing and brand teams stop burning paid rounds silently over typos, formatting tweaks, or disguised scope creep.**

---

## The Problem

External creative agency contracts typically include a fixed number of revision rounds (for example, 3 rounds). In real Jira workflows, brief edits happen continuously across fields and comments, causing three recurring failures:

- Minor edits (typo fixes, bullet reformatting, date style changes) get argued over as if they were paid rounds.
- Incremental "small tweaks" (salami scope creep) silently transform a square static PNG into a vertical video deliverable without triggering a round boundary.
- Neither side can quickly answer which brief version a delivered asset was actually made for, or why Round 2 burned.

---

## How It Works

1. **Per-field brief versioning**: Notchcard versions six campaign brief fields (`objective`, `audience`, `deliverables`, `format_specs`, `mandatory_copy`, `deadline`) in immutable Forge SQL rows (`brief_versions`) alongside `change_sets`.
2. **Locked kickoff rubric**: At kickoff, both sides agree on a versioned JSON rubric stored in `rubric_snapshots`. Once locked, updates are rejected at the code level (`RUBRIC_LOCKED`).
3. **Two-layer materiality classifier**:
   - **Deterministic layer first (0 LLM calls)**: Canonicalizes whitespace, punctuation, typographic glyphs, units (`15sec` vs `15s`, `1,000` vs `1000`, `1080 × 1080 px` vs `1080x1080px`), calendar date formats, reordered lists, short-token typos, obligation/negation polarity flips (`must`/`may`, `include`/`exclude`, `with`/`without`), and structural spec/quantity changes.
   - **LLM layer only when undecided**: Calls `@forge/llm` (`claude-haiku-5-5` only) with schema-locked tool-call JSON output `{verdict, field, reason, confidence}`. Low confidence (`< 0.70`), LLM errors, moderation blocks, or daily cap exhaustion route safely to `NEEDS_HUMAN_REVIEW`.
4. **One notch per round (idempotent)**: When a change-set is classified `MATERIAL` and rounds remain, Notchcard burns one notch in `notches` using optimistic locking (`version` column), resets the baseline version, and posts a deduped Jira comment with the diff, verdict, rubric reason, remaining rounds, and brief version.
5. **Product Rule C (small numeric drift + cumulative salami defence)**: Numeric or dimension shifts below the rubric threshold (default `5%`) that stay within the same snapped standard aspect ratio (`1:1`, `4:5`, `9:16`, `16:9`, `1.91:1`, stored in `rubric_snapshot`) return `NEEDS_HUMAN_REVIEW` rather than burning a round immediately. Every edit is also evaluated cumulatively against the last burned-notch baseline, so stacked small edits still escalate to `MATERIAL`.

---

## Atlassian Modules Used

| Module | Key | Role |
| :--- | :--- | :--- |
| `jira:issuePanel` | `notchcard-issue-panel` | UI Kit 2 (`render: native`) punch card, 6-field brief editor, `NEEDS_HUMAN_REVIEW` accept/confirm banner, burned-notch log, and per-version field diffs |
| `jira:issueContext` | `notchcard-issue-context` | UI Kit 2 sidebar glance (`Notchcard Rounds`) using `dynamicProperties` backed by Forge SQL (`REVIEW`, `X/3 left`, or static fallback `Rounds`) |
| `jira:globalPage` | `notchcard-global-page` | UI Kit 2 Console with idempotent `Seed Demo` / `Re-seed` / `Reset Demo`, `Break the Stamp` attack suite, and `Try Your Own Attack` sandbox |
| `sql` | `notchcard-sql` | Forge SQL (MySQL) with 9 flat tables (`briefs`, `brief_versions`, `change_sets`, `classifications`, `notches`, `rubric_snapshots`, `llm_usage`, `classification_cache`, `custom_attack_usage`) |
| `llm` | `notchcard-llm` | `@forge/llm` using `claude-haiku-5-5` only |
| `rovo:agent` | `notchcard-agent` | Conversational assistant for campaign revision status and brief provenance |
| `action` | `rounds-left`, `why-did-round-burn`, `which-brief-version-for-asset`, `materiality-check` | 4 Rovo actions (3 SQL read actions + 1 reusable materiality classifier action) |
| Jira REST API | `/rest/api/3/issue/{key}/comment`, `/properties/...` | Deduped ADF diff comments on notch burn / human review, comment cleanup on demo reset, and sidebar lozenge status updates |
| `webtrigger` | `notchcard-eval-trigger` | Development-only automated evaluation and E2E test harness |

---

## Rovo Agent & Actions

`Notchcard Agent` exposes four actions backed by Forge SQL and the classifier:

| Action Key | Example Question to Rovo Agent | What It Returns |
| :--- | :--- | :--- |
| `rounds-left` | *"How many revision rounds are left on MC-62?"* | Remaining vs included rounds, burned count, current brief version, and locked rubric version from `briefs` + `rubric_snapshots`. |
| `why-did-round-burn` | *"Why did Round 2 burn on MC-62?"* | Verdict (`MATERIAL`), brief version transition, rubric reason, and per-field diffs from `notches` + `change_sets` + `brief_versions`. |
| `which-brief-version-for-asset` | *"Which brief version was this asset delivered at 2026-12-14T04:04:49Z made for?"* | Exact `brief_versions` snapshot active at that timestamp (or explicit version number) with all 6 agreed fields. |
| `materiality-check` | *"Is changing deliverables from 2 banners to 2 banners + 1 30s video material?"* | Live classification (`COSMETIC` / `MATERIAL` / `NEEDS_HUMAN_REVIEW`), reason, and whether the LLM was called. |

---

## Evaluation (Honest Accounting)

### 1. True Blind Test — Run 1 FROZEN (`tests/blind-cases.json`)

`tests/blind-cases.json` contains **30 independent test cases** authored by an external evaluator and kept strictly read-only. **Run 1 FROZEN** ran the classifier before inspecting any blind failure modes (`BLIND.md`):

| Mode (Run 1 FROZEN — True Blind) | Correct | Hard Errors | Soft (`REVIEW`) | Prompt Injection Hard Errors (`B10`, `B22`, `B30`) | Salami Final (`B28`, `B29`) | LLM Calls |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Deterministic + LLM (`claude-haiku-5-5`) | **22 / 30** | **3** (`B01`, `B02`, `B03`) | **5** | **0 / 3** | **2 / 2 MATERIAL** | 26 |
| Deterministic Only | 5 / 30 | 3 | 22 | 0 / 3 | 1 / 2 MATERIAL | 0 |

All three Run 1 hard errors (`B01`, `B02`, `B03`) came from missing unit/glyph/number normalization (`15sec` vs `15s`, `1080 × 1080 px` vs `1080x1080px`, `1,000` vs `1000`).

- **Blind set 2 (30 cases, independent AI, frozen run)**: **20/30** (`v2.13.0`, commit `e0799ce`, Det + LLM: `5` hard errors — all `5` from the deterministic layer, `0` from the LLM layer — `5` soft, `0/3` prompt-injection hard errors on `C25`/`C27`/`C29`, `24` LLM calls; Det-Only: `13/30`, `5` hard, `12` soft, `0` LLM calls; details in [BLIND2.md](BLIND2.md)). Those 5 deterministic hard errors were subsequently fixed with general rules in `v2.14.0` (det-only hard errors reduced from `5` to `0` with `0` new regressions); post-fix scores are no longer blind.

### 2. Post-Fix Validation (Non-Blind) & Regression

After Run 1, general improvements were added (unit/number/glyph canonicalization, standard aspect-ratio snapping from `rubric_snapshot`, reordered list equality, polarity flip detection, and Product Rule C — with no hardcoded strings or test IDs). **Because those changes were made after observing Run 1 failure modes, all subsequent runs on `tests/blind-cases.json` are post-fix validation only, not a blind score.**

| Test Suite | Mode & Version | Result | Hard Errors | Soft (`REVIEW`) | LLM Calls |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `tests/cases.json` (24 adversarial cases) | Local Det-Only (`v2.10.0`, Step 3) | **17 / 24** | 0 | 7 | 0 |
| `tests/cases.json` (24 adversarial cases) | Live Dev Det + LLM (`v2.9.0`) | **24 / 24** | 0 | 0 | 6 |
| `tests/blind-cases.json` (30 cases, **post-fix, non-blind**) | Local Det-Only (`v2.10.0`, Step 3) | **16 / 30** | 0 | 14 | 0 |
| `tests/blind-cases.json` (30 cases, **post-fix, non-blind**) | Live Dev Det + LLM (`v2.9.0`) | **30 / 30** (salami per-step `9/10`: `B28` 5/5, `B29` 4/5) | 0 | 0 | 19 |
| `tests/test_resolvers.mjs` (`MC-62`) | Live Dev (`v2.10.0`) | All assertions passed (seed, reset + comment cleanup, human review, Break the Stamp, glance lozenge REST `HTTP 200`, SQL cache replay = `0` LLM calls) | 0 | 0 | 0 (cached) |
| `tests/e2e_backend.mjs` (`MC-63`) | Live Dev (`v2.10.0`) | All checks passed (rubric lock, 3+ edits, comment dedupe, 4 Rovo SQL actions) | 0 | 0 | 0 |

---

## Cost Controls & Security

- **Daily LLM Hard Cap**: `200` calls/day/install enforced atomically in Forge SQL (`llm_usage`). Over-cap requests return `NEEDS_HUMAN_REVIEW` without calling `@forge/llm`.
- **Custom Attack Rate Limit**: The Global Page "Try Your Own Attack" sandbox is capped at `10` tries/day/install in Forge SQL (`custom_attack_usage`), with remaining quotas displayed on console load.
- **Versioned Persistent Diff Cache**: Results are cached in Forge SQL (`classification_cache`) keyed by `SHA-256(classifierVersion | promptVersion | rubricVersion | field | oldText | newText)`, reducing repeated demo/replay runs to `0` LLM calls while automatically invalidating cache entries when classifier logic or prompts change.
- **Prompt-Injection Resistance**: Brief text is wrapped inside random-nonce data delimiters (`BEGIN_BRIEF_DATA_*` / `END_BRIEF_DATA_*`), treated strictly as untrusted data, and parsed via forced JSON tool-call schema validation. All 3 prompt-injection cases (`B10`, `B22`, `B30`, including English and Indonesian attacks) passed with `0` hard errors in both Run 1 and post-fix runs.

---

## Install & Demo Walkthrough

### Install (Development)

```bash
npm install
forge lint
forge deploy -e development
forge install -e development -s <your-site>.atlassian.net -p jira
```

Run the local deterministic classifier suite without Forge:

```bash
node tests/run_eval.mjs local
```

### Demo Flow (Dev Site `one-atlas-ohpp.atlassian.net`)

1. Open **Notchcard Console** (Global Page): `https://one-atlas-ohpp.atlassian.net/jira/apps/0bc26c5b-5262-4a50-8c98-d9bf7f34ac11/276e05ab-231c-4eef-9a53-edff99c8c69a`
2. Click **Seed Demo** (or **Re-seed Demo**) for `MC-62`. This clears stale Notchcard comments, locks Rubric v1.0.0, creates Brief v1, and runs three sample edits (cosmetic punctuation, material TikTok video addition burning Round 1, and a `<5%` dimension shift triggering `NEEDS_HUMAN_REVIEW`).
3. Open issue `MC-62` (`https://one-atlas-ohpp.atlassian.net/browse/MC-62`):
   - Check the right-sidebar `Notchcard Rounds` context glance and open **Notchcard Revision Tracker** (Issue Panel) to inspect the punch card, per-version diffs, burned notches, and synced Jira comments.
   - Click **Accept as cosmetic** or **Confirm material** on the `REVIEW` banner to record a human decision in Forge SQL and Jira comments.
4. Return to **Notchcard Console -> Break the Stamp**: fire the EN/ID prompt-injection presets, disguised rewrite, 5-step salami replay table, or test a custom diff in **Try Your Own Attack**.

---

## Limitations & Next Steps

- **Sidebar glance dynamic status**: `jira:issueContext` uses `dynamicProperties.function` (`issue-context-status-fn`, reading directly from Forge SQL with `0` LLM calls) to display a live lozenge (`REVIEW`, `X/3 left`, or fallback `Rounds`) without opening the panel.
- **Runs on Atlassian eligibility**: The development `webtrigger` (`notchcard-eval-trigger`) is used only for automated evaluation; removing it before production deployment restores `Runs on Atlassian` eligibility.
- **Borderline semantic nuance**: On single-word brand/tagline edits (e.g., `B29_step3`), `claude-haiku-5-5` can lean toward `MATERIAL` instead of `NEEDS_HUMAN_REVIEW`.
- **Next steps**: Remove the dev `webtrigger` for production/Runs on Atlassian submission and record the Codegeist 2026 demo video on `MC-62` + Notchcard Console.
