import test from 'node:test';
import assert from 'node:assert/strict';
import { authorize, authorizeSite } from '../src/jira/access.js';

const context = { accountId: 'u', extension: { issue: { key: 'NC-7' } } };
const ok = data => ({ ok: true, json: async () => data });
function jira(...responses) {
  const calls = [];
  return { calls, asUser: () => ({ requestJira: async (path, options) => {
    calls.push([path.value, options.method]);
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  } }) };
}
const issue = (accountId, key = 'NC-7') => ok({ key, fields: { assignee: { accountId } } });
const grants = (...names) => ok({ permissions: Object.fromEntries(names.map(name => [name, { havePermission: true }])) });
const browse = 'BROWSE_PROJECTS', edit = 'EDIT_ISSUES', admin = 'ADMINISTER_PROJECTS';

test('read checks canonical issue and scoped browse as user', async () => {
  const client = jira(issue(), grants(browse));
  assert.deepEqual(await authorize(context, 'NC-7', undefined, client), { issueKey: 'NC-7', accountId: 'u' });
  assert.deepEqual(client.calls, [
    ['/rest/api/3/issue/NC-7?fields=assignee', 'GET'],
    ['/rest/api/3/mypermissions?issueKey=NC-7&permissions=BROWSE_PROJECTS', 'GET'],
  ]);
});
const denied = { name: 'Error', message: 'Access denied.' };
test('invalid identity, context mismatch and unknown mode fail before Jira', async () => {
  const client = jira();
  for (const [ctx, key, mode] of [[{}, 'NC-7'], [{ accountId: ' ' }, 'NC-7'], [context, 'NC-8'], [context, 'NC-7', 'other']]) {
    await assert.rejects(authorize(ctx, key, mode, client), denied);
  }
  assert.equal(client.calls.length, 0);
});

test('rejects redirects, missing grants and Jira failures safely', async () => {
  for (const client of [jira(issue('u', 'NC-8'), grants(browse)), jira(issue(), grants()),
    jira({ ok: false }), jira(issue(), new Error('private')), jira(issue(), ok({}))]) {
    await assert.rejects(authorize(context, 'NC-7', 'read', client), denied);
  }
});

for (const [mode, owner, allowed, expected] of [
  ['edit', false, [browse], false], ['edit', false, [browse, edit], true],
  ['review', true, [browse, edit], true], ['review', false, [browse, edit], false],
  ['review', false, [browse, edit, admin], true], ['review', true, [browse, admin], false],
  ['admin', true, [browse, edit], false], ['admin', false, [browse, admin], false],
  ['admin', false, [browse, edit, admin], true], ['admin', false, [edit, admin], false],
]) {
  test(`${mode} owner=${owner} grants=${allowed} -> ${expected}`, async () => {
    const client = jira(issue(owner ? 'u' : 'other'), grants(...allowed));
    const result = authorize({ accountId: 'u' }, 'NC-7', mode, client);
    if (expected) assert.deepEqual(await result, { accountId: 'u', issueKey: 'NC-7' });
    else await assert.rejects(result, denied);
    const url = new URL(client.calls[1][0], 'https://example.invalid');
    assert.equal(url.searchParams.get('issueKey'), 'NC-7');
    assert.equal(url.searchParams.get('permissions'), (mode === 'edit' ? [browse, edit] : [browse, edit, admin]).join(','));
  });
}
test('sandbox requires a signed-in user with a browsable Jira project', async () => {
  const client = jira(ok({ values: [{ id: '1' }] }));
  await assert.rejects(authorizeSite({}, client), denied);
  assert.deepEqual(await authorizeSite(context, client), { accountId: 'u' });
  assert.deepEqual(client.calls, [['/rest/api/3/project/search?maxResults=1&action=browse', 'GET']]);
  for (const response of [ok({ values: [] }), ok({}), { ok: false }, new Error('private')]) {
    await assert.rejects(authorizeSite(context, jira(response)), denied);
  }
});
