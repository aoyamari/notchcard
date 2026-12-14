import crypto from 'node:crypto';
import { BRIEF_FIELDS, classifyChangeSet, VERDICTS } from '../classifier/classifier.js';
import { DEFAULT_RUBRIC } from '../classifier/rubric.js';
import { ALLOWED_MODEL } from '../llm/forgeLlmAdapter.js';

function genId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function hashChangeSet(rubricVersion, fromFields, toFields) {
  const canonical = BRIEF_FIELDS.map((f) => `${f}:${fromFields[f] ?? ''}->${toFields[f] ?? ''}`).join('|');
  return crypto.createHash('sha256').update(`${rubricVersion}|${canonical}`).digest('hex');
}

function extractFields(row) {
  const out = {};
  for (const f of BRIEF_FIELDS) {
    out[f] = row?.[f] ?? '';
  }
  return out;
}

/**
 * Creates a new campaign brief at kickoff with a LOCKED read-only rubric snapshot
 * and initial brief_versions v1. Idempotent on issue_key if already initialized.
 */
export async function createBriefWithKickoff(
  sqlClient,
  {
    issueKey,
    campaignName = 'Untitled Campaign',
    agencyName = 'External Creative Agency',
    includedRounds = 3,
    fields = {},
    rubric = DEFAULT_RUBRIC,
    authoredBy = 'system',
  }
) {
  const existing = await sqlClient
    .prepare(`SELECT * FROM briefs WHERE issue_key = ?`)
    .bindParams(issueKey)
    .execute();

  if (existing?.rows?.length > 0) {
    return {
      created: false,
      alreadyExists: true,
      brief: existing.rows[0],
    };
  }

  const rubricId = genId('rub');
  const briefId = genId('brf');
  const bvId = genId('bv');
  const lockedRubric = { ...rubric, locked: true };

  await sqlClient
    .prepare(
      `INSERT INTO rubric_snapshots (id, rubric_version, rubric_json, version) VALUES (?, ?, ?, 1)`
    )
    .bindParams(rubricId, String(lockedRubric.rubricVersion || '1.0.0'), JSON.stringify(lockedRubric))
    .execute();

  await sqlClient
    .prepare(
      `INSERT INTO briefs (id, issue_key, campaign_name, agency_name, included_rounds, burned_rounds, current_brief_version, baseline_brief_version, rubric_snapshot_id, status, version)
       VALUES (?, ?, ?, ?, ?, 0, 1, 1, ?, 'ACTIVE', 1)`
    )
    .bindParams(briefId, issueKey, campaignName, agencyName, Number(includedRounds), rubricId)
    .execute();

  const initFields = extractFields(fields);
  await sqlClient
    .prepare(
      `INSERT INTO brief_versions (id, brief_id, brief_version, objective, audience, deliverables, format_specs, mandatory_copy, deadline, authored_by, version)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .bindParams(
      bvId,
      briefId,
      initFields.objective,
      initFields.audience,
      initFields.deliverables,
      initFields.format_specs,
      initFields.mandatory_copy,
      initFields.deadline,
      authoredBy
    )
    .execute();

  const createdRow = await sqlClient
    .prepare(`SELECT * FROM briefs WHERE id = ?`)
    .bindParams(briefId)
    .execute();

  return {
    created: true,
    alreadyExists: false,
    brief: createdRow.rows[0],
    rubricSnapshotId: rubricId,
  };
}

/**
 * Code-level read-only enforcement for rubric_snapshots after kickoff.
 * Always rejects modification of a locked kickoff rubric.
 */
export async function updateRubricSnapshot(sqlClient, rubricSnapshotId, _newRubricJson) {
  const res = await sqlClient
    .prepare(`SELECT id, rubric_version, locked_at FROM rubric_snapshots WHERE id = ?`)
    .bindParams(rubricSnapshotId)
    .execute();

  const row = res?.rows?.[0];
  if (!row) {
    return { ok: false, code: 'RUBRIC_NOT_FOUND', error: `Rubric snapshot ${rubricSnapshotId} not found.` };
  }
  return {
    ok: false,
    code: 'RUBRIC_LOCKED',
    error: `Rubric snapshot ${row.id} (v${row.rubric_version}) was locked at kickoff (${row.locked_at}) and is strictly read-only.`,
  };
}

/**
 * End-to-end brief change-set pipeline:
 * 1) Loads current brief, previous version, baseline version, and locked rubric snapshot.
 * 2) Enforces idempotency on repeated identical change-sets within the same round.
 * 3) Persists brief_versions + change_sets, runs classifier (prev->new AND baseline->new), persists classifications.
 * 4) Burns at most ONE notch per revision round (idempotent + optimistic version check).
 * 5) Triggers deduped Jira/JSM comment on MATERIAL (burned/exhausted) or NEEDS_HUMAN_REVIEW.
 */
export async function submitBriefChangeSet(
  sqlClient,
  {
    issueKey,
    updatedFields = {},
    authoredBy = 'user',
    llmClient = null,
    notifyJira = null,
    cache = new Map(),
  }
) {
  const briefRes = await sqlClient
    .prepare(`SELECT * FROM briefs WHERE issue_key = ?`)
    .bindParams(issueKey)
    .execute();
  const brief = briefRes?.rows?.[0];
  if (!brief) {
    return { ok: false, error: `Brief not found for issue ${issueKey}. Run kickoff first.` };
  }

  const rubRes = await sqlClient
    .prepare(`SELECT * FROM rubric_snapshots WHERE id = ?`)
    .bindParams(brief.rubric_snapshot_id)
    .execute();
  const rubRow = rubRes?.rows?.[0];
  const rubric = rubRow ? JSON.parse(rubRow.rubric_json) : DEFAULT_RUBRIC;

  const curVerRes = await sqlClient
    .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
    .bindParams(brief.id, brief.current_brief_version)
    .execute();
  const baseVerRes = await sqlClient
    .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
    .bindParams(brief.id, brief.baseline_brief_version)
    .execute();

  const prevFields = extractFields(curVerRes?.rows?.[0]);
  const baselineFields = extractFields(baseVerRes?.rows?.[0]);
  const nextFields = { ...prevFields };
  for (const f of BRIEF_FIELDS) {
    if (updatedFields[f] !== undefined) {
      nextFields[f] = String(updatedFields[f]);
    }
  }

  const changedFields = BRIEF_FIELDS.filter((f) => prevFields[f] !== nextFields[f]);
  if (changedFields.length === 0) {
    return {
      ok: true,
      noChange: true,
      verdict: VERDICTS.COSMETIC,
      briefVersion: Number(brief.current_brief_version),
      burnedRounds: Number(brief.burned_rounds),
      includedRounds: Number(brief.included_rounds),
      notchBurned: false,
      notification: { posted: false, skipped: true, reason: 'No fields changed.' },
    };
  }

  const diffHash = hashChangeSet(rubric.rubricVersion, prevFields, nextFields);

  // Idempotency check: identical change-set already processed since current baseline?
  const dupCsRes = await sqlClient
    .prepare(
      `SELECT cs.id, cs.to_version, c.verdict, c.reason, n.round_number, n.notified_comment_id
       FROM change_sets cs
       LEFT JOIN classifications c ON c.change_set_id = cs.id
       LEFT JOIN notches n ON n.change_set_id = cs.id
       WHERE cs.brief_id = ? AND cs.diff_hash = ? AND cs.from_version >= ?
       ORDER BY cs.created_at DESC LIMIT 1`
    )
    .bindParams(brief.id, diffHash, brief.baseline_brief_version)
    .execute();

  if (dupCsRes?.rows?.length > 0) {
    const dup = dupCsRes.rows[0];
    return {
      ok: true,
      idempotentReplay: true,
      changeSetId: dup.id,
      verdict: dup.verdict || VERDICTS.COSMETIC,
      reason: dup.reason || 'Already processed.',
      briefVersion: Number(brief.current_brief_version),
      burnedRounds: Number(brief.burned_rounds),
      includedRounds: Number(brief.included_rounds),
      notchBurned: false,
      existingRoundNumber: dup.round_number ? Number(dup.round_number) : null,
      notification: { posted: false, deduped: true, commentId: dup.notified_comment_id || null },
    };
  }

  const fromVersion = Number(brief.current_brief_version);
  const toVersion = fromVersion + 1;
  const bvId = genId('bv');
  const csId = genId('cs');

  // 1. Persist new brief_version & change_set
  await sqlClient
    .prepare(
      `INSERT INTO brief_versions (id, brief_id, brief_version, objective, audience, deliverables, format_specs, mandatory_copy, deadline, authored_by, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .bindParams(
      bvId,
      brief.id,
      toVersion,
      nextFields.objective,
      nextFields.audience,
      nextFields.deliverables,
      nextFields.format_specs,
      nextFields.mandatory_copy,
      nextFields.deadline,
      authoredBy
    )
    .execute();

  await sqlClient
    .prepare(
      `INSERT INTO change_sets (id, brief_id, from_version, to_version, changed_fields, diff_hash, debounced_count, authored_by, version)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1)`
    )
    .bindParams(csId, brief.id, fromVersion, toVersion, changedFields.join(','), diffHash, authoredBy)
    .execute();

  // 2. Run classifier against previous version AND last notch baseline (salami cumulative)
  const classification = await classifyChangeSet({
    oldFields: prevFields,
    newFields: nextFields,
    baselineFields,
    rubric,
    llmClient,
    cache,
  });

  // 3. Persist per-field classifications
  for (const fr of classification.fieldResults) {
    await sqlClient
      .prepare(
        `INSERT INTO classifications (id, change_set_id, diff_hash, field_name, verdict, reason, confidence, llm_called, model_id, salami_escalated, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .bindParams(
        genId('cls'),
        csId,
        fr.diffHash || diffHash,
        fr.field,
        fr.verdict,
        fr.reason,
        Number(fr.confidence ?? 1.0),
        fr.llmCalled ? 1 : 0,
        fr.llmCalled ? ALLOWED_MODEL : null,
        fr.salamiEscalated ? 1 : 0
      )
      .execute();
  }

  // 4. Burn notch if MATERIAL and rounds remain (idempotent per round + optimistic locking)
  let burnedRounds = Number(brief.burned_rounds);
  const includedRounds = Number(brief.included_rounds);
  let notchBurned = false;
  let roundBurned = null;
  let roundsExhausted = false;
  let notchId = null;

  if (classification.verdict === VERDICTS.MATERIAL) {
    if (burnedRounds < includedRounds) {
      const nextRound = burnedRounds + 1;
      const existingRound = await sqlClient
        .prepare(`SELECT id FROM notches WHERE brief_id = ? AND round_number = ?`)
        .bindParams(brief.id, nextRound)
        .execute();

      if (!existingRound?.rows?.length) {
        const upd = await sqlClient
          .prepare(
            `UPDATE briefs
             SET burned_rounds = burned_rounds + 1,
                 current_brief_version = ?,
                 baseline_brief_version = ?,
                 version = version + 1
             WHERE id = ? AND version = ?`
          )
          .bindParams(toVersion, toVersion, brief.id, Number(brief.version))
          .execute();

        const affected = upd?.rows?.affectedRows ?? upd?.affectedRows ?? 0;
        if (affected > 0) {
          burnedRounds = nextRound;
          roundBurned = nextRound;
          notchBurned = true;
          notchId = genId('nch');
          await sqlClient
            .prepare(
              `INSERT INTO notches (id, brief_id, round_number, change_set_id, baseline_version, new_version, reason, notified_comment_id, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1)`
            )
            .bindParams(
              notchId,
              brief.id,
              nextRound,
              csId,
              Number(brief.baseline_brief_version),
              toVersion,
              classification.reason
            )
            .execute();
        }
      }
    } else {
      roundsExhausted = true;
      await sqlClient
        .prepare(
          `UPDATE briefs SET current_brief_version = ?, version = version + 1 WHERE id = ? AND version = ?`
        )
        .bindParams(toVersion, brief.id, Number(brief.version))
        .execute();
    }
  } else {
    // COSMETIC or NEEDS_HUMAN_REVIEW: advance current_brief_version, keep baseline_brief_version intact for salami defence
    await sqlClient
      .prepare(
        `UPDATE briefs SET current_brief_version = ?, version = version + 1 WHERE id = ? AND version = ?`
      )
      .bindParams(toVersion, brief.id, Number(brief.version))
      .execute();
  }

  // 5. Post deduped Jira/JSM comment on MATERIAL (burned or exhausted) or NEEDS_HUMAN_REVIEW
  let notification = { posted: false, skipped: true, reason: 'COSMETIC edit — no comment needed.' };
  const shouldNotify =
    (classification.verdict === VERDICTS.MATERIAL && (notchBurned || roundsExhausted)) ||
    classification.verdict === VERDICTS.NEEDS_HUMAN_REVIEW;

  if (shouldNotify && typeof notifyJira === 'function') {
    const diffs = changedFields.map((f) => ({
      field: f,
      oldText: prevFields[f],
      newText: nextFields[f],
    }));
    const dedupeKey = `${brief.id}:${diffHash.slice(0, 12)}:${classification.verdict}`;
    notification = await notifyJira({
      issueKey,
      verdict: classification.verdict,
      roundBurned,
      roundsExhausted,
      includedRounds,
      burnedRounds,
      fromVersion,
      toVersion,
      rubricVersion: rubric.rubricVersion,
      reason: classification.reason,
      diffs,
      dedupeKey,
    });
    if (notchId && notification?.commentId) {
      await sqlClient
        .prepare(`UPDATE notches SET notified_comment_id = ?, version = version + 1 WHERE id = ?`)
        .bindParams(String(notification.commentId), notchId)
        .execute();
    }
  }

  return {
    ok: true,
    idempotentReplay: false,
    changeSetId: csId,
    fromVersion,
    toVersion,
    changedFields,
    verdict: classification.verdict,
    reason: classification.reason,
    confidence: classification.confidence,
    llmCalled: classification.llmCalled,
    salamiEscalated: classification.salamiEscalated,
    notchBurned,
    roundBurned,
    roundsExhausted,
    burnedRounds,
    includedRounds,
    roundsRemaining: Math.max(0, includedRounds - burnedRounds),
    notification,
  };
}

export async function getBriefState(sqlClient, issueKey) {
  const bRes = await sqlClient
    .prepare(`SELECT * FROM briefs WHERE issue_key = ?`)
    .bindParams(issueKey)
    .execute();
  const brief = bRes?.rows?.[0];
  if (!brief) return null;

  const [rubRes, verRes, notchRes, csRes, clsRes] = await Promise.all([
    sqlClient
      .prepare(`SELECT id, rubric_version, rubric_json, locked_at FROM rubric_snapshots WHERE id = ?`)
      .bindParams(brief.rubric_snapshot_id)
      .execute(),
    sqlClient
      .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? ORDER BY brief_version DESC LIMIT 10`)
      .bindParams(brief.id)
      .execute(),
    sqlClient
      .prepare(
        `SELECT n.*, cs.from_version, cs.to_version, cs.changed_fields
         FROM notches n
         LEFT JOIN change_sets cs ON cs.id = n.change_set_id
         WHERE n.brief_id = ?
         ORDER BY n.round_number ASC`
      )
      .bindParams(brief.id)
      .execute(),
    sqlClient
      .prepare(`SELECT * FROM change_sets WHERE brief_id = ? ORDER BY to_version DESC LIMIT 10`)
      .bindParams(brief.id)
      .execute(),
    sqlClient
      .prepare(
        `SELECT c.id, c.change_set_id, c.field_name, c.verdict, c.reason, c.confidence, c.llm_called, c.salami_escalated, c.created_at
         FROM classifications c
         JOIN change_sets cs ON cs.id = c.change_set_id
         WHERE cs.brief_id = ?
         ORDER BY c.created_at DESC LIMIT 20`
      )
      .bindParams(brief.id)
      .execute(),
  ]);

  const rawVersions = verRes?.rows || [];
  const versionMap = new Map(rawVersions.map((v) => [Number(v.brief_version), v]));
  const versions = rawVersions.map((v) => {
    const prev = versionMap.get(Number(v.brief_version) - 1);
    if (!prev) {
      return { ...v, diffs: [] };
    }
    const diffs = [];
    for (const f of BRIEF_FIELDS) {
      const oldVal = prev[f] ?? '';
      const newVal = v[f] ?? '';
      if (oldVal !== newVal) {
        diffs.push({ field: f, oldText: oldVal, newText: newVal });
      }
    }
    return { ...v, diffs };
  });

  const notches = (notchRes?.rows || []).map((n) => {
    const fromRow = versionMap.get(Number(n.from_version)) || {};
    const toRow = versionMap.get(Number(n.to_version)) || {};
    const changed = String(n.changed_fields || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const diffs = changed.map((f) => ({
      field: f,
      oldText: fromRow[f] ?? '',
      newText: toRow[f] ?? '',
    }));
    return { ...n, diffs };
  });

  const recentClassifications = clsRes?.rows || [];
  const changeSets = csRes?.rows || [];
  const latestCs = changeSets[0] || null;
  let pendingHumanReview = null;
  if (latestCs) {
    const csCls = recentClassifications.filter((c) => c.change_set_id === latestCs.id);
    const rev = csCls.find((c) => c.verdict === VERDICTS.NEEDS_HUMAN_REVIEW);
    if (rev) {
      const fromRow = versionMap.get(Number(latestCs.from_version)) || {};
      const toRow = versionMap.get(Number(latestCs.to_version)) || {};
      const changed = String(latestCs.changed_fields || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      pendingHumanReview = {
        changeSetId: latestCs.id,
        fromVersion: Number(latestCs.from_version),
        toVersion: Number(latestCs.to_version),
        field: rev.field_name,
        reason: rev.reason,
        diffs: changed.map((f) => ({
          field: f,
          oldText: fromRow[f] ?? '',
          newText: toRow[f] ?? '',
        })),
      };
    }
  }

  return {
    brief,
    rubricSnapshot: rubRes?.rows?.[0] || null,
    versions,
    notches,
    recentClassifications,
    pendingHumanReview,
  };
}

/**
 * Resolves a NEEDS_HUMAN_REVIEW change-set by human decision:
 * decision = 'COSMETIC' ("Accept as cosmetic") OR 'MATERIAL' ("Confirm material").
 * Persists the human decision in Forge SQL, burns 1 notch if MATERIAL (idempotent),
 * and posts a deduped Jira/JSM comment recording the decision.
 */
export async function resolveHumanReview(
  sqlClient,
  { issueKey, changeSetId, decision, resolvedBy = 'human-reviewer', notifyJira = null }
) {
  const verdict = String(decision || '').toUpperCase();
  if (verdict !== VERDICTS.COSMETIC && verdict !== VERDICTS.MATERIAL) {
    return { ok: false, error: 'decision must be COSMETIC or MATERIAL.' };
  }

  const state = await getBriefState(sqlClient, issueKey);
  if (!state || !state.brief) {
    return { ok: false, error: `Brief not found for ${issueKey}.` };
  }
  const brief = state.brief;
  const rubricVersion = state.rubricSnapshot?.rubric_version || '1.0.0';

  const csRes = await sqlClient
    .prepare(`SELECT * FROM change_sets WHERE id = ? AND brief_id = ?`)
    .bindParams(changeSetId, brief.id)
    .execute();
  const cs = csRes?.rows?.[0];
  if (!cs) {
    return { ok: false, error: `Change-set ${changeSetId} not found for ${issueKey}.` };
  }

  const humanReason =
    verdict === VERDICTS.COSMETIC
      ? `Human reviewer (${resolvedBy}) accepted change-set as COSMETIC — no round burned.`
      : `Human reviewer (${resolvedBy}) confirmed change-set as MATERIAL.`;

  await sqlClient
    .prepare(
      `UPDATE classifications SET verdict = ?, reason = ?, confidence = 1.000, version = version + 1
       WHERE change_set_id = ? AND verdict = 'NEEDS_HUMAN_REVIEW'`
    )
    .bindParams(verdict, humanReason, changeSetId)
    .execute();

  let burnedRounds = Number(brief.burned_rounds);
  const includedRounds = Number(brief.included_rounds);
  let notchBurned = false;
  let roundBurned = null;
  let roundsExhausted = false;
  let notchId = null;

  if (verdict === VERDICTS.MATERIAL) {
    const existingForCs = await sqlClient
      .prepare(`SELECT id, round_number FROM notches WHERE change_set_id = ?`)
      .bindParams(changeSetId)
      .execute();

    if (existingForCs?.rows?.length > 0) {
      roundBurned = Number(existingForCs.rows[0].round_number);
    } else if (burnedRounds < includedRounds) {
      const nextRound = burnedRounds + 1;
      const upd = await sqlClient
        .prepare(
          `UPDATE briefs
           SET burned_rounds = burned_rounds + 1,
               baseline_brief_version = ?,
               version = version + 1
           WHERE id = ? AND version = ?`
        )
        .bindParams(Number(cs.to_version), brief.id, Number(brief.version))
        .execute();
      const affected = upd?.rows?.affectedRows ?? upd?.affectedRows ?? 0;
      if (affected > 0) {
        burnedRounds = nextRound;
        roundBurned = nextRound;
        notchBurned = true;
        notchId = genId('nch');
        await sqlClient
          .prepare(
            `INSERT INTO notches (id, brief_id, round_number, change_set_id, baseline_version, new_version, reason, notified_comment_id, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1)`
          )
          .bindParams(
            notchId,
            brief.id,
            nextRound,
            changeSetId,
            Number(brief.baseline_brief_version),
            Number(cs.to_version),
            humanReason
          )
          .execute();
      }
    } else {
      roundsExhausted = true;
    }
  }

  let notification = { posted: false, skipped: true };
  if (typeof notifyJira === 'function') {
    const [fromVerRes, toVerRes] = await Promise.all([
      sqlClient
        .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
        .bindParams(brief.id, Number(cs.from_version))
        .execute(),
      sqlClient
        .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
        .bindParams(brief.id, Number(cs.to_version))
        .execute(),
    ]);
    const fromRow = fromVerRes?.rows?.[0] || {};
    const toRow = toVerRes?.rows?.[0] || {};
    const changed = String(cs.changed_fields || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const diffs = changed.map((f) => ({
      field: f,
      oldText: fromRow[f] ?? '',
      newText: toRow[f] ?? '',
    }));
    const dedupeKey = `${brief.id}:${changeSetId}:HUMAN_${verdict}`;
    notification = await notifyJira({
      issueKey,
      verdict,
      roundBurned,
      roundsExhausted,
      includedRounds,
      burnedRounds,
      fromVersion: Number(cs.from_version),
      toVersion: Number(cs.to_version),
      rubricVersion,
      reason: humanReason,
      diffs,
      dedupeKey,
    });
    if (notchId && notification?.commentId) {
      await sqlClient
        .prepare(`UPDATE notches SET notified_comment_id = ?, version = version + 1 WHERE id = ?`)
        .bindParams(String(notification.commentId), notchId)
        .execute();
    }
  }

  return {
    ok: true,
    issueKey,
    changeSetId,
    verdict,
    reason: humanReason,
    notchBurned,
    roundBurned,
    roundsExhausted,
    burnedRounds,
    includedRounds,
    roundsRemaining: Math.max(0, includedRounds - burnedRounds),
    notification,
  };
}

/**
 * Resets a demo brief cleanly from Forge SQL so Seed Demo is idempotent and repeatable.
 */
export async function resetBriefDemo(sqlClient, issueKey) {
  const bRes = await sqlClient
    .prepare(`SELECT id, rubric_snapshot_id FROM briefs WHERE issue_key = ?`)
    .bindParams(issueKey)
    .execute();
  const brief = bRes?.rows?.[0];
  if (!brief) {
    return { ok: true, existed: false, issueKey };
  }

  const csRes = await sqlClient
    .prepare(`SELECT id FROM change_sets WHERE brief_id = ?`)
    .bindParams(brief.id)
    .execute();
  for (const row of csRes?.rows || []) {
    await sqlClient.prepare(`DELETE FROM classifications WHERE change_set_id = ?`).bindParams(row.id).execute();
  }
  await sqlClient.prepare(`DELETE FROM notches WHERE brief_id = ?`).bindParams(brief.id).execute();
  await sqlClient.prepare(`DELETE FROM change_sets WHERE brief_id = ?`).bindParams(brief.id).execute();
  await sqlClient.prepare(`DELETE FROM brief_versions WHERE brief_id = ?`).bindParams(brief.id).execute();
  await sqlClient.prepare(`DELETE FROM briefs WHERE id = ?`).bindParams(brief.id).execute();
  if (brief.rubric_snapshot_id) {
    await sqlClient
      .prepare(`DELETE FROM rubric_snapshots WHERE id = ?`)
      .bindParams(brief.rubric_snapshot_id)
      .execute();
  }
  return { ok: true, existed: true, issueKey };
}
