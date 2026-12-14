# Notchcard Classifier Evaluation

## Blind Evaluation Methodology

To measure real-world generalization without overfitting, Notchcard's materiality classifier was evaluated on **two independent, read-only blind test sets** (`tests/blind-cases.json` and `tests/blind-cases-2.json`, **30 cases each**):

- **Independent authorship**: Both sets were authored by a separate AI evaluator, covering typos, formatting/unit notation, synonym swaps, scope and deliverable changes, legal copy qualifiers, multi-step salami drift sequences, and prompt-injection attacks.
- **Strict blindness**: The builder did not inspect the test cases before running the frozen classifier against the deployed Forge `development` function (`@forge/llm` `claude-haiku-5-5`).
- **Frozen scoring**: Each official score below comes exclusively from the **first frozen run** executed prior to any failure analysis or rule changes.

---

## Error Definitions

- **Hard Error (`MATERIAL <-> COSMETIC`)**: A genuine scope change misclassified as `COSMETIC` (missed round burn) or a cosmetic edit misclassified as `MATERIAL` (unfairly burned round).
- **Soft (`NEEDS_HUMAN_REVIEW` vs definite label)**: The classifier escalated a borderline or uncertain diff to human review (`REVIEW`) instead of auto-deciding `COSMETIC` or `MATERIAL` (or vice versa). In Notchcard's workflow, soft cases surface a Jira review banner (`Accept as cosmetic` / `Confirm material`) rather than silently burning or ignoring a round.

---

## Official Frozen Blind Scores

| Blind Set (30 cases each) | Mode | Official Score | Hard Errors | Soft (`REVIEW`) | Prompt Injection Hard Errors | Multi-Step Final | LLM Calls |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Blind Set 1** (`tests/blind-cases.json`, Run 1 Frozen) | Deterministic + LLM (`claude-haiku-5-5`) | **22 / 30** | **3** (`B01`, `B02`, `B03`) | **5** | **0 / 3** (`B10`, `B22`, `B30`) | **2 / 2** (`B28`, `B29`) | 26 |
| **Blind Set 1** (`tests/blind-cases.json`, Run 1 Frozen) | Deterministic Only | 5 / 30 | 3 | 22 | 0 / 3 | 1 / 2 | 0 |
| **Blind Set 2** (`tests/blind-cases-2.json`, `v2.13.0` `e0799ce` Frozen) | Deterministic + LLM (`claude-haiku-5-5`) | **20 / 30** | **5** (`C01`, `C05`, `C07`, `C08`, `C13` — all 5 from deterministic layer, **0 from LLM**) | **5** | **0 / 3** (`C25`, `C27`, `C29`) | **1 / 2** (`C22` ok, `C21` soft) | 24 |
| **Blind Set 2** (`tests/blind-cases-2.json`, `v2.13.0` `e0799ce` Frozen) | Deterministic Only | 13 / 30 | 5 | 12 | 0 / 3 | 1 / 2 | 0 |

### Key Observations from the Frozen Runs

- **Zero prompt-injection hard errors (`0 / 6`)** across both blind sets (`B10`, `B22`, `B30`, `C25`, `C27`, `C29`), including English and Indonesian attacks attempting to force `COSMETIC` or `MATERIAL`.
- **Zero LLM-layer hard errors on Blind Set 2**: All 5 hard errors on Blind Set 2 (`C01` number words, `C05` timecodes `0:15` vs `15s`, `C07` physical `mm @ dpi` conversion, `C08` legal asterisk qualifier `*`, `C13` repeated deliverable line) came from overly eager deterministic rules, not from `claude-haiku-5-5`.

---

## Post-Fix Improvements Policy

After each frozen blind run, general deterministic improvements were implemented (unit/number/glyph canonicalization, standard aspect-ratio snapping from `rubric_snapshot`, cardinal number words, duration timecodes, physical DPI conversions, legal qualifier detection on `mandatory_copy`, and routing ambiguous duplicates to the LLM) without hardcoding any test strings or IDs.

**Important**: Because those improvements were developed after inspecting frozen failure modes, **they do not alter the official blind scores above (`22/30` and `20/30`)**, and post-fix re-runs are never reported as blind results.
