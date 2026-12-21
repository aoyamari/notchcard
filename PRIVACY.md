# Notchcard privacy notice

## What the app processes

Notchcard tracks brief edits saved through its Jira issue panel. It does not use ordinary Jira field edits or comments as brief revisions. The app uses Jira issue and user information to identify the issue, check access and attribute changes or review decisions.

Notchcard uses Forge SQL for records associated with the app installation. These can include:

- Issue identifiers, brief text and version history, including previous and replacement field values.
- The kickoff rubric snapshot, verdicts and reasons, revision rounds, timestamps and account identifiers for authors or reviewers.
- Classification cache entries and daily usage counters for model calls and custom examples.

## AI and hosting

The app runs on Atlassian Forge. Its manifest does not declare external fetch destinations or a developer-hosted remote. When rules leave an edit undecided, the classifier can send field text and relevant comparison context to Forge LLM (`@forge/llm`). Console examples and custom inputs can also use the model. Rovo actions can return brief history and round information to the agent in response to a question.

Use fictional text for demos. Avoid including sensitive information in briefs, custom examples or agent questions.

## Jira comments

Notchcard can post issue comments for `MATERIAL` changes, requests for human review and human decisions, including a decision to accept an edit as cosmetic. An automatic `COSMETIC` verdict does not trigger a comment. Comments may include excerpts of old and new text, a reason, version numbers and remaining rounds. People with access to the comments in Jira may see these details.

## Retention and recovery

Uninstalling the app does not immediately erase Forge-hosted storage. Atlassian provides a **28-day recovery window after uninstall**. If you need the data back, contact the app developer promptly. With customer consent, the developer must submit a recovery request to Atlassian **within 21 days of uninstall**. Reinstalling the app does not automatically restore the previous data.

Jira stores issue comments separately. The Forge recovery window does not apply to them. Comments can remain after uninstall and are subject to Jira permissions and retention settings. Ask a Jira administrator about removing them.

## Contact

For privacy or recovery inquiries, contact the developer through the [project issue tracker](https://github.com/aoyamari/notchcard/issues). Keep private details out of public issues and ask for a private follow-up if needed.
