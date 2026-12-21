import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MIGRATIONS, runMigrations } from '../src/db/schema.js';
import { localSql } from './localSql.mjs';

test('production has no evaluator or webtrigger', () => {
  assert.doesNotMatch(readFileSync('manifest.yml', 'utf8'), /webtrigger:|evalHandler/);
  assert.doesNotMatch(readFileSync('src/index.js', 'utf8'), /evalHandler/);
});

test('upgrade existing tables twice: default non-demo and enforce business keys', async () => {
  const sql = localSql();
  for (const migration of MIGRATIONS.slice(0, 9)) await sql.executeDDL(migration.sql);
  sql.db.exec(
    `INSERT INTO briefs(id,issue_key,campaign_name,agency_name,rubric_snapshot_id) VALUES ('b','J-1','c','a','r')`
  );
  await runMigrations(sql);
  await runMigrations(sql);
  assert.equal(sql.db.prepare('SELECT is_demo FROM briefs').get().is_demo, 0);
  for (const [table, fields, values] of [
    ['brief_versions', 'brief_version', '1'],
    ['notches', 'round_number,change_set_id,baseline_version,new_version,reason', "1,'cs',1,2,'material'"],
  ]) {
    const insert = sql.db.prepare(`INSERT INTO ${table} (id,brief_id,${fields}) VALUES (?,'b',${values})`);
    insert.run('a');
    assert.throws(() => insert.run('b'), /UNIQUE/);
  }
});

import './runtime.mjs';
const { createBriefWithKickoff, submitBriefChangeSet, resolveHumanReview, resetBriefDemo, getBriefState } =
  await import('../src/db/briefStore.js');
const issueKey = 'TEAM-7';
const kickoff = {
  issueKey,
  authoredBy: 'editor',
  fields: { objective: 'Hello', deadline: '2027-01-01', format_specs: '1080x1080px PNG' },
};
const shift = { format_specs: '1080x1120px PNG' };
const move = { deadline: '2027-01-02' };
async function fixture(extra = {}) {
  const sql = localSql();
  await runMigrations(sql);
  const start = await createBriefWithKickoff(sql, { ...kickoff, ...extra });
  assert.equal(start.created, true);
  const state = () => getBriefState(sql, issueKey);
  const save = (expectedVersion, updatedFields, requestId = `request-${expectedVersion}`, options = {}) =>
    submitBriefChangeSet(sql, {
      issueKey,
      authoredBy: 'editor',
      expectedVersion,
      updatedFields,
      requestId,
      ...options,
    });
  const review = (expectedVersion, changeSetId, decision, options = {}) =>
    resolveHumanReview(sql, {
      issueKey,
      expectedVersion,
      changeSetId,
      decision,
      resolvedBy: 'reviewer',
      ...options,
    });
  return { sql, state, save, review };
}

test('fresh kickoff, one winner for two concurrent edits; stale version fails', async () => {
  const { state, save } = await fixture();
  const results = await Promise.all([
    save(1, move, 'request-A'),
    save(1, { deadline: '2027-01-03' }, 'request-B'),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1);
  assert.equal(results.find((r) => !r.ok).code, 'CONFLICT');
  const s = await state();
  assert.equal(s.versions.length, 2);
  assert.equal(s.notches.length, 1);
  assert.equal(s.brief.burned_rounds, 1);
  assert.equal((await save(1, move, 'stale-request')).ok, false);
  assert.equal((await save(undefined, move, 'bad-request')).ok, false);
});

test('pending blocks edits, cosmetic final, immutable classifier, reject second decision', async () => {
  const { save, state, review } = await fixture();
  const r = await save(1, shift);
  assert.equal(r.verdict, 'NEEDS_HUMAN_REVIEW');
  assert.equal((await save(2, move)).code, 'PENDING_REVIEW');
  assert.equal((await state()).pendingHumanReview.changeSetId, r.changeSetId);
  assert.equal((await review(2, r.changeSetId, 'COSMETIC')).ok, true);
  assert.equal((await review(3, r.changeSetId, 'MATERIAL')).ok, false);
  const s = await state();
  assert.equal(s.pendingHumanReview, null);
  assert.equal(s.notches.length, 0);
  assert.equal(s.recentClassifications[0].verdict, r.verdict);
  assert.equal(s.recentClassifications[0].reason, r.reason);
  assert.equal(s.decisions[0].resolved_by, 'reviewer');
  assert.ok(s.decisions[0].resolved_at);
  assert.equal(s.decisions[0].decision, 'COSMETIC');
});

test('review concurrent decisions cannot both win and failed lock makes no changes', async () => {
  const { save, state, review, sql } = await fixture();
  const r = await save(1, shift);
  assert.equal((await review(1, r.changeSetId, 'MATERIAL')).ok, false);
  assert.equal((await state()).decisions.length, 0);
  const results = await Promise.all(['MATERIAL', 'COSMETIC'].map((v) => review(2, r.changeSetId, v)));
  assert.equal(results.filter((r) => r.ok).length, 1);
  const s = await state();
  assert.equal(s.decisions.length, 1);
  assert.equal(s.brief.burned_rounds, s.notches.length);
  assert.equal(s.notches.length, Number(s.decisions[0].decision === 'MATERIAL'));
});

test('human MATERIAL records exactly one notch and baseline never regresses', async () => {
  const { save, state, review } = await fixture();
  const r = await save(1, shift);
  const yes = await review(2, r.changeSetId, 'MATERIAL');
  assert.ok(yes.ok && yes.notchBurned && yes.roundBurned === 1);
  assert.equal((await save(3, move)).roundBurned, 2);
  assert.equal((await review(4, r.changeSetId, 'MATERIAL')).ok, false);
  assert.equal((await state()).brief.baseline_brief_version, 3);
});

test('mixed material + review has one final burn and no contradictory pending status', async () => {
  const { save, state, review } = await fixture();
  const r = await save(1, { ...shift, ...move });
  assert.equal(r.roundBurned, 1);
  assert.equal((await state()).pendingHumanReview, null);
  assert.equal((await review(2, r.changeSetId, 'COSMETIC')).ok, false);
});

test('A B A B and exact network retry are different operations', async () => {
  const { save, state } = await fixture();
  const a = { objective: 'Hello' },
    b = { objective: 'Hello!' };
  await save(1, b);
  await save(2, a);
  assert.equal((await save(3, b)).toVersion, 4);
  assert.equal((await save(3, b)).idempotentReplay, true);
  assert.equal((await save(3, move)).ok, false);
  assert.equal((await state()).versions.length, 4);
});

test('non-demo cannot be reset; only recorded demo comments are cleaned', async () => {
  const normal = await fixture();
  assert.equal((await resetBriefDemo(normal.sql, issueKey, async () => assert.fail())).ok, false);
  assert.ok(await normal.state());
  const { sql, state, save } = await fixture({ isDemo: true });
  await save(1, move, 'demo-request', { notifyJira: async () => ({ posted: true, commentId: '123' }) });
  let seen;
  const reset = await resetBriefDemo(sql, issueKey, async (key, ids) => {
    seen = ids;
    return { deletedCount: ids.length };
  });
  assert.equal(reset.ok, true);
  assert.deepEqual(seen, ['123']);
  assert.equal(await state(), null);
});

test('interrupted notch insert recovers once; never acknowledges partial state', async () => {
  const { sql, save, state } = await fixture();
  const before = (q) => {
    if (/INSERT.*INTO notches/i.test(q)) throw Error('interrupted');
  };
  sql.before = before;
  await assert.rejects(save(1, move), /interrupted/);
  sql.before = null;
  const s = await state();
  assert.equal(s.brief.burned_rounds, 1);
  assert.equal(s.notches.length, 1);
  assert.equal((await save(1, move)).idempotentReplay, true);
  assert.equal((await state()).notches.length, 1);
});

test('comment error persisted without rolling back ledger or leaking details', async () => {
  const { save, state } = await fixture();
  const r = await save(1, move, 'notification', {
    notifyJira: async () => {
      throw Error('private-data');
    },
  });
  assert.ok(r.notification.error);
  assert.doesNotMatch(r.notification.error, /private-data/);
  assert.equal((await state()).syncFailures.length, 1);
  assert.equal((await state()).notches.length, 1);
});

test('duplicate legacy round data is preserved and blocks migration rather than discarding evidence', async () => {
  const sql = localSql();
  for (const m of MIGRATIONS.slice(0, 9)) await sql.executeDDL(m.sql);
  sql.db.exec(`INSERT INTO brief_versions(id,brief_id,brief_version) VALUES ('a','test',1),('b','test',1)`);
  await assert.rejects(runMigrations(sql), /UNIQUE/);
  assert.equal(sql.db.prepare('SELECT COUNT(*) n FROM brief_versions').get().n, 2);
  assert.throws(() => sql.db.prepare('SELECT * FROM notchcard_schema_v17').get());
});

test('exhaustion cannot turn MATERIAL into a successful uncharged decision', async () => {
  const { state, save, review } = await fixture({ includedRounds: 1 });
  assert.equal((await save(1, move)).roundBurned, 1);
  assert.equal((await save(2, { deadline: '2027-01-04' })).code, 'ROUNDS_EXHAUSTED');
  const pending = await save(2, shift);
  assert.equal((await review(3, pending.changeSetId, 'MATERIAL')).code, 'ROUNDS_EXHAUSTED');
  assert.ok((await state()).pendingHumanReview);
  assert.equal((await state()).decisions.length, 0);
});

test('interrupted review publication recovers original decision once; competing stale claim loses', async () => {
  const { sql, state, save, review } = await fixture();
  const pending = await save(1, shift);
  sql.before = (q) => {
    if (q.includes('UPDATE briefs SET current_brief_version')) throw Error('publish failure');
  };
  await assert.rejects(review(2, pending.changeSetId, 'MATERIAL'), /publish failure/);
  sql.before = null;
  const recovered = await state();
  assert.equal(recovered.decisions.length, 1);
  assert.equal(recovered.notches.length, 1);
  assert.equal(recovered.brief.burned_rounds, 1);
  assert.equal(recovered.pendingHumanReview, null);
  assert.equal((await review(3, pending.changeSetId, 'COSMETIC')).ok, false);
});

test('retry reset after partially deleted demo comments accepts already absent records', async () => {
  const { sql, save, state } = await fixture({ isDemo: true });
  await save(1, move, 'demo-failure', { notifyJira: async () => ({ posted: true, commentId: '123' }) });
  assert.equal((await resetBriefDemo(sql, issueKey, async () => ({ error: 'failed' }))).ok, false);
  assert.equal((await resetBriefDemo(sql, issueKey, async () => ({ deletedCount: 0 }))).ok, true);
  assert.equal(await state(), null);
});

test('zero-row CAS between read and review never writes a decision or burns a round', async () => {
  const { sql, save, state, review } = await fixture();
  const pending = await save(1, shift);
  sql.before = (q) => {
    if (q.includes("SET version=version+1,status='WRITING'")) sql.db.exec('UPDATE briefs SET version=version+1');
  };
  const res = await review(2, pending.changeSetId, 'MATERIAL');
  assert.equal(res.ok, false);
  assert.equal(res.code, 'CONFLICT');
  const s = await state();
  assert.equal(s.decisions.length, 0);
  assert.equal(s.notches.length, 0);
  assert.ok(s.pendingHumanReview);
});

test('stale request after demo reset may not edit a replacement brief', async () => {
  const { sql, save } = await fixture({ isDemo: true });
  const before = (await getBriefState(sql, issueKey)).brief;
  await resetBriefDemo(sql, issueKey, async () => ({ deletedCount: 0 }));
  await createBriefWithKickoff(sql, kickoff);
  assert.equal((await save(1, move, 'old-save', { expectedBriefId: before.id })).code, 'CONFLICT');
});

test('automatic MATERIAL with broken final CAS does not return success', async () => {
  const { sql, save, state } = await fixture();
  sql.db.exec(
    `CREATE TRIGGER block_publish BEFORE UPDATE ON briefs WHEN NEW.status='ACTIVE' BEGIN SELECT RAISE(IGNORE); END`
  );
  await assert.rejects(save(1, move), /Publication conflict/);
  sql.db.exec('DROP TRIGGER block_publish');
  const s = await state();
  assert.equal(s.brief.burned_rounds, s.notches.length);
  assert.equal(s.notches.length, 1);
});
