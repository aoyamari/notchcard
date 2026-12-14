import sql from '@forge/sql';
import { BRIEF_FIELDS } from '../classifier/classifier.js';
import { runMigrations } from '../db/schema.js';

let rovoSchemaReady = false;
async function ensureSchema() {
  if (rovoSchemaReady) return;
  await runMigrations(sql);
  rovoSchemaReady = true;
}

/**
 * Rovo action: rounds-left
 * Reads briefs + rubric_snapshots from Forge SQL to report remaining included revision rounds.
 */
export async function roundsLeftAction(payload) {
  await ensureSchema();
  const issueKey = payload?.issueKey;
  if (!issueKey) {
    return { ok: false, error: 'issueKey is required.' };
  }

  const res = await sql
    .prepare(
      `SELECT b.id, b.issue_key, b.campaign_name, b.agency_name, b.included_rounds, b.burned_rounds,
              b.current_brief_version, b.baseline_brief_version, b.status, r.rubric_version
       FROM briefs b
       LEFT JOIN rubric_snapshots r ON r.id = b.rubric_snapshot_id
       WHERE b.issue_key = ?`
    )
    .bindParams(issueKey)
    .execute();

  const row = res?.rows?.[0];
  if (!row) {
    return { ok: false, issueKey, message: `No Notchcard revision card found for ${issueKey}.` };
  }

  const included = Number(row.included_rounds);
  const burned = Number(row.burned_rounds);
  const remaining = Math.max(0, included - burned);

  return {
    ok: true,
    issueKey: row.issue_key,
    campaignName: row.campaign_name,
    agencyName: row.agency_name,
    includedRounds: included,
    burnedRounds: burned,
    roundsRemaining: remaining,
    currentBriefVersion: Number(row.current_brief_version),
    baselineBriefVersion: Number(row.baseline_brief_version),
    rubricVersion: row.rubric_version || '1.0.0',
    summary: `${row.issue_key} (${row.campaign_name}) has ${remaining} of ${included} included revision rounds remaining (${burned} burned, currently on Brief v${row.current_brief_version}, Rubric v${row.rubric_version || '1.0.0'}).`,
  };
}

/**
 * Rovo action: why-did-round-burn
 * Reads notches + change_sets + classifications + brief_versions (from -> to) for a specific round.
 */
export async function whyDidRoundBurnAction(payload) {
  await ensureSchema();
  const issueKey = payload?.issueKey;
  const roundNumber = Number(payload?.roundNumber);
  if (!issueKey || Number.isNaN(roundNumber) || roundNumber < 1) {
    return { ok: false, error: 'issueKey and positive roundNumber are required.' };
  }

  const bRes = await sql
    .prepare(`SELECT id, issue_key, campaign_name FROM briefs WHERE issue_key = ?`)
    .bindParams(issueKey)
    .execute();
  const brief = bRes?.rows?.[0];
  if (!brief) {
    return { ok: false, issueKey, message: `No Notchcard brief found for ${issueKey}.` };
  }

  const nRes = await sql
    .prepare(
      `SELECT n.round_number, n.change_set_id, n.baseline_version, n.new_version, n.reason,
              n.notified_comment_id, n.burned_at, cs.from_version, cs.to_version, cs.changed_fields
       FROM notches n
       JOIN change_sets cs ON cs.id = n.change_set_id
       WHERE n.brief_id = ? AND n.round_number = ?`
    )
    .bindParams(brief.id, roundNumber)
    .execute();

  const notch = nRes?.rows?.[0];
  if (!notch) {
    return {
      ok: false,
      issueKey,
      roundNumber,
      message: `Round R${roundNumber} has not been burned on ${issueKey}.`,
    };
  }

  const [clsRes, fromVerRes, toVerRes] = await Promise.all([
    sql
      .prepare(
        `SELECT field_name, verdict, reason, confidence, llm_called, salami_escalated
         FROM classifications WHERE change_set_id = ?`
      )
      .bindParams(notch.change_set_id)
      .execute(),
    sql
      .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
      .bindParams(brief.id, Number(notch.from_version))
      .execute(),
    sql
      .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
      .bindParams(brief.id, Number(notch.to_version))
      .execute(),
  ]);

  const fromRow = fromVerRes?.rows?.[0] || {};
  const toRow = toVerRes?.rows?.[0] || {};
  const changed = String(notch.changed_fields || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const diffs = changed.map((f) => ({
    field: f,
    oldText: fromRow[f] ?? '',
    newText: toRow[f] ?? '',
  }));

  return {
    ok: true,
    issueKey: brief.issue_key,
    roundNumber: Number(notch.round_number),
    verdict: 'MATERIAL',
    reason: notch.reason,
    fromVersion: Number(notch.from_version),
    toVersion: Number(notch.to_version),
    baselineVersion: Number(notch.baseline_version),
    burnedAt: notch.burned_at,
    notifiedCommentId: notch.notified_comment_id || null,
    diffs,
    classifications: clsRes?.rows || [],
    summary: `Round R${notch.round_number} burned on ${brief.issue_key} (Brief v${notch.from_version} -> v${notch.to_version}, verdict MATERIAL): ${notch.reason}`,
  };
}

/**
 * Rovo action: which-brief-version-for-asset
 * Resolves the brief version active at a given assetTimestamp (ISO) or exact briefVersion ID.
 */
export async function whichBriefVersionForAssetAction(payload) {
  await ensureSchema();
  const issueKey = payload?.issueKey;
  const briefVersion = payload?.briefVersion != null ? Number(payload.briefVersion) : null;
  const assetTimestamp = payload?.assetTimestamp ? String(payload.assetTimestamp).trim() : null;

  if (!issueKey) {
    return { ok: false, error: 'issueKey is required.' };
  }

  const bRes = await sql
    .prepare(`SELECT id, issue_key, campaign_name, current_brief_version FROM briefs WHERE issue_key = ?`)
    .bindParams(issueKey)
    .execute();
  const brief = bRes?.rows?.[0];
  if (!brief) {
    return { ok: false, issueKey, message: `No Notchcard brief found for ${issueKey}.` };
  }

  let verRow = null;
  if (briefVersion && !Number.isNaN(briefVersion)) {
    const vRes = await sql
      .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
      .bindParams(brief.id, briefVersion)
      .execute();
    verRow = vRes?.rows?.[0] || null;
  } else if (assetTimestamp) {
    // Normalize ISO string to MySQL DATETIME format (YYYY-MM-DD HH:MM:SS)
    const d = new Date(assetTimestamp);
    if (Number.isNaN(d.getTime())) {
      return { ok: false, error: `Invalid assetTimestamp: ${assetTimestamp}` };
    }
    const mysqlTs = d.toISOString().slice(0, 19).replace('T', ' ');
    const vRes = await sql
      .prepare(
        `SELECT * FROM brief_versions
         WHERE brief_id = ? AND created_at <= ?
         ORDER BY brief_version DESC LIMIT 1`
      )
      .bindParams(brief.id, mysqlTs)
      .execute();
    verRow = vRes?.rows?.[0] || null;
    if (!verRow) {
      // Fallback to v1 if asset timestamp predates v1 creation
      const firstRes = await sql
        .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? ORDER BY brief_version ASC LIMIT 1`)
        .bindParams(brief.id)
        .execute();
      verRow = firstRes?.rows?.[0] || null;
    }
  } else {
    const curRes = await sql
      .prepare(`SELECT * FROM brief_versions WHERE brief_id = ? AND brief_version = ?`)
      .bindParams(brief.id, Number(brief.current_brief_version))
      .execute();
    verRow = curRes?.rows?.[0] || null;
  }

  if (!verRow) {
    return { ok: false, issueKey, message: `Matching brief version not found for ${issueKey}.` };
  }

  const fields = {};
  for (const f of BRIEF_FIELDS) fields[f] = verRow[f] ?? '';

  return {
    ok: true,
    issueKey: brief.issue_key,
    matchedBriefVersion: Number(verRow.brief_version),
    latestBriefVersion: Number(brief.current_brief_version),
    createdAt: verRow.created_at,
    authoredBy: verRow.authored_by,
    fields,
    summary: `Asset for ${brief.issue_key} corresponds to Brief v${verRow.brief_version} (created ${verRow.created_at}; latest is v${brief.current_brief_version}).`,
  };
}
