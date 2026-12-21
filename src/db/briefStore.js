import crypto from 'node:crypto';
import { BRIEF_FIELDS, classifyChangeSet, VERDICTS } from '../classifier/classifier.js';
import { DEFAULT_RUBRIC } from '../classifier/rubric.js';
import { ALLOWED_MODEL } from '../llm/forgeLlmAdapter.js';

const { MATERIAL, COSMETIC, NEEDS_HUMAN_REVIEW: REVIEW } = VERDICTS;
const id = () => crypto.randomUUID();
const digest = (...data) => crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
const fail = (code, error) => ({ ok: false, code, error });
const conflict = () => fail('CONFLICT', 'The brief changed. Refresh before editing or reviewing.');
const exhausted = () =>
  fail('ROUNDS_EXHAUSTED', 'No included rounds remain. Agree additional scope outside Notchcard.');
const syncError = 'Jira comment not confirmed. Check issue activity before following up.';
const fieldsOf = (row) => Object.fromEntries(BRIEF_FIELDS.map((f) => [f, row[f] ?? '']));
const validFields = (values) =>
  values &&
  typeof values === 'object' &&
  !Array.isArray(values) &&
  Object.entries(values).every(
    ([f, v]) => BRIEF_FIELDS.includes(f) && typeof v === 'string' && v.length <= (f === 'deadline' ? 64 : 5000)
  );
const execute = (db, query, ...params) =>
  db
    .prepare(query)
    .bindParams(...params)
    .execute();
const rows = async (...args) => (await execute(...args)).rows;
const one = async (...args) => (await rows(...args))[0];
const changed = async (...args) => Number((await execute(...args)).rows.affectedRows) === 1;
const head = (db, key) => one(db, 'SELECT * FROM briefs WHERE issue_key = ?', key);

// Forge SQL executes one statement per request. First CAS reserves the brief
// with an immutable redo plan (including classifier output and generated IDs).
// Any reader can finish these deterministic inserts, without re-running AI or
// external side effects. Only the final CAS publishes counters + pointers.
async function persist(db, b) {
  const op = JSON.parse(b.pending_op);
  const { snapshot, cs, decision, notch, notice } = op;
  if (snapshot) {
    await execute(
      db,
      `INSERT IGNORE INTO brief_versions
      (id,brief_id,brief_version,objective,audience,deliverables,format_specs,mandatory_copy,deadline,authored_by)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,
      snapshot.id,
      b.id,
      op.current,
      ...BRIEF_FIELDS.map((f) => snapshot.fields[f]),
      snapshot.author
    );
    const saved = await one(
      db,
      'SELECT * FROM brief_versions WHERE brief_id=? AND brief_version=?',
      b.id,
      op.current
    );
    if (saved?.id !== snapshot.id || BRIEF_FIELDS.some((f) => saved[f] !== snapshot.fields[f]))
      throw Error('Snapshot integrity conflict');
  }
  if (cs) {
    await execute(
      db,
      `INSERT IGNORE INTO change_sets
      (id,brief_id,from_version,to_version,changed_fields,diff_hash,authored_by) VALUES (?,?,?,?,?,?,?)`,
      cs.id,
      b.id,
      cs.from,
      op.current,
      cs.changed,
      cs.hash,
      snapshot.author
    );
    for (const fr of cs.results) {
      await execute(
        db,
        `INSERT IGNORE INTO classifications
        (id,change_set_id,diff_hash,field_name,verdict,reason,confidence,llm_called,model_id,salami_escalated)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,
        fr.id,
        cs.id,
        fr.diffHash || cs.hash,
        fr.field,
        fr.verdict,
        fr.reason,
        Number(fr.confidence ?? 1),
        fr.llmCalled ? 1 : 0,
        fr.llmCalled ? ALLOWED_MODEL : null,
        fr.salamiEscalated ? 1 : 0
      );
    }
  }
  if (decision) {
    await execute(
      db,
      `INSERT IGNORE INTO review_decisions (change_set_id,brief_id,decision,resolved_by)
      VALUES (?,?,?,?)`,
      decision.cs,
      b.id,
      decision.verdict,
      decision.actor
    );
    const saved = await one(db, 'SELECT * FROM review_decisions WHERE change_set_id=?', decision.cs);
    if (saved?.decision !== decision.verdict || saved.resolved_by !== decision.actor)
      throw Error('Decision integrity conflict');
  }
  if (notch) {
    await execute(
      db,
      `INSERT IGNORE INTO notches
      (id,brief_id,round_number,change_set_id,baseline_version,new_version,reason) VALUES (?,?,?,?,?,?,?)`,
      notch.id,
      b.id,
      op.count,
      notch.cs,
      notch.previous,
      op.baseline,
      notch.reason
    );
    const saved = await one(db, 'SELECT id FROM notches WHERE brief_id=? AND round_number=?', b.id, op.count);
    if (saved?.id !== notch.id) throw Error('Round integrity conflict');
  }
  if (notice)
    await execute(
      db,
      `INSERT IGNORE INTO brief_notifications (id,brief_id,delivery) VALUES (?,?,'READY')`,
      notice,
      b.id
    );
  const totals = await one(db, 'SELECT COUNT(*) AS total FROM notches WHERE brief_id=?', b.id);
  if (Number(totals.total) !== op.count) throw Error('Round count mismatch during recovery');
  const published = await changed(
    db,
    `UPDATE briefs SET current_brief_version=?,baseline_brief_version=?,
    burned_rounds=?,pending_op=NULL,status='ACTIVE' WHERE id=? AND version=? AND status='WRITING'`,
    op.current,
    op.baseline,
    op.count,
    b.id,
    b.version
  );
  if (!published) {
    // A competing recovery is successful only if this exact plan is committed.
    const fresh = await head(db, b.issue_key);
    if (!fresh || fresh.id !== b.id || fresh.status !== 'ACTIVE' || Number(fresh.version) !== Number(b.version))
      throw Error('Publication conflict');
  }
}

async function ready(db, key) {
  let b = await head(db, key);
  if (b?.status === 'WRITING' && b.pending_op) {
    await persist(db, b);
    b = await head(db, key);
  }
  if (b && b.status !== 'ACTIVE') throw Error('Brief unavailable during reset or recovery');
  return b;
}

export async function createBriefWithKickoff(
  db,
  {
    issueKey,
    campaignName = 'Untitled Campaign',
    agencyName = 'External Creative Agency',
    includedRounds = 3,
    fields = {},
    authoredBy,
    isDemo = false,
  }
) {
  if (
    !issueKey ||
    !authoredBy ||
    !validFields(fields) ||
    !Number.isSafeInteger(includedRounds) ||
    includedRounds < 1 ||
    includedRounds > 100 ||
    [campaignName, agencyName].some((s) => typeof s !== 'string' || s.length > 255)
  )
    return fail('INVALID', 'Check brief fields and included rounds (1–100).');
  const existing = await ready(db, issueKey);
  if (existing)
    return isDemo && Number(existing.is_demo) === 1
      ? { ok: true, created: false, alreadyExists: true, brief: existing }
      : fail('EXISTS', 'This issue already has a brief.');
  const rubricId = id(),
    briefId = id();
  const op = {
    current: 1,
    baseline: 1,
    count: 0,
    snapshot: { id: id(), author: authoredBy, fields: fieldsOf(fields) },
  };
  await execute(
    db,
    'INSERT INTO rubric_snapshots (id,rubric_version,rubric_json) VALUES (?,?,?)',
    rubricId,
    DEFAULT_RUBRIC.rubricVersion,
    JSON.stringify(DEFAULT_RUBRIC)
  );
  if (
    !(await changed(
      db,
      `INSERT IGNORE INTO briefs (id,issue_key,campaign_name,agency_name,included_rounds,rubric_snapshot_id,is_demo,status,pending_op)
      VALUES (?,?,?,?,?,?,?,'WRITING',?)`,
      briefId,
      issueKey,
      campaignName,
      agencyName,
      includedRounds,
      rubricId,
      isDemo ? 1 : 0,
      JSON.stringify(op)
    ))
  ) {
    await execute(db, 'DELETE FROM rubric_snapshots WHERE id=?', rubricId);
    return conflict();
  }
  const brief = await ready(db, issueKey);
  if (brief?.id !== briefId) return conflict();
  return { ok: true, created: true, brief, rubricSnapshotId: rubricId };
}

// One reconstruction path for panel, notifications, and both history actions.
export function snapshotDiff(from, to, changedFields) {
  const names = changedFields ? changedFields.split(',').filter((f) => BRIEF_FIELDS.includes(f)) : BRIEF_FIELDS;
  if (!from || !to) return names.map((field) => ({ field, unavailable: true }));
  return names
    .filter((f) => changedFields || from[f] !== to[f])
    .map((field) => ({ field, oldText: from[field] ?? '', newText: to[field] ?? '' }));
}

export async function getBriefState(db, issueKey) {
  const brief = await ready(db, issueKey);
  if (!brief) return null;
  const [rubricSnapshot, versions, changes, notches, recentClassifications, decisions, notifications] =
    await Promise.all([
      one(db, 'SELECT * FROM rubric_snapshots WHERE id=?', brief.rubric_snapshot_id),
      rows(db, 'SELECT * FROM brief_versions WHERE brief_id=? ORDER BY brief_version DESC', brief.id),
      rows(db, 'SELECT * FROM change_sets WHERE brief_id=? ORDER BY to_version DESC', brief.id),
      rows(
        db,
        `SELECT n.*,cs.from_version,cs.to_version,cs.changed_fields,
      prior.id AS prior_id, later.id AS later_id,
      ${BRIEF_FIELDS.map((f) => `prior.${f} AS old_${f}, later.${f} AS new_${f}`).join(',')}
      FROM notches n
      LEFT JOIN change_sets cs ON cs.id=n.change_set_id AND cs.brief_id=n.brief_id
      LEFT JOIN brief_versions prior ON prior.brief_id=n.brief_id AND prior.brief_version=cs.from_version
      LEFT JOIN brief_versions later ON later.brief_id=n.brief_id AND later.brief_version=cs.to_version
      WHERE n.brief_id=? ORDER BY n.round_number`,
        brief.id
      ),
      rows(
        db,
        `SELECT c.* FROM classifications c JOIN change_sets cs ON cs.id=c.change_set_id WHERE cs.brief_id=? ORDER BY cs.to_version DESC`,
        brief.id
      ),
      rows(db, 'SELECT * FROM review_decisions WHERE brief_id=? ORDER BY resolved_at DESC', brief.id),
      rows(db, 'SELECT * FROM brief_notifications WHERE brief_id=?', brief.id),
    ]);
  const byVersion = new Map(versions.map((v) => [Number(v.brief_version), v]));
  for (const v of versions) {
    const prev = byVersion.get(Number(v.brief_version) - 1);
    v.unavailable = Number(v.brief_version) > 1 && !prev;
    v.diffs = prev ? snapshotDiff(prev, v) : [];
  }
  const diff = (cs) =>
    snapshotDiff(byVersion.get(Number(cs.from_version)), byVersion.get(Number(cs.to_version)), cs.changed_fields);
  for (const n of notches) {
    const from = {},
      to = {};
    for (const f of BRIEF_FIELDS) {
      from[f] = n[`old_${f}`];
      to[f] = n[`new_${f}`];
      delete n[`old_${f}`];
      delete n[`new_${f}`];
    }
    n.diffs = snapshotDiff(n.prior_id ? from : null, n.later_id ? to : null, n.changed_fields);
  }
  let pendingHumanReview = null;
  for (const cs of changes) {
    const results = recentClassifications.filter((c) => c.change_set_id === cs.id);
    const decision = decisions.find((d) => d.change_set_id === cs.id);
    const notch = notches.find((n) => n.change_set_id === cs.id);
    const primary =
      results.find((c) => c.verdict === MATERIAL) || results.find((c) => c.verdict === REVIEW) || results[0];
    cs.verdict = decision?.decision || (notch ? MATERIAL : primary?.verdict);
    cs.diffs = diff(cs);
    if (cs.verdict === REVIEW) {
      pendingHumanReview = {
        changeSetId: cs.id,
        fromVersion: Number(cs.from_version),
        toVersion: Number(cs.to_version),
        field: primary.field_name,
        reason: primary.reason,
        diffs: cs.diffs,
      };
    }
  }
  const final = await head(db, issueKey);
  if (!final || final.id !== brief.id || final.status !== 'ACTIVE' || final.version !== brief.version)
    throw Error('Read conflict. Refresh.');
  if (
    Number(brief.burned_rounds) !== notches.length ||
    notches.some(
      (n, i) =>
        Number(n.round_number) !== i + 1 ||
        n.from_version == null ||
        Number(n.new_version) !== Number(n.to_version)
    ) ||
    !rubricSnapshot ||
    versions.some((v) => Number(v.brief_version) > Number(brief.current_brief_version))
  )
    throw Error('Ledger needs reconciliation');
  const syncFailures = notifications
    .filter((n) => n.delivery !== 'SENT')
    .map((n) => ({ id: n.id, error: syncError }));
  return {
    brief,
    rubricSnapshot,
    versions,
    notches,
    recentClassifications,
    decisions,
    changes,
    pendingHumanReview,
    syncFailures,
  };
}

async function deliver(db, b, op, notify, params) {
  if (!op.notice) return { posted: false, skipped: true };
  try {
    if (
      !(await changed(
        db,
        `UPDATE brief_notifications SET delivery='SENDING' WHERE id=? AND delivery='READY'
      AND EXISTS (SELECT 1 FROM briefs WHERE id=? AND status<>'RESETTING')`,
        op.notice,
        b.id
      ))
    )
      return { posted: false, error: syncError };
    const res = await notify({ ...params, dedupeKey: op.notice });
    if (!res?.posted || !/^\d+$/.test(String(res.commentId))) throw Error('Notification failed');
    if (
      !(await changed(
        db,
        `UPDATE brief_notifications SET delivery='SENT',comment_id=? WHERE id=?`,
        String(res.commentId),
        op.notice
      ))
    )
      throw Error('Receipt missing');
    return { posted: true, commentId: String(res.commentId) };
  } catch {
    // Never silently retry an ambiguous remote POST or scan others' comments.
    await execute(
      db,
      `UPDATE brief_notifications SET delivery='FAILED' WHERE id=? AND delivery='SENDING'`,
      op.notice
    ).catch(() => {});
    return { posted: false, error: syncError };
  }
}

async function commit(db, state, op, result, notifyJira, diffs) {
  const b = state.brief;
  const includedRounds = Number(b.included_rounds);
  const burns = result.verdict === MATERIAL;
  if (burns && state.notches.length >= includedRounds) return exhausted();
  op.count = state.notches.length + Number(burns);
  op.baseline = Number(b.baseline_brief_version);
  if (burns) {
    if (result.toVersion <= op.baseline) return conflict();
    op.notch = { id: id(), cs: result.changeSetId, previous: op.baseline, reason: result.reason };
    op.baseline = result.toVersion;
  }
  if (notifyJira && (result.verdict !== COSMETIC || op.decision)) op.notice = id();
  if (
    !(await changed(
      db,
      `UPDATE briefs SET version=version+1,status='WRITING',pending_op=?
    WHERE id=? AND version=? AND status='ACTIVE' AND pending_op IS NULL`,
      JSON.stringify(op),
      b.id,
      b.version
    ))
  )
    return conflict();
  await persist(db, { ...b, pending_op: JSON.stringify(op), version: Number(b.version) + 1 });
  const summary = {
    ...result,
    issueKey: b.issue_key,
    notchBurned: burns,
    roundBurned: burns ? op.count : null,
    includedRounds,
    burnedRounds: op.count,
    roundsRemaining: includedRounds - op.count,
  };
  const notification = await deliver(db, b, op, notifyJira, {
    ...summary,
    diffs,
    rubricVersion: state.rubricSnapshot.rubric_version,
  });
  return { ok: true, ...summary, notification };
}

export async function submitBriefChangeSet(
  db,
  {
    issueKey,
    expectedVersion,
    expectedBriefId,
    updatedFields,
    requestId,
    authoredBy,
    llmClient = null,
    cache = new Map(),
    notifyJira,
  }
) {
  if (
    !authoredBy ||
    !Number.isSafeInteger(expectedVersion) ||
    !validFields(updatedFields) ||
    typeof requestId !== 'string' ||
    !/^[\w:-]{1,128}$/.test(requestId)
  )
    return fail('INVALID', 'Required: valid request ID, version and brief fields.');
  const state = await getBriefState(db, issueKey);
  if (!state) return fail('MISSING', 'Kickoff required.');
  const b = state.brief;
  if (expectedBriefId !== undefined && b.id !== expectedBriefId) return conflict();
  const csId = digest(b.id, authoredBy, expectedVersion, requestId);
  const hash = digest(BRIEF_FIELDS.map((k) => updatedFields[k] ?? null));
  const same = state.changes.find((c) => c.id === csId);
  if (same)
    return same.diff_hash === hash
      ? {
          ok: true,
          idempotentReplay: true,
          changeSetId: csId,
          verdict: same.verdict,
          reason: 'Already committed.',
          toVersion: Number(same.to_version),
          notchBurned: false,
        }
      : conflict();
  if (expectedVersion !== Number(b.version)) return conflict();
  if (state.pendingHumanReview) return fail('PENDING_REVIEW', 'Resolve the pending review before editing.');
  const from = Number(b.current_brief_version);
  const current = state.versions.find((v) => Number(v.brief_version) === from);
  const base = state.versions.find((v) => Number(v.brief_version) === Number(b.baseline_brief_version));
  if (!current || !base) return fail('INCOMPLETE', 'A required snapshot is unavailable.');
  const oldFields = fieldsOf(current),
    newFields = { ...oldFields, ...updatedFields };
  const diffs = snapshotDiff(oldFields, newFields);
  if (!diffs.length) return { ok: true, noChange: true, notchBurned: false, verdict: COSMETIC };
  const classification = await classifyChangeSet({
    oldFields,
    newFields,
    baselineFields: fieldsOf(base),
    rubric: JSON.parse(state.rubricSnapshot.rubric_json),
    llmClient,
    cache,
  });
  const { fieldResults, ...result } = classification;
  const changedFields = diffs.map((d) => d.field);
  const op = {
    current: from + 1,
    snapshot: { id: id(), fields: newFields, author: authoredBy },
    cs: {
      id: csId,
      from,
      hash,
      changed: changedFields.join(','),
      results: fieldResults.map((r) => ({ ...r, id: id() })),
    },
  };
  return commit(
    db,
    state,
    op,
    { ...result, changeSetId: csId, fromVersion: from, toVersion: op.current, changedFields },
    notifyJira,
    diffs
  );
}

export async function resolveHumanReview(
  db,
  { issueKey, expectedVersion, changeSetId, decision, resolvedBy, notifyJira }
) {
  if (!resolvedBy || ![MATERIAL, COSMETIC].includes(decision)) return fail('INVALID', 'Invalid review.');
  const state = await getBriefState(db, issueKey);
  const p = state?.pendingHumanReview;
  if (
    !p ||
    p.changeSetId !== changeSetId ||
    expectedVersion !== Number(state.brief.version) ||
    p.toVersion !== Number(state.brief.current_brief_version) ||
    p.diffs.some((d) => d.unavailable)
  )
    return conflict();
  return commit(
    db,
    state,
    { current: p.toVersion, decision: { cs: changeSetId, actor: resolvedBy, verdict: decision } },
    {
      changeSetId,
      fromVersion: p.fromVersion,
      toVersion: p.toVersion,
      verdict: decision,
      reason: `Human reviewer confirmed ${decision}.`,
    },
    notifyJira,
    p.diffs
  );
}

// A failed reset remains fenced. Only an authorized, confirmed retry can finish it.
export async function resetBriefDemo(db, issueKey, cleanup) {
  const b = await head(db, issueKey);
  if (!b || Number(b.is_demo) !== 1) return fail('NOT_DEMO', 'Only explicitly seeded demos can be reset.');
  if (
    b.status !== 'RESETTING' &&
    !(await changed(
      db,
      `UPDATE briefs SET status='RESETTING',version=version+1
    WHERE id=? AND version=? AND is_demo=1 AND status='ACTIVE'`,
      b.id,
      b.version
    ))
  )
    return conflict();
  const notices = await rows(db, 'SELECT delivery,comment_id FROM brief_notifications WHERE brief_id=?', b.id);
  if (notices.some((n) => n.delivery === 'SENDING'))
    return fail('SYNC_BUSY', 'A comment is being sent. Retry reset later.');
  const ids = notices.filter((n) => n.delivery === 'SENT' && n.comment_id).map((n) => String(n.comment_id));
  const result = await cleanup(issueKey, ids);
  if (!result || result.error || !Number.isInteger(result.deletedCount))
    return fail('CLEANUP', 'Comment cleanup incomplete; retry reset.');
  await execute(
    db,
    'DELETE FROM classifications WHERE change_set_id IN (SELECT id FROM change_sets WHERE brief_id=?)',
    b.id
  );
  for (const table of ['review_decisions', 'notches', 'brief_versions', 'change_sets', 'brief_notifications']) {
    await execute(db, `DELETE FROM ${table} WHERE brief_id=?`, b.id);
  }
  await execute(db, 'DELETE FROM rubric_snapshots WHERE id=?', b.rubric_snapshot_id);
  if (!(await changed(db, `DELETE FROM briefs WHERE id=? AND is_demo=1 AND status='RESETTING'`, b.id)))
    return conflict();
  return {
    ok: true,
    issueKey,
    deletedCount: result.deletedCount,
    message: `Demo reset on ${issueKey}. ${result.deletedCount} Jira comment(s) deleted; missing comments skipped.`,
  };
}
