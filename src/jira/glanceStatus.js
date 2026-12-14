import api, { route } from '@forge/api';

const APP_ID = '0bc26c5b-5262-4a50-8c98-d9bf7f34ac11';
const CONTEXT_MODULE_KEY = 'notchcard-issue-context';

export function buildGlancePayload(state) {
  if (!state || !state.brief) {
    return {
      type: 'lozenge',
      value: { label: 'Setup', type: 'default' },
    };
  }
  if (state.pendingHumanReview) {
    return {
      type: 'lozenge',
      value: { label: 'REVIEW', type: 'moved' },
    };
  }
  const included = Number(state.brief.included_rounds || 3);
  const burned = Number(state.brief.burned_rounds || 0);
  const remaining = Math.max(0, included - burned);
  return {
    type: 'lozenge',
    value: {
      label: `${remaining}/${included} left`,
      type: remaining === 0 ? 'removed' : 'success',
    },
  };
}

/**
 * Syncs the collapsed jira:issueContext sidebar lozenge status via Jira Set Issue Property API.
 * Format: com.atlassian.jira.issue:<appId>:<moduleKey>:status
 */
export async function syncIssueGlanceStatus(issueKey, state) {
  if (!issueKey) return { ok: false, skipped: true };
  const payload = buildGlancePayload(state);
  const propKey = `com.atlassian.jira.issue:${APP_ID}:${CONTEXT_MODULE_KEY}:status`;

  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/properties/${propKey}`, {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

  return {
    ok: res.ok,
    status: res.status,
    propertyKey: propKey,
    payload,
  };
}
