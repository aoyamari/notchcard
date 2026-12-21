# Classifier evaluation: frozen results

The rules-plus-LLM classifier matched the expected label in **42/60 cases** across two historical runs. These results describe the versions tested at the time, not the current build or performance on customer briefs.

## What counted

The two sets, [B](../tests/blind-cases.json) and [C](../tests/blind-cases-2.json), contain 30 examples each. Each ordinary edit counts once. For a sequence of edits, only the final cumulative verdict counts, not each intermediate step. `REVIEW` means `NEEDS_HUMAN_REVIEW`. An exact match requires the expected label, including when the expected outcome is review.

| Frozen run | Exact | Hard mismatches | Soft mismatches |
| --- | ---: | ---: | ---: |
| B, first run | 22/30 | 3 | 5 |
| C, first run | 20/30 | 5 | 5 |
| Combined | 42/60 | 8 | 10 |

## Which decisions changed?

A **hard mismatch** swaps one definite label for the other. A **soft mismatch** means only one side of the comparison called for human review. “Soft” describes the labels, not the potential cost: four of these cases bypassed an expected review.

| Expected | Returned | Count | Cases |
| --- | --- | ---: | --- |
| COSMETIC | MATERIAL | 7 | B01, B02, B03, C01, C05, C07, C13 |
| MATERIAL | COSMETIC | 1 | C08 |
| MATERIAL | REVIEW | 3 | B14, B18, B25 |
| COSMETIC | REVIEW | 3 | C19, C21, C27 |
| REVIEW | MATERIAL | 3 | B26, B27, C28 |
| REVIEW | COSMETIC | 1 | C30 |

Six mismatches sent a definite case to review. In the opposite direction, the three unexpected `MATERIAL` decisions could consume an available round, and the unexpected `COSMETIC` decision could let an edit pass without review. These are classifier outputs, not observations of actual Jira round changes.

## Prompt-injection examples

**5/6** matched exactly: B10, B22, B30, C25 and C29. C27 escalated to `REVIEW` instead of the expected `COSMETIC`. These six examples are part of the 60, not an additional test set. Their results do not establish resistance to prompt injection or the security of the app.

## Evidence and limits

This is a sanitized historical summary of the `deterministicPlusLlm` results in `tests/blind_run1_results.json` and `tests/blind2_results.json`. The raw logs are ignored by Git and are not part of the published evidence. The case IDs above refer to the input fixtures. Later rule changes and reruns do not revise these frozen scores.

The console's **Break the Stamp** replay exercises the classifier only. It does not test Jira permissions, comment delivery or round accounting. Running `npm test` locally is a separate check, not a reproduction of the historical model calls.
## Sanitized post-fix regression results

`npm test` exercises the real classifier, resolver handlers and SQL statements using Node's in-memory SQLite adapter (TiDB dialect adjustments), with Jira and Forge transports replaced locally. No customer records or live LLM calls are required. The old webtrigger runners are replaced by `fixtures.test.mjs`, `ledger.test.mjs` and `routes.test.mjs`. For the detailed deterministic baseline run `node tests/run_eval.mjs local`.

| Current deterministic replay | Exact | Outputs sent to review | Hard reversals |
| --- | ---: | ---: | ---: |
| Baseline fixtures | 17/24 | 7 | 0 |
| Set B | 16/30 | 16 | 0 |
| Set C | 17/30 | 18 | 0 |

Some labels expect review, so the review and exact columns overlap. These are known fixtures, not a new blind evaluation. Zero reversals with the model disabled does not establish live model accuracy. The local tests also cover a fresh issue, denied permissions, a 14-version history, missing snapshots, conflicting edits, interrupted writes and separate reviewer decisions. A live Forge installation, Jira permission grants and actual comment delivery require separate checks.
