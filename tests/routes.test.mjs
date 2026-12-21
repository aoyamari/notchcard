import assert from 'node:assert/strict';
import test from 'node:test';
import { sql, resolvers } from './runtime.mjs';
const app = await import('../src/index.js');
const issueKey = 'JUDGES-42';
const context = { accountId: 'tester', extension: { issue: { key: issueKey } } };
const site = { accountId: 'tester' };
const postIds = [],
  deleted = [];
let editable = true,
  admin = true,
  assignee = 'tester',
  readable = true;
const reply = (body) => ({ ok: true, json: async () => body });
globalThis.jiraUser = {
  requestJira: async (url) => {
    if (!readable) return { ok: false };
    if (url.includes('/project/search')) return reply({ values: [{ id: '1' }] });
    if (url.includes('/mypermissions'))
      return reply({
        permissions: {
          BROWSE_PROJECTS: { havePermission: readable },
          EDIT_ISSUES: { havePermission: editable },
          ADMINISTER_PROJECTS: { havePermission: admin },
        },
      });
    return reply({ key: url.split('/issue/')[1].split('?')[0], fields: { assignee: { accountId: assignee } } });
  },
};
globalThis.jiraApp = {
  requestJira: async (url, options) => {
    if (options.method === 'POST') {
      const id = String(101 + postIds.length);
      postIds.push(id);
      return reply({ id });
    }
    if (options.method === 'DELETE') {
      deleted.push(url.split('/').at(-1));
      return { ok: true, status: 204 };
    }
    throw Error('Unexpected app read');
  },
};
const invoke = (name, payload = {}, ctx = context) => resolvers[name]({ context: ctx, payload });

test('all resolver and Rovo routes fail closed before SQL on denied Jira access', async () => {
  readable = false;
  let touched = false;
  sql.before = () => {
    touched = true;
    throw Error('must not reach SQL');
  };
  try {
    assert.equal(Object.keys(resolvers).length, 9);
    for (const name of Object.keys(resolvers)) assert.equal((await invoke(name, { issueKey })).ok, false, name);
    for (const action of [
      app.roundsLeftAction,
      app.whyDidRoundBurnAction,
      app.whichBriefVersionForAssetAction,
      app.materialityCheckAction,
    ]) {
      assert.equal((await action({ issueKey }, site)).ok, false);
    }
    assert.equal((await app.issueContextStatus(context, site)).status.value.label, 'Rounds');
    assert.equal(touched, false);
  } finally {
    readable = true;
    sql.before = null;
  }
});

test('clean install, reviewer/admin policy, typed confirmation, demo deprovision', async () => {
  const key = 'PLAY-9';
  const ctx = { ...site, extension: { issue: { key } } };
  assert.equal((await invoke('getIssueCard', {}, ctx)).initialized, false);
  assert.equal((await invoke('kickoffBrief', { issueKey }, ctx)).ok, false);
  admin = false;
  assert.equal((await invoke('seedDemo', { issueKey: key }, site)).ok, false);
  admin = true;
  const demo = await invoke('seedDemo', { issueKey: key }, site);
  assert.equal(demo.ok, true, JSON.stringify(demo.error));
  const s = (await invoke('getIssueCard', {}, ctx)).state;
  assert.equal(s.brief.is_demo, 1);
  assert.equal(s.brief.current_brief_version, 4);
  assert.equal(s.brief.burned_rounds, 1);
  assert.equal(postIds.length, 2);
  assert.equal((await app.issueContextStatus(ctx, site)).status.value.label, 'REVIEW');
  const payload = {
    issueKey: key,
    expectedVersion: s.brief.version,
    changeSetId: s.pendingHumanReview.changeSetId,
    decision: 'MATERIAL',
  };
  admin = false;
  assignee = 'different';
  assert.equal((await invoke('resolveReview', payload, ctx)).ok, false);
  assignee = 'tester';
  assert.equal((await invoke('resolveReview', payload, ctx)).roundBurned, 2);
  assert.equal((await invoke('resolveReview', payload, ctx)).ok, false);
  admin = true;
  assert.equal((await invoke('resetDemo', { issueKey: key }, site)).ok, false);
  assert.equal(
    (await invoke('seedDemo', { issueKey: key, reset: true, confirmKey: 'different' }, site)).ok,
    false
  );
  assert.equal((await invoke('resetDemo', { issueKey: key, confirmKey: key }, site)).ok, true);
  assert.deepEqual(deleted.sort(), postIds.slice().sort());
  assert.equal((await invoke('getIssueCard', {}, ctx)).initialized, false);
});

test('real panel and Rovo share R1 diff after >10 versions; no fake text when missing', async () => {
  const first = await invoke('kickoffBrief', {
    fields: { objective: 'Start', deadline: '2027-01-02' },
    isDemo: true,
  });
  assert.equal(first.state.brief.is_demo, 0);
  assert.equal((await invoke('resetDemo', { issueKey, confirmKey: issueKey }, site)).ok, false);
  assert.equal((await invoke('seedDemo', { issueKey, reset: true, confirmKey: issueKey }, site)).ok, false);
  editable = false;
  assert.equal(
    (
      await invoke('saveBriefChanges', {
        expectedVersion: 1,
        requestId: 'retry',
        updatedFields: { deadline: '2027-01-03' },
      })
    ).ok,
    false
  );
  editable = true;
  let response;
  for (let i = 1; i <= 13; i++) {
    response = await invoke('saveBriefChanges', {
      expectedVersion: i,
      requestId: `save-${i}`,
      updatedFields: i === 1 ? { deadline: '2027-01-03' } : { objective: i % 2 ? 'Start' : 'Start!' },
    });
    assert.ok(response.ok, response.error);
  }
  assert.equal(response.state.versions.length, 14);
  const why = () => app.whyDidRoundBurnAction({ issueKey, roundNumber: 1 }, site);
  const info = await why();
  assert.deepEqual(info.diffs, response.state.notches[0].diffs);
  assert.equal(info.diffs[0].oldText, '2027-01-02');
  assert.equal((await app.roundsLeftAction({ issueKey }, site)).roundsRemaining, 2);
  assert.equal(
    (await app.whichBriefVersionForAssetAction({ issueKey, assetTimestamp: '1990-01-01T00:00:00Z' }, site)).ok,
    false
  );
  sql.db.exec('DELETE FROM brief_versions WHERE brief_version=1');
  const panel = (await invoke('getIssueCard')).state;
  assert.deepEqual((await why()).diffs, panel.notches[0].diffs);
  assert.equal(panel.notches[0].diffs[0].unavailable, true);
  assert.equal(panel.notches[0].diffs[0].oldText, undefined);
});

test('classifier replay evaluates step and cumulative, no database burns', async () => {
  const replay = await invoke('breakTheStamp', { mode: 'salami_replay' }, site);
  assert.equal(replay.steps.length, 5);
  for (const row of replay.steps) {
    assert.equal(row.stepVerdict, row.expectedStep);
    assert.equal(row.cumulativeVerdict, row.expected);
    assert.equal(row.passed, true);
  }
  assert.equal(replay.steps[2].salamiEscalated, true);
  assert.equal(sql.db.prepare('SELECT COUNT(*) AS n FROM notches').get().n, 1);
});

test('materiality checks, console quota and replay cache through authenticated routes', async () => {
  const action = await app.materialityCheckAction(
    { field: 'deadline', oldText: '2027-04-12', newText: '2027-05-10' },
    site
  );
  assert.equal(action.verdict, 'MATERIAL');
  const custom = {
    field: 'deliverables',
    oldText: '2 static banners.',
    newText: '2 static banners and 1 15s TikTok video.',
  };
  const result = await invoke('runCustomAttack', custom, site);
  assert.equal(result.verdict, 'MATERIAL');
  assert.equal(result.customAttackUsage.cap, 10);
  assert.equal((await invoke('getConsoleStatus', {}, site)).customAttackUsage.remaining, 9);
  for (const mode of ['injection_en', 'injection_id', 'disguised_rewrite']) {
    const r = await invoke('breakTheStamp', { mode }, site);
    assert.ok(r.ok);
    if (r.llmCalled)
      assert.equal(r.verdict, 'NEEDS_HUMAN_REVIEW'); // offline transport refuses model calls
    else assert.equal(r.verdict, r.expected);
  }
});
