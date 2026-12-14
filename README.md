# Notchcard

**Indisputable agency revision round tracking inside Jira.**

Demo video: https://youtu.be/FT4Y3r_36QY

## Screenshots

![MC-62 issue panel with the yellow REVIEW banner for Brief v3 to v4, offering "Accept as cosmetic" or "Confirm material", above the versioned brief editor.](docs/screenshots/issue-panel-review.png)
*MC-62 issue panel: a pending REVIEW banner (Brief v3 → v4) with "Accept as cosmetic" / "Confirm material" buttons, above the versioned brief editor.*

![Burned Notches log showing R1 MATERIAL from Brief v2 to v3, and the Brief Version History from v1 to v4.](docs/screenshots/notch-history.png)
*Burned Notches log (R1 burned for a MATERIAL change, Brief v2 → v3) and the per-field Brief Version History.*

![Right sidebar Notchcard Rounds glance expanded to show REVIEW pending, with the Notchcard panel on the parent issue.](docs/screenshots/sidebar-lozenge.png)
*Right-sidebar "Notchcard Rounds" glance showing rounds left and REVIEW pending, next to the Notchcard panel.*

![Break the Stamp salami split 5-step replay table on the Notchcard Console, with every step marked PASS.](docs/screenshots/break-the-stamp-salami.png)
*Break the Stamp: the 5-step salami split replay, where small edits escalate to MATERIAL through cumulative drift (all 5 steps PASS).*

![Rovo Notchcard Agent answering what changed in the MC-62 brief and why a round burned.](docs/screenshots/rovo-agent.png)
*Rovo "Notchcard Agent" explaining what changed in the MC-62 brief and why a round burned, grounded in the stored history.*

---

## The Problem

Marketing and brand teams working with external creative agencies sign contracts that include a fixed number of free revision rounds (for example, 3 rounds). Inside Jira, brief edits happen continuously across fields and comments, causing recurring disputes:

- Typos, bullet formatting, or date-style edits get argued over as if they consumed a paid round.
- Series of tiny "quick tweaks" (salami scope creep) quietly turn a square static image into a vertical video deliverable without triggering a round boundary.
- Neither side can quickly prove why a specific round burned, or which version of the brief a delivered asset was actually made for.

---

## How It Works

1. **Field-level brief versioning**: Notchcard versions six structured brief fields (`objective`, `audience`, `deliverables`, `format_specs`, `mandatory_copy`, `deadline`) in immutable Forge SQL rows (`brief_versions`) alongside `change_sets`.
2. **Kickoff-locked rubric**: Both sides agree on a versioned JSON rubric at kickoff (`rubric_snapshots`, including standard aspect ratios `1:1`, `4:5`, `9:16`, `16:9`, `1.91:1` and the small numeric drift threshold `5%`). After kickoff, updates are rejected at the code level (`RUBRIC_LOCKED`).
3. **Two-layer materiality classifier (`COSMETIC` / `MATERIAL` / `NEEDS_HUMAN_REVIEW`)**:
   - **Deterministic layer first (0 LLM calls)**: Canonicalizes whitespace, punctuation, typographic glyphs, cardinal number words, duration timecodes, units, physical dimensions with DPI, calendar date formats, reordered lists, short-token typos, obligation/negation polarity flips, legal qualifiers on `mandatory_copy`, and small `<5%` same-aspect-ratio shifts (`NEEDS_HUMAN_REVIEW`).
   - **LLM layer only when undecided**: Calls `@forge/llm` (`claude-haiku-5-5` only) with schema-locked JSON tool output `{verdict, field, reason, confidence}`, randomized-nonce prompt-injection delimiters, a hard cap of **200 LLM calls/day/install** stored in Forge SQL (`llm_usage`), and a versioned SHA-256 diff cache (`classification_cache`). Over-cap, low confidence, or LLM errors route safely to `NEEDS_HUMAN_REVIEW`.
4. **One notch per round (idempotent)**: When a change-set (or cumulative salami drift against the last burned-notch baseline) is `MATERIAL` and rounds remain, Notchcard burns one notch in `notches` with optimistic locking, updates the baseline, and posts a deduped Jira comment with the per-field diff, verdict, rubric reason, remaining rounds, and brief version.
5. **Rovo Agent & Break the Stamp**:
   - `Notchcard Agent` answers remaining rounds, grounded per-version brief changes, why a specific round burned, and which brief version an asset was produced against via 4 Rovo actions (`rounds-left`, `why-did-round-burn`, `which-brief-version-for-asset`, `materiality-check`).
   - **Break the Stamp** on the Global Page fires live EN/ID prompt-injection attacks, disguised rewrites, a 5-step salami replay table, and a rate-limited (`10/day/install`) **Try Your Own Attack** sandbox.

---

## Architecture

Built on **Atlassian Forge** (`nodejs24.x`, UI Kit 2 `render: native`):

- **Jira Issue Panel (`jira:issuePanel`)**: Punch card visual, 6-field brief editor, locked rubric badge, `NEEDS_HUMAN_REVIEW` resolution banner (`Accept as cosmetic` / `Confirm material`), burned-notch log, and per-version field diffs.
- **Jira Issue Context (`jira:issueContext`)**: Right-sidebar glance (`Notchcard Rounds`) using `dynamicProperties` backed by Forge SQL (`REVIEW`, `X/3 left`, or fallback `Rounds`).
- **Jira Global Page (`jira:globalPage`)**: `Notchcard Console` with idempotent `Seed Demo` / `Re-seed` / `Reset Demo` (including Notchcard Jira comment cleanup), `Break the Stamp`, and daily quota indicators.
- **Forge SQL (`sql`, MySQL)**: 9 flat tables with optimistic `version` columns (`briefs`, `brief_versions`, `change_sets`, `classifications`, `notches`, `rubric_snapshots`, `llm_usage`, `classification_cache`, `custom_attack_usage`).
- **Forge LLM (`llm`)**: `@forge/llm` bound strictly to `claude-haiku-5-5`.
- **Rovo (`rovo:agent` + 4 `action` modules)**: SQL-grounded conversational assistant and reusable `materiality-check` action.

---

## Install & Deploy

Prerequisites: Node.js 22+, Forge CLI (`forge login`), and a Jira Cloud site.

```bash
npm install
forge lint
forge deploy -e development
forge install -e development -s <your-site>.atlassian.net -p jira
```

### Demo Flow

1. Open **Notchcard Console** (Global Page) and click **Seed Demo** on a Jira issue (e.g., `MC-62`).
2. Open the issue to view the sidebar glance, the **Notchcard Revision Tracker** issue panel (punch card, brief editor, version diffs, and `REVIEW` banner), and synced Jira comments.
3. Return to **Notchcard Console -> Break the Stamp** to run preset attacks, the 5-step salami replay, or a custom attack.

---

## Running Tests

```bash
# Pure local deterministic classifier evaluation (0 LLM calls, no Forge required)
node tests/run_eval.mjs local

# End-to-end backend & resolver suites against a deployed development webtrigger
node tests/test_resolvers.mjs <webtrigger-url-file> <issue-key>
node tests/e2e_backend.mjs <webtrigger-url-file> <issue-key>
```

---

## Evaluation (Honest Blind Results)

Notchcard's classifier was evaluated on two independent, read-only blind test sets (`tests/blind-cases.json` and `tests/blind-cases-2.json`, 30 cases each), authored by a separate AI and unseen by the builder prior to frozen scoring:

- **Blind set 1 (30 cases, frozen run)**: **22 / 30** (`3` hard errors, `5` soft `NEEDS_HUMAN_REVIEW`, `0` hard errors on prompt injection; see [docs/EVALUATION.md](docs/EVALUATION.md)).
- **Blind set 2 (30 cases, frozen run)**: **20 / 30** (`5` hard errors — all `5` from the deterministic layer, `0` from the LLM layer — `5` soft `NEEDS_HUMAN_REVIEW`, `0` hard errors on prompt injection; see [docs/EVALUATION.md](docs/EVALUATION.md)).

General deterministic fixes were applied after each blind run (without hardcoding test strings or IDs); post-fix re-runs are not reported as blind scores.

---

## License

[MIT](LICENSE)
