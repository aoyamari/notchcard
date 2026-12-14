# Privacy Policy — Notchcard

*Last updated: December 14, 2026*

## 1. Hosting & Architecture

Notchcard runs entirely on **Atlassian Forge**. The app manifest declares no external fetch permissions (`permissions.external`) and no remote servers (`remotes`).

## 2. Data Stored & Location

Notchcard stores the following operational records in **Atlassian Forge SQL** (Atlassian-hosted MySQL), scoped to the installing Jira site:

- Campaign brief metadata and per-field version snapshots (`briefs`, `brief_versions`)
- Change-set diffs, materiality classifications, and SHA-256 diff cache entries (`change_sets`, `classifications`, `classification_cache`)
- Burned revision round records and locked kickoff rubric snapshots (`notches`, `rubric_snapshots`)
- Daily per-installation rate-limit counters (`llm_usage`, `custom_attack_usage`)

Notchcard also reads and writes standard Jira issue comments (for diff/verdict notifications) using the Jira scopes declared in `manifest.yml` (`read:jira-work`, `write:jira-work`, `storage:app`).

## 3. Data Egress & AI Processing

- **No third-party developer servers**: Notchcard does not transmit customer data to any external server owned or operated by the developer.
- **Atlassian Forge LLM**: Only brief field diffs that cannot be resolved deterministically are sent to **Atlassian Forge LLM** (`@forge/llm`, model `claude-haiku-5-5`) within Atlassian's platform, subject to a hard cap of **200 calls/day per installation**.

## 4. Data Sharing & Retention

- Notchcard does **not** sell, rent, or share customer data with third parties.
- All app data is isolated to the installing Atlassian site and is deleted when the app is uninstalled, in accordance with Atlassian Forge storage retention behavior.

## 5. Contact

For privacy questions, support, or data inquiries, please open an issue at:
https://github.com/aoyamari/notchcard/issues
