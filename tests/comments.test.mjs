import test from 'node:test';
import assert from 'node:assert/strict';
import { postNotchcardComment, deleteNotchcardComments } from '../src/jira/commentNotifier.js';

const params = { issueKey: 'NC-7', verdict: 'MATERIAL', roundBurned: 1, includedRounds: 2,
  burnedRounds: 1, fromVersion: 1, toVersion: 2, rubricVersion: 1, dedupeKey: 'event-1' };
function app(...responses) {
  const calls = [];
  return { calls, asApp: () => ({ requestJira: async (path, options) => {
    calls.push([path.value, options.method, options.body]);
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  } }) };
}

test('posts ADF as app without reading or matching comment tags', async () => {
  const client = app({ ok: true, json: async () => ({ id: '123' }) });
  assert.deepEqual(await postNotchcardComment(params, client), { posted: true, deduped: false, commentId: '123' });
  assert.equal(client.calls.length, 1);
  const [[path, method, body]] = client.calls;
  assert.equal(path, '/rest/api/3/issue/NC-7/comment');
  assert.equal(method, 'POST');
  assert.equal(JSON.parse(body).body.type, 'doc');
  assert.match(body, /Revision Round R1 Burned/);
});
test('post errors never disclose Jira payloads or exception details', async () => {
  for (const response of [new Error('private'), { ok: false, json: async () => ({ id: '123' }) },
    { ok: true, json: async () => ({ id: 'private' }) }]) {
    assert.deepEqual(await postNotchcardComment(params, app(response)), { posted: false, error: 'Could not post Jira comment.' });
  }
});

test('cleanup deletes only unique recorded numeric IDs and tolerates 404', async () => {
  const client = app({ ok: true, status: 204 }, { ok: false, status: 404 });
  assert.deepEqual(await deleteNotchcardComments('NC-7', ['123', 123, 'bad', '../', null, {}, [456], 456], client), { deletedCount: 1 });
  assert.deepEqual(client.calls, [
    ['/rest/api/3/issue/NC-7/comment/123', 'DELETE', undefined],
    ['/rest/api/3/issue/NC-7/comment/456', 'DELETE', undefined],
  ]);
});

test('cleanup never scans when IDs are absent', async () => {
  const client = app();
  assert.deepEqual(await deleteNotchcardComments('NC-7', undefined, client), { deletedCount: 0 });
  assert.deepEqual(client.calls, []);
});

test('cleanup continues after failures and returns a safe partial count', async () => {
  const client = app(new Error('private'), { ok: false, status: 403 }, { ok: true });
  assert.deepEqual(await deleteNotchcardComments('NC-7', [1, 2, 3], client), {
    deletedCount: 1, error: 'Could not delete some Jira comments.',
  });
});
