import api, { route } from '@forge/api';

async function get(user, path) {
  const response = await user.requestJira(path, { method: 'GET' });
  if (!response.ok) throw new Error('Access denied.');
  return response.json();
}

function requireAccount(context) {
  const accountId = context?.accountId;
  if (typeof accountId !== 'string' || !accountId.trim()) throw new Error('Access denied.');
  return accountId;
}

export async function authorize(context, issueKey, mode = 'read', client = api) {
  const accountId = requireAccount(context);
  const contextKey = context.extension?.issue?.key;
  if (typeof issueKey !== 'string' || !issueKey.trim() ||
      (contextKey !== undefined && contextKey !== issueKey) ||
      !['read', 'edit', 'review', 'admin'].includes(mode)) {
    throw new Error('Access denied.');
  }

  try {
    const user = client.asUser();
    const issue = await get(user, route`/rest/api/3/issue/${issueKey}?fields=assignee`);
    if (issue.key !== issueKey) throw new Error('Access denied.');

    const requested = ['BROWSE_PROJECTS'];
    if (mode !== 'read') requested.push('EDIT_ISSUES');
    if (mode === 'admin' || mode === 'review') requested.push('ADMINISTER_PROJECTS');
    const { permissions } = await get(user,
      route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${requested.join(',')}`);
    const has = name => permissions[name]?.havePermission === true;
    const needsAdmin = mode === 'admin' || (mode === 'review' && issue.fields?.assignee?.accountId !== accountId);
    if (has('BROWSE_PROJECTS') && (mode === 'read' || has('EDIT_ISSUES')) &&
        (!needsAdmin || has('ADMINISTER_PROJECTS'))) {
      return { issueKey: issue.key, accountId };
    }
  } catch {
    // Never forward Jira response details or transport errors to callers.
  }
  throw new Error('Access denied.');
}
export async function authorizeSite(context, client = api) {
  const accountId = requireAccount(context);
  try {
    const { values } = await get(client.asUser(), route`/rest/api/3/project/search?maxResults=1&action=browse`);
    if (Array.isArray(values) && values[0]?.id) return { accountId };
  } catch {
    // Treat an unavailable project search as a denial.
  }
  throw new Error('Access denied.');
}
