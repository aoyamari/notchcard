import api, { route } from '@forge/api';

const APP_ID = '0bc26c5b-5262-4a50-8c98-d9bf7f34ac11';
const CONTEXT_MODULE_KEY = 'notchcard-issue-context';
export const LEGACY_STATUS_PROP_KEY = `com.atlassian.jira.issue:${APP_ID}:${CONTEXT_MODULE_KEY}:status`;

/**
 * Inspects Jira issue properties (keys list + specific property value) for diagnostics.
 */
export async function inspectIssueProperties(issueKey, propertyKey = LEGACY_STATUS_PROP_KEY) {
  const listRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/properties`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  const listData = listRes.ok ? await listRes.json() : { error: `HTTP ${listRes.status}` };

  const getRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  const propData = getRes.ok ? await getRes.json() : { error: `HTTP ${getRes.status}` };

  return {
    issueKey,
    propertyKeys: (listData.keys || []).map((k) => k.key),
    queriedKey: propertyKey,
    queriedStatus: getRes.status,
    queriedValue: propData,
  };
}

/**
 * Note: Forge CLI 16.1.0 manifest-schema.json has no dynamicProperties on jira:issueContext,
 * and Connect-style issue property overrides did not update the collapsed lozenge in Jira UI.
 * Sidebar status uses a neutral static lozenge ("Rounds").
 */
export async function syncIssueGlanceStatus(_issueKey, _state) {
  return {
    ok: true,
    skipped: true,
    reason: 'Static neutral lozenge ("Rounds") used; Forge jira:issueContext dynamic status unsupported.',
  };
}
