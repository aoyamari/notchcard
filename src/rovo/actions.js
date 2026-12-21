import sql from '@forge/sql';
import { BRIEF_FIELDS } from '../classifier/classifier.js';
import { authorize } from '../jira/access.js';
import { runMigrations } from '../db/schema.js';
import { getBriefState } from '../db/briefStore.js';

// Never use an account ID supplied by the agent. Jira permissions are checked
// for the actual invoker before any SQL read, even for history lookups.
function readAction(build) {
  return async (payload, context) => {
    try {
      const { issueKey } = await authorize(context, payload?.issueKey, 'read');
      await runMigrations(sql);
      const state = await getBriefState(sql, issueKey);
      if (!state) return { ok: false, error: 'No brief for this issue.' };
      return build(state, payload);
    } catch {
      return { ok: false, error: 'Brief unavailable or access denied.' };
    }
  };
}

export const roundsLeftAction = readAction(
  ({ brief: b, changes, notches, pendingHumanReview, decisions, recentClassifications, rubricSnapshot }) => {
    const changeHistory = [];
    for (const cs of changes.slice().reverse()) {
      const notch = notches.find((n) => n.change_set_id === cs.id);
      const decision = decisions.find((d) => d.change_set_id === cs.id);
      for (const diff of cs.diffs) {
        const cls = recentClassifications.find((c) => c.change_set_id === cs.id && c.field_name === diff.field);
        changeHistory.push({
          ...diff,
          fromVersion: Number(cs.from_version),
          toVersion: Number(cs.to_version),
          verdict: cs.verdict,
          originalFieldVerdict: cls?.verdict,
          reason: decision ? `Human decision: ${decision.decision}` : notch?.reason || cls?.reason,
          roundBurned: notch ? Number(notch.round_number) : null,
          pendingHumanReview: cs.verdict === 'NEEDS_HUMAN_REVIEW',
        });
      }
    }
    const includedRounds = Number(b.included_rounds),
      burnedRounds = notches.length,
      roundsRemaining = includedRounds - burnedRounds;
    return {
      ok: true,
      issueKey: b.issue_key,
      campaignName: b.campaign_name,
      agencyName: b.agency_name,
      includedRounds,
      burnedRounds,
      roundsRemaining,
      currentBriefVersion: Number(b.current_brief_version),
      baselineBriefVersion: Number(b.baseline_brief_version),
      rubricVersion: rubricSnapshot.rubric_version,
      burnedRoundsDetail: changeHistory.filter((c) => c.roundBurned !== null),
      pendingReview: pendingHumanReview,
      changeHistory,
      summary: `${b.issue_key}: ${roundsRemaining}/${includedRounds} rounds remaining (${burnedRounds} burned).`,
    };
  }
);

export const whyDidRoundBurnAction = readAction(
  ({ brief, notches, recentClassifications, decisions }, { roundNumber }) => {
    const n = notches.find((row) => Number(row.round_number) === Number(roundNumber));
    if (!n) return { ok: false, error: 'Round not recorded.' };
    return {
      ok: true,
      issueKey: brief.issue_key,
      roundNumber: Number(n.round_number),
      verdict: 'MATERIAL',
      reason: n.reason,
      fromVersion: Number(n.from_version),
      toVersion: Number(n.to_version),
      baselineVersion: Number(n.baseline_version),
      burnedAt: n.burned_at,
      diffs: n.diffs,
      classifications: recentClassifications.filter((c) => c.change_set_id === n.change_set_id),
      decision: decisions.find((d) => d.change_set_id === n.change_set_id) || null,
      summary: `Round R${n.round_number} burned (v${n.from_version} to v${n.to_version}): ${n.reason}`,
    };
  }
);

export const whichBriefVersionForAssetAction = readAction(
  ({ brief, versions }, { briefVersion, assetTimestamp }) => {
    let row;
    if (briefVersion != null) row = versions.find((v) => Number(v.brief_version) === Number(briefVersion));
    else if (assetTimestamp) {
      const when = Date.parse(assetTimestamp);
      row = versions.find(
        (v) => Date.parse(String(v.created_at).replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/, '$1T$2Z')) <= when
      );
    } else row = versions.find((v) => Number(v.brief_version) === Number(brief.current_brief_version));
    if (!row) return { ok: false, error: 'No matching snapshot at this time or version.' };
    return {
      ok: true,
      issueKey: brief.issue_key,
      matchedBriefVersion: Number(row.brief_version),
      latestBriefVersion: Number(brief.current_brief_version),
      createdAt: row.created_at,
      fields: Object.fromEntries(BRIEF_FIELDS.map((f) => [f, row[f]])),
      summary: `Matching snapshot: v${row.brief_version}. This does not prove which version the asset used.`,
    };
  }
);
