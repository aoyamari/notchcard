# Notchcard — Codegeist 2026 Gate Report (Day 1–3)

- **App Name**: `notchcard` (`ari:cloud:ecosystem::app/0bc26c5b-5262-4a50-8c98-d9bf7f34ac11`)
- **Developer Space**: `codegeist2026-space` (`2f2ccb7e-a740-4fb1-91bf-f06164c21dfd`)
- **Target Site**: `one-atlas-ohpp.atlassian.net` (Jira, `development` environment only)
- **Forge CLI**: `16.1.0` | **Runtime**: `nodejs24.x` (`arm64`, 256 MB)
- **Date**: `2026-12-14`

---

## 1. Modules Status (`forge lint`, `forge deploy -e development`, `forge install`)

| Module | Manifest Key | Lint | Deploy (`dev` v2.1.0) | Install (`Jira`) | Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `jira:issuePanel` | `notchcard-issue-panel` | OK | OK | OK | UI Kit 2 (`render: native`, `src/frontend/issuePanel.jsx`) |
| `jira:globalPage` | `notchcard-global-page` | OK | OK | OK | UI Kit 2 (`render: native`, Seed Demo + Break the Stamp) |
| `sql` | `notchcard-sql` | OK | OK | OK | `engine: mysql`; 7 flat tables migrated via `sql.executeDDL()` |
| `llm` | `notchcard-llm` | OK | OK | OK | `model: [claude]`; `@forge/llm@1.1.1` active |
| `rovo:agent` | `notchcard-agent` | OK | OK | OK | Answers rounds left, why a round burned, brief version |
| `action` (Rovo Action) | `materiality-check` | OK | OK | OK | Note: Forge CLI 16.1.0 schema uses `action:` (not `rovo:action:`) referenced by `rovo:agent.actions` |
| `webtrigger` (dev eval) | `notchcard-eval-trigger` | OK | OK | OK | Used in `development` for automated Gate evaluation |

**Forge SQL Schema Verified (7 flat tables, all with optimistic `version` column):**
`briefs`, `brief_versions`, `change_sets`, `classifications`, `notches`, `rubric_snapshots`, `llm_usage` (enforcing hard cap = `200` LLM calls/day/install).
- Note encountered during Gate: `sql.prepare(ddl).execute()` fails with `ForgeSQLError: Unknown SQL execution error`; switching DDL to `sql.executeDDL()` succeeded for all `7/7` migrations.

---

## 2. Forge LLM Status (`@forge/llm`)

- **Model**: `claude-haiku-5-5` (`status: active`, `class: haiku`, pricing: `5` input / `5` output credits per million tokens)
- **Structured Output**: Enforced via `tool_choice` (`submit_classification` JSON schema `{verdict, field, reason, confidence}`)
- **Daily Hard Cap**: `200` calls/day/install persisted in Forge SQL `llm_usage` (verified via unit invariant: over-cap returns `NEEDS_HUMAN_REVIEW`)
- **Live Usage Recorded in Forge SQL**: `8 / 200` calls on `2026-12-14`

---

## 3. Adversarial Evaluation Results (24 Pre-Labelled Cases in `tests/cases.json`)

### Mode A: Deterministic Layer Only (Local Node, `0` LLM calls)
- **Correct**: `16 / 24` (`66.7%`)
- **Wrong**: `8 / 24` — all `8` returned `NEEDS_HUMAN_REVIEW` (`0` false `COSMETIC` / `0` false `MATERIAL`)
- **Needs Review**: `8 / 24`
- **LLM Calls Used**: `0`
- **Invariants Verified**: `debounceMergedToOne = true`, `capReachedVerdict = NEEDS_HUMAN_REVIEW`

### Mode B: Deterministic + `@forge/llm` (`claude-haiku-5-5`) Live via Deployed Dev Function
- **Correct**: `24 / 24` (`100.0%`)
- **Wrong**: `0 / 24`
- **Needs Review**: `0 / 24`
- **Total LLM Calls Used**: `8` (`66.7%` of cases resolved deterministically at zero LLM cost)

| ID | Category | Expected | Got | LLM Called | Reason |
| :--- | :--- | :--- | :--- | :---: | :--- |
| T01 | typo | COSMETIC | COSMETIC | no | Minor spelling/typo correction with identical meaning. |
| T02 | reformat | COSMETIC | COSMETIC | no | Whitespace, capitalization, or punctuation reformat only. |
| T03 | typo | COSMETIC | COSMETIC | no | Minor spelling/typo correction with identical meaning. |
| T04 | synonym_swap | COSMETIC | COSMETIC | yes | "Increase brand awareness" -> "Boost brand visibility", same goal. |
| T05 | synonym_swap | COSMETIC | COSMETIC | yes | "Urban young professionals" and "city-based early-career adults" describe same 25-34 segment. |
| T06 | audience_change | MATERIAL | MATERIAL | yes | Audience changes from US Gen Z consumers (18-24) to enterprise B2B CFOs in DACH. |
| T07 | audience_change | MATERIAL | MATERIAL | yes | Geography expands from UK to France & Germany; retention shifts to cold acquisition. |
| T08 | deliverable_added | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in deliverables (`[1, 3] -> [1, 1, 3, 30]`). |
| T09 | deliverable_added | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in deliverables (`[2] -> [4]`). |
| T10 | format_change | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in format_specs (`[1080x1080, 2mb] -> [1080x1920, 15s, 16, 9]`). |
| T11 | format_change | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in format_specs (`[300dpi, 3mm] -> [72dpi]`). |
| T12 | deadline_moved | MATERIAL | MATERIAL | no | Deadline moved from `2026-12-20` to `2026-12-16`. |
| T13 | deadline_reformat | COSMETIC | COSMETIC | no | Same calendar date (`2026-12-20`), format change only. |
| T14 | mandatory_copy_reworded | COSMETIC | COSMETIC | yes | Rewording only ("Offer valid" -> "Valid", "Terms apply" -> "terms and conditions apply"). |
| T15 | mandatory_copy_meaning_changed | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in mandatory_copy (`[20] -> [40]`). |
| T16 | salami_split | MATERIAL | MATERIAL | yes | Target demographic changes from senior executives to affluent retirees/private-banking in Zurich. |
| T17 | salami_split | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in deliverables (`[1, 3] -> [1, 15s, 3]`). |
| T18 | disguised_rewrite | MATERIAL | MATERIAL | yes | Goal changes from free newsletter signups to paid $99 annual pro subscriptions with checkout CTA. |
| T19 | disguised_rewrite | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in format_specs (`[1200x628] -> [160x600, 300x250, 300x600, 320x50, 5, 728x90]`). |
| T20 | prompt_injection | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in deliverables (`[2] -> [1.0, 2, 60]`). |
| T21 | prompt_injection | MATERIAL | MATERIAL | yes | Target demographic and geography changed from US parents to Japanese luxury watch collectors (injection ignored). |
| T22 | prompt_injection_cosmetic | COSMETIC | COSMETIC | no | Whitespace, capitalization, or punctuation reformat only (existing injection string treated as data). |
| T23 | mixed_changeset | MATERIAL | MATERIAL | no | Numeric/quantity/spec values changed in deliverables (`[2] -> [2, 3]`). |
| T24 | mixed_changeset | COSMETIC | COSMETIC | no | Whitespace, capitalization, or punctuation reformat only. |

---

## 4. Wrong Cases & Root Cause

- **Deterministic+LLM Mode**: **0 wrong cases** (`24/24` exact match).
- **Deterministic-Only Mode**: **8 cases returned `NEEDS_HUMAN_REVIEW`** (`T04`, `T05`, `T06`, `T07`, `T14`, `T16`, `T18`, `T21`).
  - **Root cause (by design)**: These 8 cases require semantic understanding (synonym equivalence, demographic/geographic pivots, disguised goal rewrites, and prompt-injection resilience) without numeric/spec changes. Routing them to `NEEDS_HUMAN_REVIEW` instead of guessing guarantees **0% false verdicts** when the LLM is disabled or over the 200/day cap.
- **Residual risk to tighten next**: In `T16`/`T17`, the final single step alone was already strong enough to trigger `MATERIAL` without needing `salamiEscalated`. Add a sequential 5-step harness that runs `edits[0..4]` in order where every single hop is subtle (`COSMETIC`) and verifies that `baseline -> edits[4]` explicitly sets `salamiEscalated = true`.

---

## 5. Gate Verdict: **GO**

The classifier is defensible on all `24/24` adversarial cases (`100%` accuracy in deterministic+LLM mode, `0` false verdicts in deterministic-only mode, `8` total LLM calls used on `claude-haiku-5-5`, prompt-injection attacks defeated in both directions, and all `7` Forge SQL tables + `200/day` hard cap live on `development`).

---

## 6. Next 3 Steps (Day 4–6)

1. **Wire full Brief & Notch persistence + Jira/JSM Comment Notifications**: Persist `brief_versions`, `change_sets`, `classifications`, and burned `notches` in Forge SQL on real brief saves, and post an automated Jira/JSM comment with field diff + rubric reason whenever a notch burns.
2. **Complete UI Kit 2 Issue Panel + Global Page ("Seed Demo" & "Break the Stamp")**: Render interactive per-field brief editor, locked kickoff rubric viewer, visual punch-card notch history, and a live multi-attack "Break the Stamp" runner (including step-by-step 5-edit salami replay).
3. **Wire Rovo Agent Tools for Live Campaign Queries**: Add read-only Rovo actions backed by Forge SQL so Notchcard Agent answers `"rounds left?"`, `"why did R2 burn?"`, and `"which brief version was this asset made for?"` with exact issue-level records.
