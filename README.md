# Notchcard

Notchcard is a Jira Cloud issue panel for teams that include a fixed number of revision rounds in a creative brief. It shows what changed between brief versions, why an edit counted toward a round and which decisions still need review.

**Only edits saved through the Notchcard panel enter the brief history.** Editing Jira fields or posting a comment does not update the brief.

## Judge installation and walkthrough

1. Open the external **Sharing** link supplied with the Devpost submission. Have a site administrator select the Jira Cloud test site, review the permissions and install Notchcard.
2. Create a clean, disposable Jira issue that you can edit. Use its actual issue key throughout the demo. The app can write real comments to that issue.
3. Choose one starting point:
   - **Manual kickoff:** Open **Notchcard Revision Tracker** on the issue. Enter a fictional brief and select **Lock Rubric & Start Kickoff**. Change a deliverable, for example from one static image to two videos, then select **Save & Classify Change-Set**.
   - **Seeded demo:** A project administrator with edit access can open **Apps → Notchcard Console**, enter the disposable issue key and select **Seed Demo**. Open the issue panel to inspect the sample versions, round history and pending review. Seed and reset are for project administrators only. Reset can remove demo records and associated Notchcard comments, so use a test issue.
4. Compare the version diff with the round count in **Notchcard Rounds**. For a pending review, the issue assignee or a project administrator must also have edit permission to choose **Accept as cosmetic** or **Confirm material**. Check the issue comments for the decision.
5. In **Notchcard Console → Break the Stamp**, try the sequence of small edits. This is a classifier replay only. It compares individual steps with cumulative changes, not the full Jira save, comment or round workflow.

## How a round is counted

Kickoff saves version 1 and locks a snapshot of the default rubric. That snapshot records the rules the app uses, not bilateral approval by a client and agency. The brief covers objective, audience, deliverables, format specifications, mandatory copy and deadline.

Notchcard applies rules first and can use Forge LLM for undecided edits. It can also compare the brief with the kickoff or last counted round to catch changes that accumulate over several saves.

| Verdict | Effect on the brief |
| --- | --- |
| `COSMETIC` | Records the edit without using a round. |
| `MATERIAL` | Uses one included round if available. If none remain, the panel reports that the allowance is exhausted. |
| `NEEDS_HUMAN_REVIEW` | Leaves the round count unchanged pending a human decision. |

The app attempts Jira comments only for material changes, review requests and human decisions. An automatic cosmetic verdict stays in the panel history. For details about stored text, AI processing and retention, see the [privacy notice](PRIVACY.md).

The **Notchcard Agent** in Rovo can explain a recorded round or look up brief history. Given an asset timestamp, it can identify the version active at that time. A timestamp does not prove which brief the creator used.

## Evaluation and local checks

The historical rules-plus-LLM runs matched **42/60** expected labels. Of ten mismatches involving review, six escalated to review and four bypassed an expected review. Five of six prompt-injection examples matched exactly. These are historical classifier results, not a security assessment. See the [frozen results and case IDs](docs/EVALUATION.md).

With Node.js 22.15+ and project dependencies available, run the local checks from the repository root:

```sh
npm test
```

The local checks do not reproduce the frozen model runs. The judge walkthrough uses the installed app and requires no production webtrigger.

## Operational boundaries

- Opening the app runs idempotent Forge SQL migrations for that installation. Existing briefs default to non-demo. Duplicate legacy business keys block migration rather than silently dropping history. An administrator must reconcile ambiguous legacy records before retrying. Deploying code alone does not prove that a particular installation has migrated.
- Each edit uses the displayed revision token and a request ID. A conditional write reserves the brief and records a recovery plan. A reader can complete an interrupted write using the same row IDs before exposing the new state. This is application-level recovery, not a multi-statement SQL transaction. A conflicting editor must refresh.
- An unresolved review blocks another edit. Materiality wins for a mixed edit; the individual field classifications are retained. Human decisions are separate from the classifier record. With no rounds left, a material save or confirmation is rejected, not silently recorded as paid. Agree on further scope separately.
- Jira delivery is a separate side effect. Unconfirmed comments are flagged in the panel, not blindly retried. Check Jira before manual follow-up. Demo reset uses only recorded comment IDs; comments without a confirmed ID may need manual cleanup. Never use a demo card for client work.
- The evaluator uses local fixtures only. The production manifest contains no evaluation webtrigger. The relational test adapter is not a substitute for a clean-site Forge test.

## Earlier version examples

The [demo video](https://youtu.be/FT4Y3r_36QY) and screenshots below illustrate an older version. Labels and layouts may differ. Use your own disposable issue, not the issue shown.

![Older version: pending review above the brief editor](docs/screenshots/issue-panel-review.png)

![Older version: round history and version diffs](docs/screenshots/notch-history.png)

![Older version: Jira sidebar showing a pending review](docs/screenshots/sidebar-lozenge.png)

![Older version: five-step classifier replay in the console](docs/screenshots/break-the-stamp-salami.png)

![Older version: Rovo explaining a recorded round](docs/screenshots/rovo-agent.png)

## License

[MIT](LICENSE)